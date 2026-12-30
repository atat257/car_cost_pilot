"""Befehle der Verwaltung: Rechte, Einstellungen, Protokoll, Papierkorb, Transfer."""

from __future__ import annotations

import re
import secrets
import unicodedata
from dataclasses import replace
from datetime import timedelta
from typing import Any

from homeassistant.components.http.auth import async_sign_path
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from ..const import DOMAIN, EXPORT_GUELTIG_SEKUNDEN
from ..kern.daten import (
    berechtigung,
    export_import,
    papierkorb,
    protokoll,
    pruefungen,
    zugriff,
)
from ..kern.daten.fehler import NICHT_VORHANDEN, NichtGefunden, UngueltigeDaten
from ..laufzeit import Export, Laufzeit, Vorschau, vorschau_antwort
from . import schema
from .grundlagen import Anfrage, Befehl, VorschauUngueltig
from .stammdaten import (
    STANDARD_LAND,
    STANDARD_WAEHRUNG,
    einstellung_speichern,
    liste,
    pruefen_aenderung,
)

# Stand des Abgleichs mit der Lade-Integration; bis dahin leer
_SYNC = ("last_sequence", "api_generation")


# ------------------------------------------------------------------------- Rechte
def rechte_antwort(rechte: berechtigung.Rechte, admin: bool) -> dict:
    return {
        "verwalten": rechte.verwalten,
        "erfassen": rechte.erfassen,
        "finanzdetails": rechte.finanzdetails,
        "admin": admin,
    }


def _rechte(a: Anfrage, daten: dict) -> dict:
    return rechte_antwort(a.rechte, a.benutzer.admin)


async def _personen(hass: HomeAssistant) -> list[dict]:
    return [
        {
            "id": benutzer.id,
            "name": benutzer.name,
            "admin": benutzer.is_admin,
            "aktiv": benutzer.is_active,
        }
        for benutzer in await hass.auth.async_get_users()
        if not benutzer.system_generated
    ]


def _berechtigungen(a: Anfrage, daten: dict) -> dict:
    ergebnis = liste(a, "berechtigung", zugriff.berechtigungen_auflisten(a.v))
    ergebnis["benutzer"] = a.zusatz
    return ergebnis


def _keine_admins(a: Anfrage, benutzer_id: str) -> None:
    """Admins haben immer alle Rechte; Einträge für sie wären wirkungslos."""
    if any(p["admin"] and p["id"] == benutzer_id for p in a.zusatz):
        raise UngueltigeDaten(
            "Admins haben immer alle Rechte; Einträge für Admins sind nicht möglich."
        )


def _berechtigung_speichern(a: Anfrage, daten: dict) -> dict:
    _keine_admins(a, daten["benutzer_id"])
    vorher = zugriff.berechtigung_lesen(a.v, daten["benutzer_id"])
    art = "anlegen" if vorher is None else "aendern"
    pruefen_aenderung(a, "berechtigung", art, vorher, daten)
    zugriff.berechtigung_setzen(
        a.v,
        daten["benutzer_id"],
        daten["erfassen"],
        daten["finanzdetails"],
        a.kontext,
    )
    return {}


def _berechtigung_entfernen(a: Anfrage, daten: dict) -> dict:
    _keine_admins(a, daten["benutzer_id"])
    vorher = zugriff.berechtigung_lesen(a.v, daten["benutzer_id"])
    if vorher is None:
        raise NichtGefunden(NICHT_VORHANDEN)
    pruefen_aenderung(a, "berechtigung", "loeschen", vorher, {})
    zugriff.berechtigung_entfernen(a.v, daten["benutzer_id"], a.kontext)
    return {}


# ------------------------------------------------------------------ Einstellungen
def _einstellungen(a: Anfrage, daten: dict) -> dict:
    fehlt = object()
    sync = {name: zugriff.einstellung_lesen(a.v, name, fehlt) for name in _SYNC}
    return {
        "papierkorb_tage": zugriff.einstellung_lesen(
            a.v, "papierkorb_tage", papierkorb.STANDARD_TAGE
        ),
        "protokoll_monate": zugriff.einstellung_lesen(
            a.v, "protokoll_monate", protokoll.STANDARD_MONATE
        ),
        "standard_land": zugriff.einstellung_lesen(a.v, "standard_land", STANDARD_LAND),
        "standard_waehrung": zugriff.einstellung_lesen(
            a.v, "standard_waehrung", STANDARD_WAEHRUNG
        ),
        "sync": {name: wert for name, wert in sync.items() if wert is not fehlt},
    }


def _einstellungen_speichern(a: Anfrage, daten: dict) -> dict:
    for schluessel, wert in daten.items():
        einstellung_speichern(a, schluessel, wert)
    return _einstellungen(a, {})


# --------------------------------------------------------- Protokoll, Papierkorb
def _protokoll(a: Anfrage, daten: dict) -> dict:
    tabelle, eintrag_id = daten.get("tabelle"), daten.get("eintrag_id")
    je_seite = daten["je_seite"]
    ab = (daten["seite"] - 1) * je_seite
    return {
        "eintraege": protokoll.lesen(a.v, tabelle, eintrag_id, je_seite, ab),
        "gesamt": protokoll.zaehlen(a.v, tabelle, eintrag_id),
    }


def _papierkorb(a: Anfrage, daten: dict) -> dict:
    return {
        "eintraege": [
            eintrag
            for eintrag in papierkorb.auflisten(a.v)
            if eintrag["tabelle"] in schema.PAPIERKORB_TABELLEN
        ]
    }


def _wiederherstellen(a: Anfrage, daten: dict) -> dict:
    papierkorb.wiederherstellen(a.v, daten["tabelle"], daten["eintrag_id"], a.kontext)
    return {}


def _endgueltig_loeschen(a: Anfrage, daten: dict) -> dict:
    papierkorb.endgueltig_loeschen(
        a.v, daten["tabelle"], daten["eintrag_id"], a.kontext
    )
    return {}


# ----------------------------------------------------------------------- Transfer
_UMLAUTE = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue"})


def _dateiteil(name: str) -> str:
    """Name für den Dateinamen: nur a-z, 0-9 und Bindestrich, höchstens 40 Zeichen."""
    klein = name.casefold().translate(_UMLAUTE)
    zerlegt = unicodedata.normalize("NFKD", klein).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", zerlegt).strip("-")[:40].rstrip("-")


def _export_erzeugen(a: Anfrage, daten: dict) -> tuple[bytes, str]:
    """Inhalt und Kennung des Dateinamens (leer beim Export aller Daten)."""
    auswahl = daten.get("fahrzeuge")
    inhalt = export_import.exportieren(a.v, a.kontext.zeitpunkt, auswahl)
    if auswahl is None:
        return inhalt, ""
    if len(auswahl) > 1:
        return inhalt, f"{len(auswahl)}_fahrzeuge"
    return inhalt, _dateiteil(zugriff.lesen(a.v, "fahrzeug", auswahl[0])["name"])


def _export_ablegen(
    hass: HomeAssistant,
    connection: Any,
    laufzeit: Laufzeit,
    erzeugt: tuple[bytes, str],
) -> dict:
    """Export unter Zufallsschlüssel ablegen und den signierten Pfad liefern."""
    daten, name = erzeugt
    dauer = timedelta(seconds=EXPORT_GUELTIG_SEKUNDEN)
    export = Export(
        schluessel=secrets.token_urlsafe(32),
        daten=daten,
        dateiname="_".join(
            teil
            for teil in (DOMAIN, "export", name, dt_util.now().date().isoformat())
            if teil
        )
        + ".json",
        gueltig_bis=dt_util.utcnow() + dauer,
    )
    laufzeit.export = export
    url = async_sign_path(
        hass,
        f"/api/{DOMAIN}/export/{export.schluessel}",
        dauer,
        refresh_token_id=connection.refresh_token_id,
    )
    return {"url": url, "gueltig_bis": export.gueltig_bis.isoformat()}


def _gemerkte_vorschau(a: Anfrage, daten: dict) -> Vorschau:
    """Die eigene, noch nicht abgelaufene Vorschau zu dieser `import_id`."""
    vorschau = a.laufzeit.vorschau
    if (
        vorschau is None
        or vorschau.import_id != daten["import_id"]
        or vorschau.benutzer_id != a.benutzer.id
        or vorschau.gueltig_bis <= a.kontext.zeitpunkt
    ):
        raise VorschauUngueltig
    return vorschau


def import_ausfuehren(a: Anfrage, daten: dict) -> dict:
    """Die hochgeladene Datei desselben Benutzers in dieser Transaktion einspielen."""
    vorschau = _gemerkte_vorschau(a, daten)
    if not vorschau.gueltig:
        raise VorschauUngueltig
    kontext = zugriff.Kontext(a.benutzer.id, a.kontext.zeitpunkt, "import")
    ergebnis = export_import.ausfuehren(
        a.v,
        vorschau.inhalt,
        kontext,
        a.zeitzone,
        vorschau.ziele,
        vorschau.gezeigt,
    )
    a.laufzeit.vorschau = None
    return ergebnis


def _import_ziele(a: Anfrage, daten: dict) -> dict:
    """Vorschau mit den gewählten Zielfahrzeugen neu rechnen."""
    vorschau = _gemerkte_vorschau(a, daten)
    ziele = daten["ziele"]
    if not all(isinstance(w, str) for w in (*ziele, *ziele.values())):
        raise pruefungen.ungueltig("ziele")
    kontext = zugriff.Kontext(a.benutzer.id, a.kontext.zeitpunkt, "import")
    bericht = export_import.vorschau(a.v, vorschau.inhalt, kontext, a.zeitzone, ziele)
    neu = replace(
        vorschau,
        import_id=secrets.token_urlsafe(16),
        gueltig=bericht["gueltig"],
        ziele=ziele,
        gezeigt=export_import.zielfahrzeuge(bericht),
    )
    a.laufzeit.vorschau = neu
    return vorschau_antwort(neu, bericht)


BEFEHLE = {
    "rechte": Befehl("rechte_eigene", schema.LEER, _rechte),
    "berechtigungen": Befehl(
        "berechtigungen_verwalten",
        schema.LEER,
        _berechtigungen,
        vorbereiten=_personen,
    ),
    "berechtigung_speichern": Befehl(
        "berechtigungen_verwalten",
        schema.BERECHTIGUNG,
        _berechtigung_speichern,
        vorbereiten=_personen,
    ),
    "berechtigung_entfernen": Befehl(
        "berechtigungen_verwalten",
        schema.BENUTZER_WAHL,
        _berechtigung_entfernen,
        vorbereiten=_personen,
    ),
    "einstellungen": Befehl("einstellungen_verwalten", schema.LEER, _einstellungen),
    "einstellungen_speichern": Befehl(
        "einstellungen_verwalten", schema.EINSTELLUNGEN, _einstellungen_speichern
    ),
    "protokoll": Befehl("protokoll_lesen", schema.PROTOKOLL, _protokoll),
    "papierkorb": Befehl("papierkorb_verwalten", schema.LEER, _papierkorb),
    "papierkorb_wiederherstellen": Befehl(
        "papierkorb_verwalten", schema.PAPIERKORB_EINTRAG, _wiederherstellen
    ),
    "papierkorb_endgueltig_loeschen": Befehl(
        "papierkorb_verwalten", schema.ENDGUELTIG, _endgueltig_loeschen
    ),
    "export_vorbereiten": Befehl(
        "export_import",
        schema.EXPORT,
        _export_erzeugen,
        nachbereiten=_export_ablegen,
    ),
    "import_ausfuehren": Befehl("export_import", schema.IMPORT, import_ausfuehren),
    "import_ziele": Befehl("export_import", schema.IMPORT_ZIELE, _import_ziele),
}
