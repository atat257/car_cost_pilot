"""Migration 0006: Bordcomputerwerte am Ladevorgang (Schema 5 nach 6)."""

import sqlite3
from pathlib import Path

import pytest

from custom_components.car_cost_pilot.kern.daten.migrationen import (
    SCHRITTE,
    Migration,
    MigrationsFehler,
    migrieren,
)

from .hilfen import roh, user_version
from .hilfen_uhr import FesteUhr
from .test_migration_ap07c import _inhalt_gleich, _schema_laden, _spalten, _tabellen
from .test_migration_fuellstand import FAHRZEUG_A, ZEIT, _fahrzeug, _zeile

SCHEMA_V5 = Path(__file__).parent / "schema_ap07d_v5.sql"
BIS_V5 = [s for s in SCHRITTE if s.version <= 5]
BIS_V6 = [s for s in SCHRITTE if s.version <= 6]
NEUE_SPALTEN = {"anzeige_reset_km", "anzeige_ab_laden"}


def _ladung(v: sqlite3.Connection, nummer: int, **abw) -> str:
    kennung = f"00000000-0000-4000-8000-0000000006{nummer:02d}"
    _zeile(
        v,
        "ladung",
        **{
            "id": kennung,
            "fahrzeug_id": FAHRZEUG_A,
            "herkunft": "manuell",
            "start": f"2025-03-{nummer:02d}T18:00:00+01:00",
            "km": 11000 + nummer,
            "wh_gemessen": 30_000,
            "betrag_cent": 1_200,
            "soc_nach": 80.5,
            "anzeige_verbrauch": "16.5",
            "erstellt_am": ZEIT,
            "erstellt_von": "u",
            "geaendert_am": ZEIT,
            "geaendert_von": "u",
        }
        | abw,
    )
    return kennung


@pytest.fixture
def altdatei(tmp_path) -> Path:
    pfad = tmp_path / "car_cost_pilot.db"
    _schema_laden(pfad, SCHEMA_V5)
    v = sqlite3.connect(pfad)
    try:
        _fahrzeug(v, FAHRZEUG_A, "Stromer")
        _ladung(v, 1)
        _ladung(v, 2, wh_abgerechnet=31_000, soc_nach=None)
        v.commit()
    finally:
        v.close()
    return pfad


def _inhalt(pfad) -> list:
    spalten = "id, km, wh_gemessen, wh_abgerechnet, betrag_cent, soc_nach, "
    return roh(
        pfad, f"SELECT {spalten} anzeige_verbrauch, revision FROM ladung ORDER BY id"
    )


def test_p15_schemakopie_entspricht_stand_5(tmp_path):
    frisch = tmp_path / "frisch5.db"
    migrieren(frisch, schritte=BIS_V5, uhr=FesteUhr())
    kopie = tmp_path / "kopie5.db"
    _schema_laden(kopie, SCHEMA_V5)
    _inhalt_gleich(frisch, kopie)


def test_p15_migration_erhaelt_werte_und_sichert(altdatei, tmp_path):
    vorher = _inhalt(altdatei)
    assert migrieren(altdatei, schritte=BIS_V6, uhr=FesteUhr()) == 6
    assert user_version(altdatei) == 6
    assert _inhalt(altdatei) == vorher
    assert roh(altdatei, "SELECT anzeige_reset_km, anzeige_ab_laden FROM ladung") == [
        (None, None),
        (None, None),
    ]
    sicherungen = list(tmp_path.rglob("*vor_v6.db"))
    assert len(sicherungen) == 1
    assert user_version(sicherungen[0]) == 5
    assert not NEUE_SPALTEN & set(_spalten(sicherungen[0], "ladung"))


def test_p15_frisch_gleich_migriert(altdatei, tmp_path):
    migrieren(altdatei, uhr=FesteUhr())
    frisch = tmp_path / "frisch.db"
    migrieren(frisch, uhr=FesteUhr())
    assert _tabellen(frisch) == _tabellen(altdatei)
    assert NEUE_SPALTEN <= set(_spalten(altdatei, "ladung"))
    _inhalt_gleich(frisch, altdatei)


@pytest.mark.parametrize("art", ["frisch", "migriert"])
def test_p15_grenzen_reset_km(altdatei, tmp_path, art):
    pfad = altdatei
    if art == "frisch":
        pfad = tmp_path / "neu" / "car_cost_pilot.db"
        pfad.parent.mkdir()
    migrieren(pfad, uhr=FesteUhr())
    v = sqlite3.connect(pfad)
    try:
        if art == "frisch":
            _fahrzeug(v, FAHRZEUG_A, "Stromer")
        km = 11010
        for nummer, wert in ((10, None), (11, 0), (12, km + 1)):
            _ladung(v, nummer, km=km + 1, anzeige_reset_km=wert)
        for nummer, wert in ((13, -1), (14, km + 1)):
            with pytest.raises(sqlite3.IntegrityError):
                _ladung(v, nummer, km=km, anzeige_reset_km=wert)
        with pytest.raises(sqlite3.IntegrityError):
            v.execute("UPDATE ladung SET km = km - 1 WHERE anzeige_reset_km = km")
    finally:
        v.close()


def test_p15_fehler_wird_zurueckgerollt(altdatei):
    vorher = _inhalt(altdatei)
    sechs = next(s for s in SCHRITTE if s.version == 6)
    kaputt = [*BIS_V5, Migration(6, sechs.skript + "\nSELECT * FROM gibt_es_nicht;")]
    with pytest.raises(MigrationsFehler):
        migrieren(altdatei, schritte=kaputt, uhr=FesteUhr())
    assert user_version(altdatei) == 5
    assert not NEUE_SPALTEN & set(_spalten(altdatei, "ladung"))
    assert _inhalt(altdatei) == vorher


def test_p15_zweiter_lauf_ohne_wirkung(altdatei, tmp_path):
    migrieren(altdatei, uhr=FesteUhr())
    vorher = altdatei.read_bytes()
    sicherungen = sorted(tmp_path.rglob("*.db"))
    assert migrieren(altdatei, uhr=FesteUhr()) == SCHRITTE[-1].version
    assert altdatei.read_bytes() == vorher
    assert sorted(tmp_path.rglob("*.db")) == sicherungen
