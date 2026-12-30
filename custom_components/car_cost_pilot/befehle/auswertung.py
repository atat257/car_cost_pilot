"""Auswertungen des Rechenkerns mit Ergebnisfilter.

Kennzahlen liegen ungefiltert im Speicher, je Fahrzeug und Tag bis zur nächsten
Änderung der Datenbank; gefiltert wird bei jeder Antwort neu.
"""

from __future__ import annotations

import re
import secrets
import unicodedata
from collections.abc import Callable
from dataclasses import asdict
from datetime import date, timedelta, tzinfo
from typing import Any

from homeassistant.components.http.auth import async_sign_path
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from ..const import DOMAIN, EXPORT_GUELTIG_SEKUNDEN
from ..kern.daten import berechtigung, excel_bericht, zugriff
from ..kern.rechnen import kennzahlen
from ..laufzeit import Export, Laufzeit
from . import schema
from .fahrzeugdaten import fahrzeugdaten
from .grundlagen import Anfrage, Befehl, als_json


def _gespeichert(a: Anfrage, schluessel: tuple, berechnen: Callable[[], Any]) -> Any:
    """Ungefiltert, aus dem Speicher oder neu berechnet."""
    stand = a.laufzeit.datenbank.aenderungen
    gespeichert = a.laufzeit.kennzahlen.get(schluessel)
    if gespeichert is not None and gespeichert[0] == stand:
        return gespeichert[1]
    werte = als_json(berechnen())
    a.laufzeit.kennzahlen[schluessel] = (stand, werte)
    return werte


def _kennzahlen_von(a: Anfrage, fahrzeug_id: str) -> dict:
    return _gespeichert(
        a,
        (fahrzeug_id, a.heute),
        lambda: asdict(kennzahlen.kennzahlen(fahrzeugdaten(a, fahrzeug_id), a.heute)),
    )


def _verlauf(a: Anfrage, daten: dict) -> dict:
    fahrzeug_id = daten["fahrzeug_id"]
    punkte = _gespeichert(
        a,
        ("verlauf", fahrzeug_id, a.heute),
        lambda: [
            asdict(punkt)
            for punkt in kennzahlen.verlauf(fahrzeugdaten(a, fahrzeug_id), a.heute)
        ],
    )
    return {"eintraege": _filtern(a, "verlauf", punkte)}


def _filtern(a: Anfrage, art: str, werte: Any) -> Any:
    return berechtigung.ergebnis_filtern(art, werte, a.rechte)


def _kennzahlen(a: Anfrage, daten: dict) -> dict:
    return _filtern(a, "kennzahlen", _kennzahlen_von(a, daten["fahrzeug_id"]))


def _berechenbare(a: Anfrage) -> list[str]:
    """Reale Fahrzeuge mit einem bereits begonnenen Besitz."""
    begonnen = {
        besitz["fahrzeug_id"]
        for besitz in zugriff.auflisten(a.v, "besitz")
        if besitz["beginn"] <= a.heute.isoformat()
    }
    return [
        fahrzeug["id"]
        for fahrzeug in zugriff.auflisten(a.v, "fahrzeug")
        if fahrzeug["typ"] == "real" and fahrzeug["id"] in begonnen
    ]


def _vergleich(a: Anfrage, daten: dict) -> dict:
    ids = daten["fahrzeug_ids"] if "fahrzeug_ids" in daten else _berechenbare(a)
    werte = [_kennzahlen_von(a, fahrzeug_id) for fahrzeug_id in ids]
    return {"eintraege": _filtern(a, "vergleich", werte)}


def _grenzen(daten: dict) -> tuple[date | None, date | None]:
    von, bis = (
        date.fromisoformat(daten[name]) if name in daten else None
        for name in ("von", "bis")
    )
    return von, bis


# Ohne Speicher: Frei wählbare Zeiträume würden ihn ungebremst füllen.
def _haushalt(a: Anfrage, daten: dict) -> dict:
    ids = _berechenbare(a)
    if "fahrzeuge" in daten:
        ids = [fahrzeug_id for fahrzeug_id in ids if fahrzeug_id in daten["fahrzeuge"]]
    liste = [fahrzeugdaten(a, fahrzeug_id) for fahrzeug_id in ids]
    werte = kennzahlen.haushalt(liste, a.heute, *_grenzen(daten))
    return _filtern(a, "haushalt", als_json(asdict(werte)))


def _zeitraum(a: Anfrage, daten: dict) -> dict:
    von, bis = _grenzen(daten)
    werte = [
        als_json(asdict(eintrag))
        for fahrzeug_id in _berechenbare(a)
        if (
            eintrag := kennzahlen.zeitraum(
                fahrzeugdaten(a, fahrzeug_id), a.heute, von, bis
            )
        )
        is not None
    ]
    return {"eintraege": _filtern(a, "zeitraum", werte)}


def _tankungsliste(a: Anfrage, daten: dict) -> dict:
    zeilen = kennzahlen.tankungsliste(fahrzeugdaten(a, daten["fahrzeug_id"]), a.heute)
    werte = als_json([asdict(zeile) for zeile in zeilen])
    return {"eintraege": _filtern(a, "tankungsliste", werte)}


def _ladungsliste(a: Anfrage, daten: dict) -> dict:
    zeilen = kennzahlen.ladungsliste(fahrzeugdaten(a, daten["fahrzeug_id"]), a.heute)
    werte = als_json([asdict(zeile) for zeile in zeilen])
    return {"eintraege": _filtern(a, "ladungsliste", werte)}


def _km_verlauf(a: Anfrage, daten: dict) -> dict:
    fahrzeug_id = daten["fahrzeug_id"]
    punkte = _gespeichert(
        a,
        ("km_verlauf", fahrzeug_id, a.heute),
        lambda: [
            asdict(punkt)
            for punkt in kennzahlen.km_verlauf(fahrzeugdaten(a, fahrzeug_id), a.heute)
        ],
    )
    return {"eintraege": _filtern(a, "km_verlauf", punkte)}


def _kalenderjahre(a: Anfrage, daten: dict) -> dict:
    jahre = kennzahlen.kalenderjahre(fahrzeugdaten(a, daten["fahrzeug_id"]), a.heute)
    werte = als_json([asdict(jahr) for jahr in jahre])
    return {"eintraege": _filtern(a, "kalenderjahre", werte)}


def _besitzjahre(a: Anfrage, daten: dict) -> dict:
    jahre = kennzahlen.besitzjahre(fahrzeugdaten(a, daten["fahrzeug_id"]), a.heute)
    werte = als_json([asdict(jahr) for jahr in jahre])
    return {"eintraege": _filtern(a, "besitzjahre", werte)}


# ------------------------------------------------------------------- Excel-Bericht
def _dateiname(fahrzeug: str, tag: date) -> str:
    """Nur ASCII-Buchstaben, Ziffern und `-`; Umlaute verlieren die Punkte."""
    zerlegt = unicodedata.normalize("NFKD", fahrzeug)
    ohne = "".join(z for z in zerlegt if not unicodedata.combining(z))
    name = re.sub(r"[^A-Za-z0-9-]+", "_", ohne).strip("_") or "fahrzeug"
    return f"{name}_{tag.isoformat()}.xlsx"


def _excel_daten(a: Anfrage, daten: dict) -> tuple[dict, dict, tzinfo, str]:
    """Gefilterte Daten im Datenbank-Thread lesen; die Datei entsteht außerhalb."""
    fahrzeug_id = daten["fahrzeug_id"]
    wahl = {"fahrzeug_id": fahrzeug_id}

    def liste(tabelle: str) -> list[dict]:
        zeilen = zugriff.auflisten(a.v, tabelle, fahrzeug_id)
        return berechtigung.liste_filtern(a.benutzer, a.rechte, tabelle, zeilen)

    # Zuerst: ohne begonnenen Besitz scheitert schon die Berechnung.
    werte = _kennzahlen(a, wahl)
    fahrzeug = berechtigung.datensatz_filtern(
        a.benutzer, a.rechte, "fahrzeug", zugriff.lesen(a.v, "fahrzeug", fahrzeug_id)
    )
    # Der maßgebliche Besitz ist der zuletzt begonnene.
    besitz = max(
        (b for b in liste("besitz") if b["beginn"] <= a.heute.isoformat()),
        key=lambda b: (b["beginn"], b["id"]),
    )
    inhalt = {
        "fahrzeug": fahrzeug,
        "besitz": besitz,
        "kennzahlen": werte,
        "kalenderjahre": _kalenderjahre(a, wahl)["eintraege"],
        "kostenposten": [p for p in liste("kostenposten") if p["status"] == "gebucht"],
        "tankungen": liste("tankung"),
        "tankungsliste": _tankungsliste(a, wahl)["eintraege"],
        "ladungen": liste("ladung"),
        "ladungsliste": _ladungsliste(a, wahl)["eintraege"],
        "restwerte": liste("restwert"),
    }
    name = _dateiname(fahrzeug["name"], a.heute)
    return inhalt, daten["texte"], a.zeitzone, name


def _excel_erzeugen(auftrag: tuple[dict, dict, tzinfo, str]) -> tuple[bytes, str]:
    inhalt, texte, zone, name = auftrag
    return excel_bericht.erzeugen(inhalt, texte, zone), name


def _excel_ablegen(
    hass: HomeAssistant,
    connection: Any,
    laufzeit: Laufzeit,
    ergebnis: tuple[bytes, str],
) -> dict:
    """Bericht nur im Speicher ablegen und den signierten Pfad liefern."""
    dauer = timedelta(seconds=EXPORT_GUELTIG_SEKUNDEN)
    jetzt = dt_util.utcnow()
    bericht = Export(secrets.token_urlsafe(32), *ergebnis, jetzt + dauer)
    laufzeit.berichte_aufraeumen(jetzt)
    laufzeit.berichte[connection.user.id] = bericht
    url = async_sign_path(
        hass,
        f"/api/{DOMAIN}/bericht/{bericht.schluessel}",
        dauer,
        refresh_token_id=connection.refresh_token_id,
    )
    return {"url": url, "gueltig_bis": bericht.gueltig_bis.isoformat()}


BEFEHLE = {
    "excel_vorbereiten": Befehl(
        "excel_bericht",
        schema.EXCEL,
        _excel_daten,
        nachbereiten=_excel_ablegen,
        erzeugen=_excel_erzeugen,
    ),
    "kennzahlen": Befehl("kennzahlen_lesen", schema.FAHRZEUG_PFLICHT, _kennzahlen),
    "tankungsliste": Befehl("belege_lesen", schema.FAHRZEUG_PFLICHT, _tankungsliste),
    "ladungsliste": Befehl("belege_lesen", schema.FAHRZEUG_PFLICHT, _ladungsliste),
    "vergleich": Befehl("kennzahlen_lesen", schema.VERGLEICH, _vergleich),
    "haushalt": Befehl("haushalt_lesen", schema.HAUSHALT, _haushalt),
    "zeitraum": Befehl("kennzahlen_lesen", schema.ZEITRAUM, _zeitraum),
    "verlauf": Befehl("kosten_lesen", schema.FAHRZEUG_PFLICHT, _verlauf),
    "kalenderjahre": Befehl(
        "kennzahlen_lesen", schema.FAHRZEUG_PFLICHT, _kalenderjahre
    ),
    "besitzjahre": Befehl("kennzahlen_lesen", schema.FAHRZEUG_PFLICHT, _besitzjahre),
    "km_verlauf": Befehl("kennzahlen_lesen", schema.FAHRZEUG_PFLICHT, _km_verlauf),
}
