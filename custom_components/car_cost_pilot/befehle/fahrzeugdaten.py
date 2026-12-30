"""Eingaben des Rechenkerns aus der Datenbank."""

from __future__ import annotations

from ..kern.daten import zugriff
from ..kern.rechnen.eingabe import fahrzeugdaten_aus_zeilen
from ..kern.rechnen.typen import Fahrzeugdaten
from .grundlagen import Anfrage


def fahrzeugdaten(a: Anfrage, fahrzeug_id: str) -> Fahrzeugdaten:
    """`NichtGefunden`, wenn das Fahrzeug fehlt oder im Papierkorb liegt."""
    fahrzeug = zugriff.lesen(a.v, "fahrzeug", fahrzeug_id)
    zeilen = (
        zugriff.auflisten(a.v, tabelle, fahrzeug_id)
        for tabelle in ("besitz", "tankung", "kostenposten", "restwert")
    )
    ladungen = zugriff.auflisten(a.v, "ladung", fahrzeug_id)
    return fahrzeugdaten_aus_zeilen(fahrzeug, *zeilen, a.zeitzone, ladungen)
