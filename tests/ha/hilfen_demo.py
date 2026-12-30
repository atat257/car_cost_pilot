"""Eingerichtete Integration mit eingespieltem Demodatensatz, Stand 29.12.2026."""

from __future__ import annotations

import json

import pytest

from .hilfen_ap05 import DEMODATEN, vorschau
from .hilfen_ws import Umgebung

STICHTAG = "2026-12-29 12:00:00+01:00"


@pytest.fixture(name="demo")
async def demo_fixture(hass, hass_ws_client, hass_client, freezer):
    """Umgebung und Kennung je Demofahrzeug (nach Name)."""
    # Vor dem Aufbau, damit die Anmeldungen zum Stichtag gehören.
    freezer.move_to(STICHTAG)
    umgebung = await Umgebung(hass, hass_ws_client).aufbauen(daten=False)
    await hass.config.async_set_time_zone("Europe/Berlin")
    client = await hass_client(umgebung.token["admin"])
    ergebnis = await vorschau(client, json.loads(DEMODATEN.read_bytes()))
    await umgebung.ok("import_ausfuehren", import_id=ergebnis["import_id"])
    liste = await umgebung.ok("fahrzeuge", mit_beendeten=True)
    yield umgebung, {f["name"]: f["id"] for f in liste["eintraege"]}
    await umgebung.schliessen()


async def besitzbeginn(umgebung, fahrzeug_id: str) -> str:
    def lesen(v):
        return v.execute(
            "SELECT beginn FROM besitz WHERE fahrzeug_id = ?", (fahrzeug_id,)
        ).fetchone()[0]

    return await umgebung.db(lesen)
