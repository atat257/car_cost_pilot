"""Migration auf Schema 8: Kilometerstand am Ende des Besitzes."""

import sqlite3

import pytest

from custom_components.car_cost_pilot.kern.daten.migrationen import (
    SCHRITTE,
    migrieren,
    zuruecksetzen,
)

from .hilfen import roh, user_version
from .hilfen_uhr import FesteUhr
from .test_migration_ap07c import _schema_laden, _spalten, _tabellen
from .test_migration_fuellstand import EINSTELLUNGEN
from .test_migration_tuning import BIS_V6, SCHEMA_V6, _ausfuehren, _bestand

BIS_V7 = [s for s in SCHRITTE if s.version <= 7]


def _zeilen(pfad):
    """Alle Tabellen als Zeilen nach Spaltennamen, ohne das Protokoll."""
    ergebnis = {}
    for tabelle in _tabellen(pfad):
        if tabelle == "protokoll":
            continue
        namen = [z[1] for z in roh(pfad, f"PRAGMA table_info({tabelle})")]
        ergebnis[tabelle] = sorted(
            (
                dict(zip(namen, z, strict=True))
                for z in roh(pfad, f"SELECT * FROM {tabelle}")
            ),
            key=repr,
        )
    return ergebnis


@pytest.mark.parametrize("ausgang", [6, 7])
def test_p16_migration_ohne_datenaenderung_und_zurueck(tmp_path, ausgang):
    pfad = tmp_path / "alt.db"
    _bestand(pfad, EINSTELLUNGEN)
    if ausgang == 7:
        assert migrieren(pfad, schritte=BIS_V7, uhr=FesteUhr()) == 7
    else:
        assert user_version(pfad) == 6
    sieben = tmp_path / "sieben.db"
    _bestand(sieben, EINSTELLUNGEN)
    migrieren(sieben, schritte=BIS_V7, uhr=FesteUhr())
    vorher = _zeilen(pfad)

    assert migrieren(pfad, uhr=FesteUhr()) == 8
    assert user_version(pfad) == 8
    nachher = _zeilen(pfad)
    assert nachher["besitz"]
    assert [z.pop("km_ende") for z in nachher["besitz"]] == [None] * len(
        nachher["besitz"]
    )
    if ausgang == 6:
        # Schritt 7 ergänzt nur die Kategorienliste in den Einstellungen.
        vorher.pop("einstellung")
        nachher.pop("einstellung")
    assert nachher == vorher
    assert roh(pfad, "PRAGMA foreign_key_check") == []
    assert roh(pfad, "PRAGMA integrity_check") == [("ok",)]
    (sicherung,) = tmp_path.rglob("alt*vor_v8.db")
    assert user_version(sicherung) == 7

    assert zuruecksetzen(pfad, FesteUhr()) == 7
    assert user_version(pfad) == 7
    assert _zeilen(pfad)["besitz"] == _zeilen(sieben)["besitz"]


def test_p16_frisch_gleich_migriert_und_pruefregel(tmp_path):
    alt, frisch = tmp_path / "alt.db", tmp_path / "frisch.db"
    _schema_laden(alt, SCHEMA_V6)
    assert migrieren(alt, schritte=BIS_V6, uhr=FesteUhr()) == 6
    assert migrieren(alt, uhr=FesteUhr()) == 8
    assert migrieren(frisch, uhr=FesteUhr()) == 8
    assert _tabellen(alt) == _tabellen(frisch)
    for tabelle in _tabellen(frisch):
        assert _spalten(alt, tabelle) == _spalten(frisch, tabelle), tabelle
    for pfad in (alt, frisch):
        (spalte,) = [
            z for z in roh(pfad, "PRAGMA table_info(besitz)") if z[1] == "km_ende"
        ]
        # Typ INTEGER, NULL erlaubt
        assert (spalte[2], spalte[3]) == ("INTEGER", 0)

    pfad = tmp_path / "bestand.db"
    _bestand(pfad)
    migrieren(pfad, uhr=FesteUhr())
    for wert in (0, 250_000, None):
        _ausfuehren(pfad, "UPDATE besitz SET km_ende = ?", wert)
    with pytest.raises(sqlite3.IntegrityError):
        _ausfuehren(pfad, "UPDATE besitz SET km_ende = ?", -1)
