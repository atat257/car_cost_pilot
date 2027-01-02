"""Lesen, Speichern und Löschen von Datensätzen und Auswahllisten."""

from __future__ import annotations

from datetime import date, datetime, timedelta

from ..kern import material
from ..kern.daten import (
    berechtigung,
    bild,
    papierkorb,
    pruefungen,
    regelbuchung,
    zugriff,
)
from ..kern.daten.fehler import NICHT_VORHANDEN, NichtGefunden
from ..kern.rechnen import kennzahlen
from . import km_folge, schema
from .fahrzeugdaten import fahrzeugdaten
from .grundlagen import Anfrage, Befehl

STANDARD_LAND = "DE"
STANDARD_WAEHRUNG = "EUR"
_EINNAHMEN = ("einnahme", "einnahme_energie")
_LADUNG_PFLICHT = ("fahrzeug_id", "start", "km", "wh_gemessen", "betrag_cent")
# Die Uhr des Geräts darf der des Servers etwas vorausgehen.
_UHREN_SPIELRAUM = timedelta(minutes=10)


def vorhanden(a: Anfrage, tabelle: str, eintrag_id: str) -> dict:
    """Datensatz außerhalb des Papierkorbs, auch nicht über sein Fahrzeug darin."""
    datensatz = zugriff.lesen(a.v, tabelle, eintrag_id)
    if "fahrzeug_id" in datensatz:
        try:
            zugriff.lesen(a.v, "fahrzeug", datensatz["fahrzeug_id"])
        except NichtGefunden:
            raise NichtGefunden(NICHT_VORHANDEN) from None
    return datensatz


def gefiltert(a: Anfrage, tabelle: str, datensatz: dict) -> dict | None:
    return berechtigung.datensatz_filtern(a.benutzer, a.rechte, tabelle, datensatz)


def liste(a: Anfrage, tabelle: str, datensaetze: list[dict]) -> dict:
    return {
        "eintraege": berechtigung.liste_filtern(
            a.benutzer, a.rechte, tabelle, datensaetze
        )
    }


def pruefen_aenderung(
    a: Anfrage, tabelle: str, art: str, vorher: dict | None, werte: dict
) -> None:
    berechtigung.aenderung_pruefen(a.benutzer, a.rechte, tabelle, art, vorher, werte)


def _speichern(tabelle: str) -> Befehl:
    def ausfuehren(a: Anfrage, daten: dict) -> dict | None:
        werte = dict(daten["werte"])
        eintrag_id = daten.get("eintrag_id")
        regel = daten.get("regel")
        vorher = None
        if regel is not None:
            # Aus dem Posten wird eine Regel: das Recht an Regeln zuerst.
            if not berechtigung.darf(a.rechte, "stammdaten_schreiben"):
                raise berechtigung.KeinZugriff
            if eintrag_id is None:
                raise pruefungen.ungueltig("regel")
        if tabelle == "besitz":
            _km_ende_vorbereiten(a, werte, eintrag_id)
        if eintrag_id is None:
            pruefen_aenderung(a, tabelle, "anlegen", None, werte)
            eintrag_id = zugriff.anlegen(a.v, tabelle, werte, a.kontext)
        else:
            vorher = vorhanden(a, tabelle, eintrag_id)
            # Jedes Speichern eines offenen Postens bestätigt ihn.
            if tabelle == "kostenposten" and vorher["status"] == "offen":
                werte["status"] = "gebucht"
            pruefen_aenderung(a, tabelle, "aendern", vorher, werte)
            if werte or regel is None:
                zugriff.aendern(a.v, tabelle, eintrag_id, werte, a.kontext)
        datensatz = zugriff.lesen(a.v, tabelle, eintrag_id)
        # Geprüft wird der Stand nach der Änderung; ein Fehler verwirft alles.
        if tabelle == "fahrzeug":
            _sorte_pruefen(a, datensatz, werte)
        elif tabelle in ("kostenposten", "regel"):
            _unterart_pruefen(a, datensatz, vorher)
        elif tabelle == "besitz":
            km_folge.ende_pruefen(a, datensatz, vorher)
        if tabelle == "regel":
            return _regel_gespeichert(a, datensatz, werte)
        if tabelle in ("tankung", "kostenposten"):
            km_folge.pruefen(a, tabelle, datensatz, vorher)
        if regel is not None:
            gebucht = _regel_aus_posten(a, datensatz, regel)
            return gefiltert(a, tabelle, datensatz) | {"gebucht": gebucht}
        return gefiltert(a, tabelle, datensatz)

    vorgang = {
        "tankung": "belege_schreiben",
        "kostenposten": "kostenposten_schreiben",
    }.get(tabelle, "stammdaten_schreiben")
    return Befehl(vorgang, schema.speichern(tabelle), ausfuehren)


def _km_ende_vorbereiten(a: Anfrage, werte: dict, eintrag_id: str | None) -> None:
    """Ohne eingetretenes oder gesetztes Ende gibt es keinen Stand dazu."""
    stand = {} if eintrag_id is None else vorhanden(a, "besitz", eintrag_id)
    stand = stand | werte
    if stand.get("km_ende") is None:
        return
    if not stand.get("ende") or stand.get("ende_geplant"):
        werte["km_ende"] = None
    elif stand["km_ende"] < 0:
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte km_ende.", "km_ende"
        )


def _unterart_pruefen(a: Anfrage, datensatz: dict, vorher: dict | None) -> None:
    """Die Unterart muss zur Kategorie passen; ein unverändertes Paar bleibt gültig."""
    paar = (datensatz["kategorie"], datensatz["unterart"])
    if not paar[1] or (vorher and paar == (vorher["kategorie"], vorher["unterart"])):
        return
    if paar[1] not in _wirksam(a)["unterarten"].get(paar[0], ()):
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte unterart.", "unterart", "unterart_passt_nicht"
        )


def _sorte_pruefen(a: Anfrage, fahrzeug: dict, werte: dict) -> None:
    """Die Standardsorte muss zur Kraftstoffart passen."""
    sorte = fahrzeug["kraftstoffsorte_standard"]
    if not sorte or not {"kraftstoffart", "kraftstoffsorte_standard"} & werte.keys():
        return
    sorten = _wirksam(a)["kraftstoffsorten"]
    if sorte not in sorten.get(fahrzeug["kraftstoffart"], ()):
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte kraftstoffsorte_standard.",
            "kraftstoffsorte_standard",
            "sorte_passt_nicht",
        )


def _regel_gespeichert(a: Anfrage, regel: dict, werte: dict) -> dict:
    """Einnahmen sind negativ; fällige Posten werden sofort gebucht."""
    if (
        {"kategorie", "betraege"} & werte.keys()
        and regel["kategorie"] in _EINNAHMEN
        and any(stufe["betrag_cent"] > 0 for stufe in regel["betraege"])
    ):
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte betraege.", "betraege", "einnahme_positiv"
        )
    kontext = zugriff.Kontext(None, a.kontext.zeitpunkt, "regel")
    gebucht = regelbuchung.regel_buchen(a.v, regel["id"], a.heute, kontext)
    ergebnis = gefiltert(a, "regel", zugriff.lesen(a.v, "regel", regel["id"]))
    return ergebnis | {"gebucht": gebucht}


def _regel_aus_posten(a: Anfrage, posten: dict, regel: dict) -> int:
    """Der Posten bleibt bestehen; die Regel beginnt danach. Liefert die Buchungen."""
    if posten["regel_id"] is not None:
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte regel_id.", "regel_id", "regel_vorhanden"
        )
    if isinstance(regel.get("start"), str) and regel["start"] <= posten["datum"]:
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte start.", "start", "regel_start"
        )
    werte = regel | {"fahrzeug_id": posten["fahrzeug_id"]}
    return _speichern("regel").ausfuehren(a, {"werte": werte})["gebucht"]


def _loeschen(tabelle: str, vorgang: str) -> Befehl:
    def ausfuehren(a: Anfrage, daten: dict) -> dict:
        vorher = vorhanden(a, tabelle, daten["eintrag_id"])
        pruefen_aenderung(a, tabelle, "loeschen", vorher, {})
        papierkorb.loeschen(a.v, tabelle, daten["eintrag_id"], a.kontext)
        return {}

    return Befehl(vorgang, schema.EINTRAG, ausfuehren)


def _beendet(besitz: dict | None, heute: date) -> bool:
    """Das Ende ist eingetreten und nicht nur geplant."""
    return (
        besitz is not None
        and besitz["ende"] is not None
        and not besitz["ende_geplant"]
        and date.fromisoformat(besitz["ende"]) <= heute
    )


def _fahrzeuge(a: Anfrage, daten: dict) -> dict:
    # Sortiert nach Beginn: je Fahrzeug bleibt der späteste Besitz stehen.
    besitze = {b["fahrzeug_id"]: b for b in zugriff.auflisten(a.v, "besitz")}
    eintraege = []
    for fahrzeug in zugriff.auflisten(a.v, "fahrzeug"):
        besitz = besitze.get(fahrzeug["id"])
        if not daten["mit_beendeten"] and _beendet(besitz, a.heute):
            continue
        eintrag = gefiltert(a, "fahrzeug", fahrzeug)
        eintrag["besitz"] = None if besitz is None else gefiltert(a, "besitz", besitz)
        eintraege.append(eintrag)
    return {"eintraege": eintraege}


def _restwerte(a: Anfrage, daten: dict) -> dict:
    return liste(
        a, "restwert", zugriff.auflisten(a.v, "restwert", daten["fahrzeug_id"])
    )


def _regeln(a: Anfrage, daten: dict) -> dict:
    return liste(a, "regel", zugriff.auflisten(a.v, "regel", daten.get("fahrzeug_id")))


def _tankungen(a: Anfrage, daten: dict) -> dict:
    von = date.fromisoformat(daten["von"]) if "von" in daten else date.min
    bis = date.fromisoformat(daten["bis"]) if "bis" in daten else date.max
    tankungen = [
        tankung
        for tankung in zugriff.auflisten(a.v, "tankung", daten["fahrzeug_id"])
        # Der Tag gilt in der Zeitzone von Home Assistant.
        if von
        <= datetime.fromisoformat(tankung["zeitpunkt"]).astimezone(a.zeitzone).date()
        <= bis
    ]
    return liste(a, "tankung", tankungen)


def _kostenposten(a: Anfrage, daten: dict) -> dict:
    posten = zugriff.auflisten(a.v, "kostenposten", daten["fahrzeug_id"])
    if "status" in daten:
        posten = [p for p in posten if p["status"] == daten["status"]]
    return liste(a, "kostenposten", posten)


def _checkheft(a: Anfrage, daten: dict) -> dict:
    fahrzeug_id = daten["fahrzeug_id"]
    zugriff.lesen(a.v, "fahrzeug", fahrzeug_id)
    auswahl = checkheft_auswahl(a)
    posten = [
        p
        for p in zugriff.auflisten(a.v, "kostenposten", fahrzeug_id)
        if berechtigung.im_checkheft(p, auswahl)
    ]
    posten.sort(key=lambda p: (p["datum"], p["km"] or 0, p["id"]))
    return {
        "eintraege": [
            berechtigung.checkheft_filtern(a.benutzer, a.rechte, p) for p in posten
        ]
    }


def _bestaetigen(a: Anfrage, daten: dict) -> dict | None:
    eintrag_id = daten["eintrag_id"]
    vorher = vorhanden(a, "kostenposten", eintrag_id)
    werte = {k: w for k, w in daten.items() if k != "eintrag_id"}
    werte["status"] = "gebucht"
    pruefen_aenderung(a, "kostenposten", "aendern", vorher, werte)
    zugriff.aendern(a.v, "kostenposten", eintrag_id, werte, a.kontext)
    return gefiltert(a, "kostenposten", zugriff.lesen(a.v, "kostenposten", eintrag_id))


_KATEGORIEN = (
    "versicherung",
    "behoerde",
    "wartung",
    "tuning",
    "pflege",
    "leasing_miete",
    "dienstwagen",
    "sonstiges",
    "einnahme",
    "einnahme_energie",
)
_STANDARD_TAGS = ["Urlaub", "Arbeit", "Anhänger", "Langstrecke", "Stadt", "Winter"]
_STANDARD_UNTERARTEN = {
    "versicherung": ["Haftpflicht", "Teilkasko", "Vollkasko"],
    "behoerde": ["Kfz-Steuer", "Zulassung", "Kennzeichen", "Hauptuntersuchung"],
    "wartung": [
        "Inspektion",
        "Reparatur",
        "Verschleißteile",
        "Nachrüstung",
        "Reifen",
        "Motoröl",
        "AdBlue",
        "Kühlmittel",
        "Scheibenwasser",
    ],
    "tuning": [
        "Felgen/Räder",
        "Fahrwerk",
        "Abgasanlage",
        "Motor/Leistung",
        "Karosserie/Optik",
        "Interior",
        "Infotainment",
        "Licht",
        "Audio/Elektronik",
        "Eintragung/Gutachten",
    ],
    "pflege": ["Wäsche", "Aufbereitung", "Pflegemittel"],
    "leasing_miete": ["Rate", "Sonderzahlung", "Abrechnung"],
    "dienstwagen": ["Geldwerter Vorteil", "Eigenanteil"],
    "sonstiges": ["Maut", "Vignette", "Parken", "Strafzettel"],
    "einnahme": ["Mitfahrer", "Teileverkauf", "THG-Prämie", "Bonus"],
    "einnahme_energie": [],
}
# Was im Checkheft steht: Wartung ohne AdBlue und die Hauptuntersuchung
_STANDARD_CHECKHEFT = {
    "wartung": {"an": True, "ausnahmen": ["AdBlue"]},
    "behoerde": {"an": False, "ausnahmen": ["Hauptuntersuchung"]},
    "tuning": {"an": True, "ausnahmen": []},
}
_STANDARD_KRAFTSTOFFSORTEN = {
    "benzin": ["Super E10", "Super E5", "Super Plus", "Premium-Benzin"],
    "diesel": ["Diesel", "Premium-Diesel", "HVO100"],
    "lpg": ["Autogas (LPG)"],
    "cng": ["Erdgas (CNG)"],
}


def _je_gruppe(a: Anfrage, name: str, standard: dict) -> dict:
    """Gespeicherte Gruppen; fehlende kommen aus den Standardwerten."""
    gespeichert = zugriff.einstellung_lesen(a.v, f"auswahl_{name}", {})
    return {
        gruppe: list(gespeichert.get(gruppe, werte))
        for gruppe, werte in standard.items()
    }


def _wirksam(a: Anfrage) -> dict:
    """Die Listen so, wie sie gelten; Standardwerte werden nur ergänzt, nie gespeichert."""
    tags = zugriff.einstellung_lesen(a.v, "auswahl_tags")
    kategorien = zugriff.einstellung_lesen(a.v, "auswahl_kategorien")
    if kategorien is None:
        kategorien = [
            {"schluessel": k, "name": None, "aktiv": True} for k in _KATEGORIEN
        ]
    return {
        "tags": list(_STANDARD_TAGS) if tags is None else tags,
        "unterarten": _je_gruppe(a, "unterarten", _STANDARD_UNTERARTEN),
        "kraftstoffsorten": _je_gruppe(
            a, "kraftstoffsorten", _STANDARD_KRAFTSTOFFSORTEN
        ),
        "kategorien": kategorien,
        "checkheft": checkheft_auswahl(a),
    }


def checkheft_auswahl(a: Anfrage) -> dict:
    """Wahl je Kostenkategorie, wie sie gilt.

    Ausnahmen zählen nur, solange ihre Unterart in der Liste steht.
    """
    unterarten = _je_gruppe(a, "unterarten", _STANDARD_UNTERARTEN)
    return {
        k: wahl
        | {"ausnahmen": [n for n in wahl["ausnahmen"] if n in unterarten.get(k, ())]}
        for k, wahl in _checkheft_gespeichert(a).items()
    }


def _checkheft_gespeichert(a: Anfrage) -> dict:
    """Wahl je Kostenkategorie, vollständig; nicht gespeicherte aus den Standardwerten."""
    gespeichert = zugriff.einstellung_lesen(a.v, "auswahl_checkheft", {})
    aus = {"an": False, "ausnahmen": []}
    return {
        k: gespeichert.get(k, _STANDARD_CHECKHEFT.get(k, aus))
        for k in _KATEGORIEN
        if k in pruefungen.CHECKHEFT_KATEGORIEN
    }


def _auswahllisten(a: Anfrage, daten: dict) -> dict:
    return _wirksam(a) | {
        "vorgaben": {
            "land": zugriff.einstellung_lesen(a.v, "standard_land", STANDARD_LAND),
            "waehrung": zugriff.einstellung_lesen(
                a.v, "standard_waehrung", STANDARD_WAEHRUNG
            ),
        }
    }


def einstellung_speichern(a: Anfrage, schluessel: str, wert: object) -> None:
    """Eine Einstellung nach der Rechteprüfung setzen."""
    alt = zugriff.einstellung_lesen(a.v, schluessel)
    vorher = None if alt is None else {"schluessel": schluessel, "wert": alt}
    art = "anlegen" if vorher is None else "aendern"
    pruefen_aenderung(a, "einstellung", art, vorher, {"wert": wert})
    zugriff.einstellung_setzen(a.v, schluessel, wert, a.kontext)


def _auswahlliste_speichern(a: Anfrage, daten: dict) -> dict:
    einstellung_speichern(a, f"auswahl_{daten['liste']}", daten["werte"])
    return {}


def _ersetzt(werte: list[str], alt: str, neu: str) -> list[str]:
    return [neu if w == alt else w for w in werte]


def _checkheft_umbenennen(a: Anfrage, gruppe: str, alt: str, neu: str) -> None:
    """Der Haken für das Checkheft folgt dem neuen Namen der Unterart."""
    auswahl = _checkheft_gespeichert(a)
    wahl = auswahl.get(gruppe)
    if wahl is None or {alt, neu}.isdisjoint(wahl["ausnahmen"]):
        return
    ausnahmen = [name for name in wahl["ausnahmen"] if name not in (alt, neu)]
    if alt in wahl["ausnahmen"]:
        ausnahmen.append(neu)
    auswahl[gruppe] = {**wahl, "ausnahmen": ausnahmen}
    einstellung_speichern(a, "auswahl_checkheft", auswahl)


def _umbenennen(a: Anfrage, daten: dict) -> dict:
    liste_name, gruppe = daten["liste"], daten.get("gruppe")
    alt, neu = daten["alt"], daten["neu"]
    gruppen = {
        "unterarten": _KATEGORIEN,
        "kraftstoffsorten": tuple(_STANDARD_KRAFTSTOFFSORTEN),
    }.get(liste_name)
    if (gruppen is None) != (gruppe is None) or (
        gruppen is not None and gruppe not in gruppen
    ):
        raise pruefungen.ungueltig("gruppe")
    wirksam = _wirksam(a)[liste_name]
    werte = wirksam if gruppen is None else wirksam[gruppe]
    if alt not in werte:
        raise pruefungen.ungueltig("alt")
    if neu in werte or not pruefungen.listenwert(neu):
        raise pruefungen.ungueltig("neu")

    neue_werte = _ersetzt(werte, alt, neu)
    if gruppen is None:
        speichern = neue_werte
    else:
        speichern = zugriff.einstellung_lesen(a.v, f"auswahl_{liste_name}", {})
        speichern = {**speichern, gruppe: neue_werte}
    einstellung_speichern(a, f"auswahl_{liste_name}", speichern)
    if liste_name == "unterarten":
        _checkheft_umbenennen(a, gruppe, alt, neu)

    geaendert = 0

    def setzen(tabelle: str, datensaetze: list[dict], feld: str) -> None:
        nonlocal geaendert
        for satz in datensaetze:
            if feld == "tags":
                # Ein bereits vorhandenes neues Tag nicht doppelt führen.
                neu_wert = list(dict.fromkeys(_ersetzt(satz["tags"], alt, neu)))
            else:
                neu_wert = neu
            zugriff.aendern(a.v, tabelle, satz["id"], {feld: neu_wert}, a.kontext)
            geaendert += 1

    if liste_name == "tags":
        for tabelle in ("tankung", "ladung", "kostenposten"):
            treffer = [s for s in zugriff.auflisten(a.v, tabelle) if alt in s["tags"]]
            setzen(tabelle, treffer, "tags")
    elif liste_name == "unterarten":
        for tabelle in ("kostenposten", "regel"):
            treffer = [
                s
                for s in zugriff.auflisten(a.v, tabelle)
                if s["kategorie"] == gruppe and s["unterart"] == alt
            ]
            setzen(tabelle, treffer, "unterart")
    else:
        fahrzeuge = zugriff.auflisten(a.v, "fahrzeug")
        passend = {f["id"] for f in fahrzeuge if f["kraftstoffart"] == gruppe}
        setzen(
            "tankung",
            [
                s
                for s in zugriff.auflisten(a.v, "tankung")
                if s["fahrzeug_id"] in passend and s["kraftstoffsorte"] == alt
            ],
            "kraftstoffsorte",
        )
        setzen(
            "fahrzeug",
            [
                f
                for f in fahrzeuge
                if f["id"] in passend and f["kraftstoffsorte_standard"] == alt
            ],
            "kraftstoffsorte_standard",
        )
    return {"geaendert": geaendert}


def _adblue_posten(a: Anfrage, werte: dict, adblue: dict) -> dict:
    ml = adblue["menge_ml"]
    unterarten = _wirksam(a)["unterarten"]["wartung"]
    datum = datetime.fromisoformat(werte["zeitpunkt"]).astimezone(a.zeitzone).date()
    return {
        "fahrzeug_id": werte["fahrzeug_id"],
        "kategorie": "wartung",
        "unterart": "AdBlue" if "AdBlue" in unterarten else None,
        "bezeichnung": "AdBlue",
        "positionen": [
            {
                "bezeichnung": "AdBlue",
                "material": f"{ml // 1000},{ml % 1000 // 10:02d} L",
                "betrag_cent": adblue["betrag_cent"],
            }
        ],
        "betrag_cent": adblue["betrag_cent"],
        "datum": datum.isoformat(),
        "km": werte.get("km"),
    }


def _tankung_speichern() -> Befehl:
    einfach = _speichern("tankung")

    def ausfuehren(a: Anfrage, daten: dict) -> dict | None:
        adblue = daten.get("adblue")
        if adblue is None:
            return einfach.ausfuehren(a, daten)
        werte = daten["werte"]
        if daten.get("eintrag_id") is not None:
            raise pruefungen.ungueltig("adblue")
        fahrzeug = zugriff.lesen(a.v, "fahrzeug", werte["fahrzeug_id"])
        if fahrzeug["kraftstoffart"] != "diesel":
            raise pruefungen.ungueltig("adblue")
        ergebnis = einfach.ausfuehren(a, {"werte": werte})
        posten = _adblue_posten(a, werte, adblue)
        pruefen_aenderung(a, "kostenposten", "anlegen", None, posten)
        zugriff.anlegen(a.v, "kostenposten", posten, a.kontext)
        return ergebnis

    return Befehl(einfach.vorgang, einfach.schema, ausfuehren)


def _adblue_speichern(a: Anfrage, daten: dict) -> dict | None:
    fahrzeug = vorhanden(a, "fahrzeug", daten["fahrzeug_id"])
    if fahrzeug["kraftstoffart"] != "diesel":
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte fahrzeug_id.",
            "fahrzeug_id",
            "adblue_nur_diesel",
        )
    posten = _adblue_posten(a, daten, daten)
    posten["bemerkung"] = daten.get("kommentar")
    pruefen_aenderung(a, "kostenposten", "anlegen", None, posten)
    eintrag_id = zugriff.anlegen(a.v, "kostenposten", posten, a.kontext)
    datensatz = zugriff.lesen(a.v, "kostenposten", eintrag_id)
    km_folge.pruefen(a, "kostenposten", datensatz, None)
    return gefiltert(a, "kostenposten", datensatz)


def _km_rahmen(a: Anfrage, daten: dict) -> dict:
    fahrzeug_id = vorhanden(a, "fahrzeug", daten["fahrzeug_id"])["id"]
    ausser = None
    if "eintrag_id" in daten:
        ausser = (daten["tabelle"], daten["eintrag_id"])
    unten, oben = km_folge.grenzen(a, fahrzeug_id, daten["zeit"], ausser)
    antwort = {
        name: None
        if s is None
        else {"km": s.km, "datum": s.tag.isoformat(), "art": s.art}
        for name, s in (("unten", unten), ("oben", oben))
    }
    antwort["warnung_ab"] = None
    if unten is not None:
        tage = (km_folge.kalendertag(a, daten["zeit"]) - unten.tag).days
        antwort["warnung_ab"] = kennzahlen.warnung_ab(
            fahrzeugdaten(a, fahrzeug_id), a.heute, unten.km, tage
        )
    return antwort


def _ladungen(a: Anfrage, daten: dict) -> dict:
    return liste(a, "ladung", zugriff.auflisten(a.v, "ladung", daten["fahrzeug_id"]))


def _integration_schuetzen(ladung: dict, art: str, werte: dict) -> None:
    """Ladungen aus einer Integration lassen sich nur ergänzen, auch vom Verwalter."""
    if ladung["herkunft"] == "manuell":
        return
    if art == "aendern" and werte.keys() <= berechtigung.ERGAENZUNGEN_LADUNG:
        return
    raise berechtigung.KeinZugriff


def _ladestand_pruefen(ladung: dict, werte: dict) -> None:
    vor, nach = ladung.get("soc_vor"), ladung.get("soc_nach")
    if not {"soc_vor", "soc_nach"} & werte.keys() or vor is None or nach is None:
        return
    if vor >= nach:
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte soc_nach.", "soc_nach", "ladestand"
        )


def _reset_pruefen(ladung: dict) -> None:
    reset, km = ladung.get("anzeige_reset_km"), ladung.get("km")
    if reset is not None and km is not None and reset > km:
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte anzeige_reset_km.",
            "anzeige_reset_km",
            "reset_km",
        )


def _akku_pruefen(a: Anfrage, ladung: dict, vorher: dict | None) -> None:
    """Mehr als 125 % der nutzbaren Akkukapazität gibt es nicht."""
    if vorher is not None and all(
        ladung[feld] == vorher[feld] for feld in ("fahrzeug_id", "wh_gemessen")
    ):
        return
    akku = zugriff.lesen(a.v, "fahrzeug", ladung["fahrzeug_id"])["akku_netto_wh"]
    if akku is not None and ladung["wh_gemessen"] * 4 > akku * 5:
        raise pruefungen.UngueltigeDaten(
            "Ungültiger Wert in Spalte wh_gemessen.", "wh_gemessen", "akku_menge"
        )


def _ladung_speichern() -> Befehl:
    def ausfuehren(a: Anfrage, daten: dict) -> dict:
        werte = dict(daten["werte"])
        eintrag_id = daten.get("eintrag_id")
        vorher = None
        if eintrag_id is None:
            for feld in _LADUNG_PFLICHT:
                if feld not in werte:
                    raise pruefungen.ungueltig(feld)
        else:
            vorher = vorhanden(a, "ladung", eintrag_id)
            pruefen_aenderung(a, "ladung", "aendern", vorher, werte)
            _integration_schuetzen(vorher, "aendern", werte)
        if "fahrzeug_id" in werte and (
            vorher is None or werte["fahrzeug_id"] != vorher["fahrzeug_id"]
        ):
            vorhanden(a, "fahrzeug", werte["fahrzeug_id"])
            besitze = zugriff.auflisten(a.v, "besitz", werte["fahrzeug_id"])
            if _beendet(besitze[-1] if besitze else None, a.heute):
                raise pruefungen.ungueltig("fahrzeug_id")
        if (
            "start" in werte
            and datetime.fromisoformat(werte["start"])
            > a.kontext.zeitpunkt + _UHREN_SPIELRAUM
        ):
            raise pruefungen.ungueltig("start")
        _ladestand_pruefen((vorher or {}) | werte, werte)
        _reset_pruefen((vorher or {}) | werte)
        if vorher is None:
            werte["herkunft"] = "manuell"
            pruefen_aenderung(a, "ladung", "anlegen", None, werte)
            eintrag_id = zugriff.anlegen(a.v, "ladung", werte, a.kontext)
        else:
            zugriff.aendern(a.v, "ladung", eintrag_id, werte, a.kontext)
        datensatz = zugriff.lesen(a.v, "ladung", eintrag_id)
        _akku_pruefen(a, datensatz, vorher)
        km_folge.pruefen(a, "ladung", datensatz, vorher)
        return gefiltert(a, "ladung", datensatz)

    return Befehl("belege_schreiben", schema.LADUNG_SPEICHERN, ausfuehren)


def _ladung_loeschen() -> Befehl:
    einfach = _loeschen("ladung", "belege_schreiben")

    def ausfuehren(a: Anfrage, daten: dict) -> dict:
        ladung = vorhanden(a, "ladung", daten["eintrag_id"])
        _integration_schuetzen(ladung, "loeschen", {})
        return einfach.ausfuehren(a, daten)

    return Befehl(einfach.vorgang, einfach.schema, ausfuehren)


def _eigene_einstellungen(a: Anfrage, daten: dict) -> dict:
    return zugriff.benutzer_einstellungen_lesen(a.v, a.benutzer.id)


def _eigene_einstellung_speichern(a: Anfrage, daten: dict) -> dict:
    schluessel = daten["schluessel"]
    if not isinstance(schluessel, str):
        raise pruefungen.ungueltig("schluessel")
    zugriff.benutzer_einstellung_setzen(
        a.v, a.benutzer.id, schluessel, daten["wert"], a.kontext
    )
    return {}


_VORSCHLAGSFELDER = ("durchgefuehrt_von", "material")
_MAX_VORSCHLAEGE = 200
_MAX_VORSCHLAGSLAENGE = 120


def _vorschlaege(a: Anfrage, daten: dict) -> dict:
    feld = daten["feld"]
    fahrzeug_id = daten.get("fahrzeug_id")
    if feld not in _VORSCHLAGSFELDER or (feld == "material") != (
        fahrzeug_id is not None
    ):
        raise pruefungen.ungueltig("feld")
    if fahrzeug_id is None:
        fahrzeuge = [f["id"] for f in zugriff.auflisten(a.v, "fahrzeug")]
    else:
        fahrzeuge = [vorhanden(a, "fahrzeug", fahrzeug_id)["id"]]
    alle = a.rechte.finanzdetails or a.rechte.verwalten
    zaehler: dict[str, list] = {}
    for fid in fahrzeuge:
        for posten in zugriff.auflisten(a.v, "kostenposten", fid):
            if not alle and posten.get("erstellt_von") != a.benutzer.id:
                continue
            quellen = [posten]
            if feld == "material":
                quellen += posten["positionen"] or []
            for quelle in quellen:
                text = (quelle.get(feld) or "").strip()
                for wert in material.trenne(text) if feld == "material" else [text]:
                    if not wert or len(wert) > _MAX_VORSCHLAGSLAENGE:
                        continue
                    eintrag = zaehler.setdefault(wert.casefold(), [{}, ""])
                    eintrag[0][wert] = eintrag[0].get(wert, 0) + 1
                    eintrag[1] = max(eintrag[1], posten["datum"])
    rangfolge = []
    for schreibweisen, neuestes in zaehler.values():
        haeufig = max(schreibweisen, key=lambda s: schreibweisen[s])
        rangfolge.append((-sum(schreibweisen.values()), _umkehr(neuestes), haeufig))
    rangfolge.sort()
    return {"werte": [r[2] for r in rangfolge[:_MAX_VORSCHLAEGE]]}


def _umkehr(text: str) -> tuple:
    """Sortierschlüssel: neuestes Datum zuerst."""
    return tuple(-ord(z) for z in text)


def _bilder_klein(a: Anfrage, d: dict) -> dict:
    return {"bilder": bild.klein_lesen(a.v, d.get("fahrzeug_ids"))}


def _bild_gross(a: Anfrage, d: dict) -> dict:
    return {"gross": bild.gross_lesen(a.v, d["fahrzeug_id"])}


def _bild_speichern(a: Anfrage, d: dict) -> dict:
    bild.speichern(a.v, d["fahrzeug_id"], d["klein"], d["gross"], a.kontext)
    return {}


def _bild_loeschen(a: Anfrage, d: dict) -> dict:
    bild.loeschen(a.v, d["fahrzeug_id"], a.kontext)
    return {}


BEFEHLE = {
    "fahrzeugbilder_klein": Befehl(
        "fahrzeuge_lesen", schema.BILDER_KLEIN, _bilder_klein
    ),
    "fahrzeugbild": Befehl("fahrzeuge_lesen", schema.FAHRZEUG_PFLICHT, _bild_gross),
    "fahrzeugbild_speichern": Befehl(
        "stammdaten_schreiben", schema.BILD_SPEICHERN, _bild_speichern
    ),
    "fahrzeugbild_loeschen": Befehl(
        "stammdaten_schreiben", schema.FAHRZEUG_PFLICHT, _bild_loeschen
    ),
    "eigene_einstellungen": Befehl(
        "eigene_einstellungen", schema.LEER, _eigene_einstellungen
    ),
    "eigene_einstellung_speichern": Befehl(
        "eigene_einstellungen", schema.EIGENE_EINSTELLUNG, _eigene_einstellung_speichern
    ),
    "kostenposten_vorschlaege": Befehl(
        "kostenposten_lesen", schema.VORSCHLAEGE, _vorschlaege
    ),
    "fahrzeuge": Befehl("fahrzeuge_lesen", schema.FAHRZEUGE, _fahrzeuge),
    "fahrzeug_speichern": _speichern("fahrzeug"),
    "fahrzeug_loeschen": _loeschen("fahrzeug", "stammdaten_schreiben"),
    "besitz_speichern": _speichern("besitz"),
    "besitz_loeschen": _loeschen("besitz", "stammdaten_schreiben"),
    "restwerte": Befehl("finanzstammdaten_lesen", schema.FAHRZEUG_PFLICHT, _restwerte),
    "restwert_speichern": _speichern("restwert"),
    "restwert_loeschen": _loeschen("restwert", "stammdaten_schreiben"),
    "regeln": Befehl("finanzstammdaten_lesen", schema.FAHRZEUG_WAHL, _regeln),
    "regel_speichern": _speichern("regel"),
    "regel_loeschen": _loeschen("regel", "stammdaten_schreiben"),
    "auswahllisten": Befehl("auswahllisten_lesen", schema.LEER, _auswahllisten),
    "auswahlliste_speichern": Befehl(
        "stammdaten_schreiben", schema.AUSWAHLLISTE, _auswahlliste_speichern
    ),
    "tankungen": Befehl("belege_lesen", schema.TANKUNGEN, _tankungen),
    "km_rahmen": Befehl("belege_lesen", schema.KM_RAHMEN, _km_rahmen),
    "auswahlwert_umbenennen": Befehl(
        "stammdaten_schreiben", schema.UMBENENNEN, _umbenennen
    ),
    "tankung_speichern": _tankung_speichern(),
    "ladungen": Befehl("belege_lesen", schema.FAHRZEUG_PFLICHT, _ladungen),
    "ladung_speichern": _ladung_speichern(),
    "ladung_loeschen": _ladung_loeschen(),
    "adblue_speichern": Befehl(
        "kostenposten_schreiben", schema.ADBLUE_SPEICHERN, _adblue_speichern
    ),
    "tankung_loeschen": _loeschen("tankung", "belege_schreiben"),
    "kostenposten": Befehl("kostenposten_lesen", schema.KOSTENPOSTEN, _kostenposten),
    "kostenposten_speichern": _speichern("kostenposten"),
    "checkheft": Befehl("checkheft_lesen", schema.FAHRZEUG_PFLICHT, _checkheft),
    "kostenposten_loeschen": _loeschen("kostenposten", "kostenposten_schreiben"),
    "posten_bestaetigen": Befehl(
        "offene_posten_bestaetigen", schema.BESTAETIGEN, _bestaetigen
    ),
}
