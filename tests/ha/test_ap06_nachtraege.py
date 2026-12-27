"""AP6 Teil B2: Nachträge aus AP5 (B2.1 Schlüsselliste, B2.2 Rechteprüfung vor `vorbereiten`)."""

from __future__ import annotations

import json
from urllib.parse import urlsplit

import pytest

from custom_components.car_cost_pilot.kern.daten import zugriff

from .hilfen_ap05 import hochladen
from .hilfen_ha import roh
from .hilfen_ws import (
    BEFEHLE,
    PROFILE,
    Abweichungen,
    Umgebung,
    darf,
    ergebnis,
    umgebung_fixture,  # noqa: F401  (Fixture `umgebung`)
)

ERLAUBTE_SCHLUESSEL = {
    "papierkorb_tage",
    "protokoll_monate",
    "auswahl_tags",
    "auswahl_kraftstoffsorten",
    "auswahl_unterarten",
    "auswahl_kategorien",
}
INTERNE_SCHLUESSEL = ("last_sequence", "api_generation", "migration_angehalten")


async def _einstellung_setzen(hass, schluessel: str, wert) -> None:
    await roh(
        hass,
        "INSERT OR REPLACE INTO einstellung (schluessel, wert) VALUES (?, ?)",
        (schluessel, json.dumps(wert)),
    )


async def _export(umgebung, client) -> dict:
    url = (await umgebung.ok("export_vorbereiten"))["url"]
    antwort = await client.get(urlsplit(url).path)
    assert antwort.status == 200, antwort.status
    return json.loads((await antwort.read()).decode("utf-8"))


# ---------------------------------------------------------------------- B2.1
def test_b21_schluesselliste_ist_die_gemeinsame_liste():
    liste = set(zugriff.EINSTELLUNG_SCHLUESSEL)
    assert ERLAUBTE_SCHLUESSEL <= liste
    assert not liste & set(INTERNE_SCHLUESSEL)


async def test_b21_export_enthaelt_nur_schluessel_der_liste(umgebung, hass_client):
    client = await hass_client(umgebung.token["admin"])
    await _einstellung_setzen(umgebung.hass, "last_sequence", 7)
    await _einstellung_setzen(umgebung.hass, "api_generation", 3)
    await _einstellung_setzen(umgebung.hass, "migration_angehalten", {"version": 1})
    await _einstellung_setzen(umgebung.hass, "papierkorb_tage", 45)
    await _einstellung_setzen(umgebung.hass, "protokoll_monate", 18)
    await _einstellung_setzen(umgebung.hass, "auswahl_tags", ["urlaub"])
    inhalt = await _export(umgebung, client)
    schluessel = {z["schluessel"] for z in inhalt["tabellen"]["einstellung"]}
    for intern in INTERNE_SCHLUESSEL:
        assert intern not in schluessel
    assert schluessel <= set(zugriff.EINSTELLUNG_SCHLUESSEL)
    assert {"papierkorb_tage", "protokoll_monate", "auswahl_tags"} <= schluessel
    werte = {z["schluessel"]: z["wert"] for z in inhalt["tabellen"]["einstellung"]}
    assert werte["papierkorb_tage"] == 45
    assert werte["protokoll_monate"] == 18


@pytest.fixture
async def leer(hass, hass_ws_client, hass_client):
    umgebung = await Umgebung(hass, hass_ws_client).aufbauen(daten=False)
    await umgebung.client("admin")
    yield umgebung, await hass_client(umgebung.token["admin"])
    await umgebung.schliessen()


async def test_b21_rundlauf_mit_gesetztem_last_sequence(leer):
    umgebung, client = leer
    await _einstellung_setzen(umgebung.hass, "last_sequence", 12)
    await _einstellung_setzen(umgebung.hass, "api_generation", 2)
    await _einstellung_setzen(umgebung.hass, "papierkorb_tage", 33)
    inhalt = await _export(umgebung, client)
    status, koerper = await hochladen(client, inhalt)
    assert status == 200, (status, koerper)
    assert koerper["pruefbericht"]["gueltig"] is True, koerper["pruefbericht"]
    await umgebung.ok("import_ausfuehren", import_id=koerper["import_id"])
    zeilen = await roh(
        umgebung.hass,
        "SELECT wert FROM einstellung WHERE schluessel = ?",
        ("papierkorb_tage",),
    )
    assert json.loads(zeilen[0][0]) == 33


# ---------------------------------------------------------------------- B2.2
NICHT_ADMINS = [p for p in PROFILE if p != "admin"]
ADMIN_BEFEHLE = [b for b in BEFEHLE if not any(darf(p, b) for p in NICHT_ADMINS)]
LESEBEFEHLE_NICHT_ADMIN = [
    "rechte",
    "fahrzeuge",
    "auswahllisten",
    "verlauf",
    "tankungen",
    "kostenposten",
    "kennzahlen",
    "regeln",
    "restwerte",
]


@pytest.fixture
def benutzerabrufe(hass, monkeypatch):
    """Zählt Abrufe der Benutzerliste."""
    anzahl = [0]
    original = hass.auth.async_get_users

    async def zaehlend(*args, **kwargs):
        anzahl[0] += 1
        return await original(*args, **kwargs)

    monkeypatch.setattr(hass.auth, "async_get_users", zaehlend)
    return anzahl


def test_b22_admin_befehle_sind_nicht_leer():
    assert {"berechtigungen", "export_vorbereiten", "einstellungen"} <= set(
        ADMIN_BEFEHLE
    )


async def _ohne_abruf(umgebung, benutzerabrufe, faelle, erwartet: str) -> None:
    abweichungen = Abweichungen()
    for befehl, profil in faelle:
        with abweichungen.fall(befehl, profil):
            daten = await umgebung.eingabe(befehl, profil)
            benutzerabrufe[0] = 0
            antwort = await umgebung.ws(profil, befehl, **daten)
            abweichungen.pruefe(befehl, profil, erwartet, ergebnis(antwort))
            abweichungen.pruefe(befehl, profil, 0, benutzerabrufe[0])
    abweichungen.melden()


async def test_b22_nicht_admin_ohne_abruf_der_benutzerliste(umgebung, benutzerabrufe):
    faelle = [(b, p) for b in ADMIN_BEFEHLE for p in NICHT_ADMINS]
    await _ohne_abruf(umgebung, benutzerabrufe, faelle, "unauthorized")


async def test_b22_erlaubte_befehle_der_nicht_admins_rufen_keine_benutzerliste_ab(
    umgebung, benutzerabrufe
):
    faelle = [
        (b, p) for p in NICHT_ADMINS for b in LESEBEFEHLE_NICHT_ADMIN if darf(p, b)
    ]
    await _ohne_abruf(umgebung, benutzerabrufe, faelle, "ok")


async def test_b22_admin_ruft_benutzerliste_weiterhin_ab(umgebung, benutzerabrufe):
    benutzerabrufe[0] = 0
    antwort = await umgebung.ok("berechtigungen")
    assert antwort is not None
    assert benutzerabrufe[0] >= 1
