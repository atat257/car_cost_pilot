"""Migration 0007: neue Kategorie „tuning“ in Posten, Regeln und Kategorienliste."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pytest

from custom_components.car_cost_pilot.kern.daten.migrationen import (
    SCHRITTE,
    Migration,
    MigrationsFehler,
    migration_freigeben,
    migrieren,
    zuruecksetzen,
)

from .hilfen import roh, user_version
from .hilfen_uhr import FesteUhr
from .test_migration_ap07c import _schema_laden, _spalten, _tabellen
from .test_migration_fuellstand import EINSTELLUNGEN, FAHRZEUG_A, altbestand_anlegen

SCHEMA_V6 = Path(__file__).parent / "schema_ap12a_v6.sql"
BIS_V6 = [s for s in SCHRITTE if s.version <= 6]
BIS_V7 = [s for s in SCHRITTE if s.version <= 7]
TUNING = {"schluessel": "tuning", "name": None, "aktiv": True}
REGEL_ID = "50000000-0000-4000-8000-000000000001"
POSTEN_ID = "60000000-0000-4000-8000-000000000001"


def _ausfuehren(pfad, sql, *werte):
    v = sqlite3.connect(pfad)
    try:
        v.execute("PRAGMA foreign_keys = ON")
        with v:
            v.execute(sql, werte)
    finally:
        v.close()


def _posten_kopie(pfad, kennung, **abw):
    """Legt einen Posten als Abwandlung des vorhandenen an."""
    v = sqlite3.connect(pfad)
    try:
        v.row_factory = sqlite3.Row
        zeile = dict(
            v.execute(
                "SELECT * FROM kostenposten WHERE id = ?", (POSTEN_ID,)
            ).fetchone()
        )
        zeile.update(id=kennung, **abw)
        spalten = ", ".join(zeile)
        marken = ", ".join("?" * len(zeile))
        with v:
            v.execute(
                f"INSERT INTO kostenposten ({spalten}) VALUES ({marken})",
                list(zeile.values()),
            )
    finally:
        v.close()


def _bestand(pfad, einstellungen=None):
    altbestand_anlegen(pfad, einstellungen=einstellungen, schema=SCHEMA_V6)
    _posten_kopie(
        pfad,
        "60000000-0000-4000-8000-000000000002",
        positionen=json.dumps(
            [{"bezeichnung": "Öl", "betrag_cent": 1000, "material": "5W-30"}]
        ),
        material='Filter "A"\nDichtung',
        betrag_cent=1000,
    )
    _posten_kopie(
        pfad,
        "60000000-0000-4000-8000-000000000003",
        regel_id=REGEL_ID,
        regel_faellig_am="2025-03-01",
        status="offen",
        kategorie="versicherung",
    )
    _posten_kopie(
        pfad,
        "60000000-0000-4000-8000-000000000004",
        geloescht_am="2025-04-01T10:00:00+00:00",
        material="Papierkorb",
    )


def _inhalt(pfad):
    return {
        tabelle: sorted(roh(pfad, f"SELECT * FROM {tabelle}"), key=repr)
        for tabelle in _tabellen(pfad)
        # jede Migration schreibt ins Protokoll; Einstellungen werden einzeln geprüft
        if tabelle not in ("einstellung", "protokoll")
    }


def _einstellungen(pfad):
    return dict(roh(pfad, "SELECT schluessel, wert FROM einstellung"))


def _pruefungen(pfad):
    assert roh(pfad, "PRAGMA foreign_key_check") == []
    assert roh(pfad, "PRAGMA integrity_check") == [("ok",)]
    indizes = [z[1] for z in roh(pfad, "PRAGMA index_list(kostenposten)")]
    assert "kostenposten_fz" in indizes
    with pytest.raises(sqlite3.IntegrityError):
        _posten_kopie(
            pfad,
            "60000000-0000-4000-8000-000000000009",
            regel_id=REGEL_ID,
            regel_faellig_am="2025-03-01",
        )


def test_p1_schemakopie_entspricht_stand_6(tmp_path):
    kopie, frisch = tmp_path / "kopie.db", tmp_path / "frisch.db"
    _schema_laden(kopie, SCHEMA_V6)
    migrieren(frisch, schritte=BIS_V6, uhr=FesteUhr())
    assert user_version(kopie) == user_version(frisch) == 6
    assert _tabellen(kopie) == _tabellen(frisch)
    for tabelle in _tabellen(frisch):
        assert _spalten(kopie, tabelle) == _spalten(frisch, tabelle), tabelle


def test_p1_p2_bestand_bleibt_und_ruecksetzen_ist_wiederholbar(tmp_path):
    pfad = tmp_path / "alt.db"
    _bestand(pfad, EINSTELLUNGEN)
    vorher, einst_vorher = _inhalt(pfad), _einstellungen(pfad)
    spalten_vorher = {t: _spalten(pfad, t) for t in _tabellen(pfad)}
    protokoll_vorher = roh(pfad, "SELECT * FROM protokoll")

    assert migrieren(pfad, schritte=BIS_V7, uhr=FesteUhr()) == 7
    assert user_version(pfad) == 7
    assert _inhalt(pfad) == vorher
    assert set(protokoll_vorher) <= set(roh(pfad, "SELECT * FROM protokoll"))
    assert {t: _spalten(pfad, t) for t in _tabellen(pfad)} == spalten_vorher
    _pruefungen(pfad)
    (sicherung,) = tmp_path.rglob("*vor_v7.db")
    assert user_version(sicherung) == 6

    einst = _einstellungen(pfad)
    liste = json.loads(einst.pop("auswahl_kategorien"))
    alte_liste = json.loads(einst_vorher.pop("auswahl_kategorien"))
    assert liste == [*alte_liste, TUNING]
    assert einst == einst_vorher

    assert zuruecksetzen(pfad, FesteUhr()) == 6
    assert _inhalt(pfad) == vorher
    migration_freigeben(pfad, FesteUhr())
    assert migrieren(pfad, schritte=BIS_V7, uhr=FesteUhr()) == 7
    assert _inhalt(pfad) == vorher
    _pruefungen(pfad)


def test_p1_liste_mit_eigenen_namen_und_ausgeblendeten_bleibt(tmp_path):
    alt = list(EINSTELLUNGEN["auswahl_kategorien"])
    alt[0] = {**alt[0], "name": 'Police "neu"'}
    alt[1] = {**alt[1], "aktiv": False}
    pfad = tmp_path / "alt.db"
    einstellungen = {**EINSTELLUNGEN, "auswahl_kategorien": alt}
    _bestand(pfad, einstellungen)
    migrieren(pfad, schritte=BIS_V7, uhr=FesteUhr())
    assert json.loads(_einstellungen(pfad)["auswahl_kategorien"]) == [*alt, TUNING]


def test_p1_ohne_gespeicherte_liste_wird_keine_angelegt(tmp_path):
    pfad = tmp_path / "alt.db"
    _bestand(pfad, {"papierkorb_tage": 30})
    assert migrieren(pfad, schritte=BIS_V7, uhr=FesteUhr()) == 7
    assert "auswahl_kategorien" not in _einstellungen(pfad)


def test_p1_leere_datenbank_und_frisch_gleich_migriert(tmp_path):
    alt, frisch = tmp_path / "alt.db", tmp_path / "frisch.db"
    _schema_laden(alt, SCHEMA_V6)
    assert migrieren(alt, schritte=BIS_V7, uhr=FesteUhr()) == 7
    assert migrieren(frisch, schritte=BIS_V7, uhr=FesteUhr()) == 7
    assert _tabellen(alt) == _tabellen(frisch)
    for tabelle in _tabellen(frisch):
        assert _spalten(alt, tabelle) == _spalten(frisch, tabelle), tabelle
    for tabelle in ("regel", "kostenposten"):
        for pfad in (alt, frisch):
            ((sql,),) = roh(
                pfad, f"SELECT sql FROM sqlite_master WHERE name = '{tabelle}'"
            )
            assert "'tuning'" in sql, (pfad.name, tabelle)
        for pragma in ("foreign_key_list", "index_list"):
            abfrage = f"PRAGMA {pragma}({tabelle})"
            assert len(roh(alt, abfrage)) == len(roh(frisch, abfrage)), abfrage


def test_p1_pruefregel_nimmt_tuning_und_lehnt_unbekanntes_ab(tmp_path):
    pfad = tmp_path / "alt.db"
    _bestand(pfad)
    migrieren(pfad, schritte=BIS_V7, uhr=FesteUhr())
    _posten_kopie(pfad, "60000000-0000-4000-8000-000000000005", kategorie="tuning")
    _ausfuehren(pfad, "UPDATE regel SET kategorie = 'tuning' WHERE id = ?", REGEL_ID)
    for sql, kennung in (
        ("UPDATE kostenposten SET kategorie = 'zubehoer' WHERE id = ?", POSTEN_ID),
        ("UPDATE regel SET kategorie = 'zubehoer' WHERE id = ?", REGEL_ID),
    ):
        with pytest.raises(sqlite3.IntegrityError):
            _ausfuehren(pfad, sql, kennung)
    assert roh(pfad, "SELECT DISTINCT fahrzeug_id FROM kostenposten") == [(FAHRZEUG_A,)]


def test_p1_abgebrochene_migration_laesst_den_stand_unveraendert(tmp_path):
    (sieben,) = [s for s in SCHRITTE if s.version == 7]
    kaputt = [*BIS_V6, Migration(7, sieben.skript + "\nSELECT * FROM gibt_es_nicht;")]
    pfad = tmp_path / "alt.db"
    _bestand(pfad, EINSTELLUNGEN)
    vorher, einst = _inhalt(pfad), _einstellungen(pfad)
    with pytest.raises(MigrationsFehler):
        migrieren(pfad, schritte=kaputt, uhr=FesteUhr())
    assert user_version(pfad) == 6
    assert _inhalt(pfad) == vorher
    assert _einstellungen(pfad) == einst
