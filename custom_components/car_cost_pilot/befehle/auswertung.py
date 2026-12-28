"""Auswertungen des Rechenkerns mit Ergebnisfilter.

Kennzahlen liegen ungefiltert im Speicher, je Fahrzeug und Tag bis zur nächsten
Änderung der Datenbank; gefiltert wird bei jeder Antwort neu.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import asdict
from datetime import date
from typing import Any

from ..kern.daten import berechtigung, zugriff
from ..kern.rechnen import kennzahlen
from ..kern.rechnen.eingabe import fahrzeugdaten_aus_zeilen
from ..kern.rechnen.typen import Fahrzeugdaten
from . import schema
from .grundlagen import Anfrage, Befehl, als_json


def _fahrzeugdaten(a: Anfrage, fahrzeug_id: str) -> Fahrzeugdaten:
    """`NichtGefunden`, wenn das Fahrzeug fehlt oder im Papierkorb liegt."""
    fahrzeug = zugriff.lesen(a.v, "fahrzeug", fahrzeug_id)
    zeilen = (
        zugriff.auflisten(a.v, tabelle, fahrzeug_id)
        for tabelle in ("besitz", "tankung", "kostenposten", "restwert")
    )
    ladungen = zugriff.auflisten(a.v, "ladung", fahrzeug_id)
    return fahrzeugdaten_aus_zeilen(fahrzeug, *zeilen, a.zeitzone, ladungen)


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
        lambda: asdict(kennzahlen.kennzahlen(_fahrzeugdaten(a, fahrzeug_id), a.heute)),
    )


def _verlauf(a: Anfrage, daten: dict) -> dict:
    fahrzeug_id = daten["fahrzeug_id"]
    punkte = _gespeichert(
        a,
        ("verlauf", fahrzeug_id, a.heute),
        lambda: [
            asdict(punkt)
            for punkt in kennzahlen.verlauf(_fahrzeugdaten(a, fahrzeug_id), a.heute)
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
    liste = [_fahrzeugdaten(a, fahrzeug_id) for fahrzeug_id in ids]
    werte = kennzahlen.haushalt(liste, a.heute, *_grenzen(daten))
    return _filtern(a, "haushalt", als_json(asdict(werte)))


def _zeitraum(a: Anfrage, daten: dict) -> dict:
    von, bis = _grenzen(daten)
    werte = [
        als_json(asdict(eintrag))
        for fahrzeug_id in _berechenbare(a)
        if (
            eintrag := kennzahlen.zeitraum(
                _fahrzeugdaten(a, fahrzeug_id), a.heute, von, bis
            )
        )
        is not None
    ]
    return {"eintraege": _filtern(a, "zeitraum", werte)}


def _tankungsliste(a: Anfrage, daten: dict) -> dict:
    zeilen = kennzahlen.tankungsliste(_fahrzeugdaten(a, daten["fahrzeug_id"]), a.heute)
    werte = als_json([asdict(zeile) for zeile in zeilen])
    return {"eintraege": _filtern(a, "tankungsliste", werte)}


def _ladungsliste(a: Anfrage, daten: dict) -> dict:
    zeilen = kennzahlen.ladungsliste(_fahrzeugdaten(a, daten["fahrzeug_id"]), a.heute)
    werte = als_json([asdict(zeile) for zeile in zeilen])
    return {"eintraege": _filtern(a, "ladungsliste", werte)}


def _kalenderjahre(a: Anfrage, daten: dict) -> dict:
    jahre = kennzahlen.kalenderjahre(_fahrzeugdaten(a, daten["fahrzeug_id"]), a.heute)
    werte = als_json([asdict(jahr) for jahr in jahre])
    return {"eintraege": _filtern(a, "kalenderjahre", werte)}


BEFEHLE = {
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
}
