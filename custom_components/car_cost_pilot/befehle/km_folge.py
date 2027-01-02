"""Kilometerstand gegen die übrigen Belege des Fahrzeugs prüfen (R2)."""

from __future__ import annotations

from datetime import date, datetime

from ..kern.daten import berechtigung, zugriff
from ..kern.daten.fehler import UngueltigeDaten
from ..kern.rechnen.kilometerfolge import Stand, rahmen
from .grundlagen import Anfrage

# Spalte mit Zeitpunkt oder Tag je Tabelle
_ZEITFELD = {"tankung": "zeitpunkt", "ladung": "start", "kostenposten": "datum"}


def _wann(a: Anfrage, text: str) -> tuple[date, datetime | None]:
    """Tag in der Zeitzone von Home Assistant; ein reines Datum hat keine Uhrzeit."""
    if len(text) == 10:
        return date.fromisoformat(text), None
    zeit = datetime.fromisoformat(text)
    return zeit.astimezone(a.zeitzone).date(), zeit


def _sichtbar(a: Anfrage, tabelle: str, fahrzeug_id: str) -> list[dict]:
    """Verglichen wird nur mit Einträgen, die der Benutzer sehen darf."""
    return berechtigung.liste_filtern(
        a.benutzer,
        a.rechte,
        tabelle,
        zugriff.auflisten(a.v, tabelle, fahrzeug_id),
    )


def kalendertag(a: Anfrage, wann: str) -> date:
    return _wann(a, wann)[0]


def grenzen(
    a: Anfrage,
    fahrzeug_id: str,
    wann: str,
    ausser: tuple[str, str] | None = None,
) -> tuple[Stand | None, Stand | None]:
    """Rahmen für einen Stand zu `wann`; `ausser` nennt den eigenen Eintrag."""
    staende = []
    for tabelle, feld in _ZEITFELD.items():
        for satz in _sichtbar(a, tabelle, fahrzeug_id):
            if satz.get("km") is None or (tabelle, satz["id"]) == ausser:
                continue
            tag, zeit = _wann(a, satz[feld])
            staende.append(Stand(tabelle, tag, zeit, satz["km"]))
    besitze = _sichtbar(a, "besitz", fahrzeug_id)
    uebernahme = None
    if besitze and besitze[-1].get("km_beginn") is not None:
        beginn = date.fromisoformat(besitze[-1]["beginn"])
        uebernahme = Stand("uebernahme", beginn, None, besitze[-1]["km_beginn"])
    unten, oben = rahmen(staende, uebernahme, *_wann(a, wann))
    # Der Stand am eingetretenen Ende begrenzt alle Belege bis zu diesem Tag.
    letzter = besitze[-1] if besitze else {}
    if (
        letzter.get("km_ende") is not None
        and letzter.get("ende")
        and not letzter.get("ende_geplant")
    ):
        ende = date.fromisoformat(letzter["ende"])
        if kalendertag(a, wann) <= ende <= a.heute and (
            oben is None or letzter["km_ende"] < oben.km
        ):
            oben = Stand("ende", ende, None, letzter["km_ende"])
    return unten, oben


def ende_pruefen(a: Anfrage, besitz: dict, vorher: dict | None) -> None:
    """Der Stand am Ende liegt nicht unter der Übernahme und den Belegen bis dahin."""
    felder = ("km_ende", "beginn", "km_beginn", "ende")
    if besitz["km_ende"] is None or (
        vorher is not None and all(besitz[f] == vorher[f] for f in felder)
    ):
        return
    beginn = date.fromisoformat(besitz["beginn"])
    ende = date.fromisoformat(besitz["ende"])
    staende = [besitz["km_beginn"] or 0]
    for tabelle, feld in _ZEITFELD.items():
        for satz in _sichtbar(a, tabelle, besitz["fahrzeug_id"]):
            if satz.get("km") is not None and (
                beginn <= kalendertag(a, satz[feld]) <= ende
            ):
                staende.append(satz["km"])
    if besitz["km_ende"] < max(staende):
        raise UngueltigeDaten("Ungültiger Wert in Spalte km_ende.", "km_ende")


def pruefen(a: Anfrage, tabelle: str, satz: dict, vorher: dict | None) -> None:
    """Gespeicherten Stand prüfen; unveränderte Angaben bleiben gültig."""
    feld = _ZEITFELD[tabelle]
    if satz["km"] is None or (
        vorher is not None
        and satz["km"] == vorher["km"]
        and satz["fahrzeug_id"] == vorher["fahrzeug_id"]
        and _wann(a, satz[feld]) == _wann(a, vorher[feld])
    ):
        return
    unten, oben = grenzen(a, satz["fahrzeug_id"], satz[feld], (tabelle, satz["id"]))
    if (unten is not None and satz["km"] < unten.km) or (
        oben is not None and satz["km"] > oben.km
    ):
        # Der Fehler verwirft die ganze Transaktion.
        raise UngueltigeDaten("Ungültiger Wert in Spalte km.", "km", "km_folge")
