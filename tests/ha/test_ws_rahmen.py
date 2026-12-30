"""AP5 Teil A: Registrierung, Reihenfolge, Rechte, Fehlercodes, Log (Pflicht 1, 2, 4)."""

from __future__ import annotations

import logging

import pytest
from homeassistant.setup import async_setup_component

from custom_components.car_cost_pilot.kern.daten import zugriff
from custom_components.car_cost_pilot.kern.daten.berechtigung import VORGAENGE
from custom_components.car_cost_pilot.kern.daten.fehler import DatenbankFehler

from .hilfen_ha import DOMAIN, zeilen_der_integration
from .hilfen_ws import (
    BEFEHLE,
    FEHLENDE_ID,
    NAMEN,
    PRAEFIX,
    PROFILE,
    TEXTE,
    Abweichungen,
    Umgebung,
    Zaehler,
    darf,
    ergebnis,
    umgebung_fixture,  # noqa: F401  (Fixture `umgebung`)
)

SENTINEL = "URSACHE-AUFF-7731 SELECT * FROM geheim /config/pfad-auff"


# ------------------------------------------------------------------ Registrierung
async def test_genau_die_befehle_des_mvp_sind_registriert(umgebung):
    registriert = {
        typ.removeprefix(PRAEFIX)
        for typ in umgebung.hass.data["websocket_api"]
        if typ.startswith(PRAEFIX)
    }
    assert registriert == set(BEFEHLE)


def test_jeder_befehl_hat_einen_bekannten_vorgang():
    assert set(BEFEHLE.values()) <= set(VORGAENGE)


async def test_befehle_ohne_eintrag_registriert_und_nicht_bereit(hass, hass_ws_client):
    """Registrierung in `async_setup`, nicht je Eintrag."""
    assert await async_setup_component(hass, DOMAIN, {})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": PRAEFIX + "fahrzeuge"})
    antwort = await client.receive_json()
    assert antwort["error"] == {
        "code": "nicht_bereit",
        "message": TEXTE["nicht_bereit"],
    }


async def test_nicht_geladener_eintrag(umgebung):
    """Schritt 0 kommt vor der Rechteprüfung."""
    for profil in ("admin", "ohne"):
        await umgebung.client(profil)
    await umgebung.hass.config_entries.async_unload(umgebung.eintrag.entry_id)
    abweichungen = Abweichungen()
    for befehl in BEFEHLE:
        for profil in ("admin", "ohne"):
            with abweichungen.fall(befehl, profil):
                antwort = await umgebung.ws(profil, befehl)
                abweichungen.pruefe(befehl, profil, "nicht_bereit", ergebnis(antwort))
    abweichungen.melden()


# -------------------------------------------------------------------- Sammelhilfe
@pytest.mark.parametrize(
    "falsch", [(), ("ohne",), ("ohne", "admin")], ids=["keine", "eine", "zwei"]
)
def test_p1_selbsttest_sammelhilfe_meldet_genau_die_falschen_erwartungen(falsch):
    abweichungen = Abweichungen()
    for profil in NAMEN:
        erwartet = "unauthorized" if profil in falsch else "ok"
        abweichungen.pruefe("rechte", profil, erwartet, ergebnis({"success": True}))
    if not falsch:
        abweichungen.melden()
        return
    with pytest.raises(AssertionError) as fehler:
        abweichungen.melden()
    assert str(fehler.value).splitlines()[1:] == [
        f"rechte / {profil}: erwartet 'unauthorized', tatsächlich 'ok'"
        for profil in falsch
    ]


def test_p1_selbsttest_abbruch_eines_falls_beendet_die_pruefung_nicht():
    abweichungen = Abweichungen()
    with abweichungen.fall("rechte", "ohne"):
        raise KeyError("x")
    with abweichungen.fall("rechte", "admin"):
        abweichungen.pruefe("rechte", "admin", 1, 2)
    assert abweichungen.meldungen == [
        "rechte / ohne: Abbruch KeyError: 'x'",
        "rechte / admin: erwartet 1, tatsächlich 2",
    ]


def test_p1_selbsttest_fester_fehlertext_gehoert_zum_ergebnis():
    fehler = {"code": "unauthorized", "message": "anders"}
    assert ergebnis({"success": False, "error": fehler}) != "unauthorized"
    fehler["message"] = TEXTE["unauthorized"]
    assert ergebnis({"success": False, "error": fehler}) == "unauthorized"


# -------------------------------------------------------------------- Rechtematrix
NUR_ADMIN = (
    "fahrzeug_speichern",
    "fahrzeug_loeschen",
    "besitz_speichern",
    "besitz_loeschen",
    "regel_speichern",
    "regel_loeschen",
    "papierkorb",
    "papierkorb_wiederherstellen",
    "papierkorb_endgueltig_loeschen",
    "berechtigungen",
    "berechtigung_speichern",
    "berechtigung_entfernen",
    "protokoll",
    "auswahlliste_speichern",
    "auswahlwert_umbenennen",
)
ERLAUBT = {befehl: {"admin"} for befehl in NUR_ADMIN} | {
    "auswahllisten": {"admin", "erfassen", "finanz", "beide"},
    "verlauf": {"admin", "finanz", "beide"},
}


def test_erwartung_der_matrix_wie_festgelegt():
    assert {b: {p for p in PROFILE if darf(p, b)} for b in ERLAUBT} == ERLAUBT


def _bestand(vorher: dict, nachher: dict) -> str:
    return "Bestand unverändert" if vorher == nachher else "Bestand verändert"


@pytest.mark.parametrize("befehl", list(BEFEHLE))
async def test_matrix(umgebung, befehl):
    """Alle Benutzer nacheinander; die berechtigten Schreiber zuletzt."""
    abweichungen = Abweichungen()
    for profil in NAMEN:
        with abweichungen.fall(befehl, profil):
            eingabe = await umgebung.eingabe(befehl, profil)
            vorher = await umgebung.dump()
            if not darf(profil, befehl):
                erwartet = "unauthorized"
            elif befehl in ("import_ausfuehren", "import_ziele"):
                erwartet = "ungueltige_daten"
            else:
                erwartet = "ok"
            antwort = await umgebung.ws(profil, befehl, **eingabe)
            abweichungen.pruefe(befehl, profil, erwartet, ergebnis(antwort))
            if erwartet == "unauthorized":
                abweichungen.pruefe(
                    befehl,
                    profil,
                    "Bestand unverändert",
                    _bestand(vorher, await umgebung.dump()),
                )
    abweichungen.melden()


FALSCHE_EINGABEN = (
    {},
    {"unbekannt_x": 1},
    {"werte": 5, "fahrzeug_id": 17, "eintrag_id": [], "tabelle": "protokoll"},
    {"werte": {"erstellt_von": "x"}, "import_id": None, "seite": -1},
)


async def test_ohne_recht_immer_unauthorized(umgebung):
    """Die Eingabeprüfung läuft erst nach der Rechteprüfung."""
    abweichungen = Abweichungen()
    vorher = await umgebung.dump()
    for befehl in BEFEHLE:
        for profil in PROFILE:
            if darf(profil, befehl):
                continue
            for eingabe in FALSCHE_EINGABEN:
                with abweichungen.fall(befehl, f"{profil} {eingabe}"):
                    antwort = await umgebung.ws(profil, befehl, **eingabe)
                    abweichungen.pruefe(
                        befehl, profil, "unauthorized", ergebnis(antwort)
                    )
        with abweichungen.fall(befehl, "alle"):
            nachher = await umgebung.dump()
            abweichungen.pruefe(
                befehl, "alle", "Bestand unverändert", _bestand(vorher, nachher)
            )
            vorher = nachher
    abweichungen.melden()


SCHREIBEND = (
    "_speichern",
    "_loeschen",
    "_umbenennen",
    "_bestaetigen",
    "_entfernen",
    "_wiederherstellen",
    "_ausfuehren",
)
LESEND = [b for b in BEFEHLE if not b.endswith(SCHREIBEND)]


async def test_ein_auftrag_im_datenbank_thread_je_lesendem_befehl(
    umgebung, monkeypatch
):
    abweichungen = Abweichungen()
    eingaben = {}
    for befehl in LESEND:
        with abweichungen.fall(befehl, "admin"):
            eingaben[befehl] = await umgebung.eingabe(befehl, "admin")
    await umgebung.client("admin")
    zaehler = Zaehler(monkeypatch)
    for befehl, eingabe in eingaben.items():
        with abweichungen.fall(befehl, "admin"):
            zaehler.anzahl = 0
            await umgebung.ws("admin", befehl, **eingabe)
            # `rechte` darf ohne Auftrag auskommen.
            if befehl != "rechte" or zaehler.anzahl > 1:
                abweichungen.pruefe(befehl, "admin", 1, zaehler.anzahl)
    abweichungen.melden()


@pytest.mark.parametrize("befehl", [b for b in BEFEHLE if b.endswith(SCHREIBEND)])
async def test_ein_auftrag_im_datenbank_thread(umgebung, monkeypatch, befehl):
    eingabe = await umgebung.eingabe(befehl, "admin")
    await umgebung.client("admin")
    zaehler = Zaehler(monkeypatch)
    await umgebung.ws("admin", befehl, **eingabe)
    assert zaehler.anzahl == 1


async def test_rechte_werden_je_anfrage_frisch_gelesen(umgebung):
    benutzer = umgebung.benutzer["ohne"].id
    await umgebung.erwarte("unauthorized", "fahrzeuge", "ohne")
    await umgebung.ok(
        "berechtigung_speichern",
        benutzer_id=benutzer,
        erfassen=True,
        finanzdetails=False,
    )
    await umgebung.ok("fahrzeuge", "ohne")
    await umgebung.ok("berechtigung_entfernen", benutzer_id=benutzer)
    await umgebung.erwarte("unauthorized", "fahrzeuge", "ohne")


@pytest.mark.parametrize(
    ("profil", "erwartet"),
    [
        ("admin", (True, True, True, True)),
        ("erfassen", (False, True, False, False)),
        ("finanz", (False, False, True, False)),
        ("beide", (False, True, True, False)),
        ("ohne", (False, False, False, False)),
    ],
)
async def test_eigene_rechte(umgebung, profil, erwartet):
    schluessel = ("verwalten", "erfassen", "finanzdetails", "admin")
    assert await umgebung.ok("rechte", profil) == dict(
        zip(schluessel, erwartet, strict=True)
    )


async def test_abgelehnter_zugriff_hoechstens_auf_debug(umgebung, caplog):
    caplog.set_level(logging.DEBUG, logger=f"custom_components.{DOMAIN}")
    await umgebung.client("ohne")
    caplog.clear()
    await umgebung.erwarte(
        "unauthorized", "tankung_loeschen", "ohne", eintrag_id=FEHLENDE_ID
    )
    for satz in zeilen_der_integration(caplog):
        assert satz.levelno <= logging.DEBUG
        assert umgebung.benutzer["ohne"].id not in satz.getMessage()
        assert FEHLENDE_ID not in satz.getMessage()


# -------------------------------------------------------------------- Fehlercodes
@pytest.mark.parametrize(
    ("befehl", "eingabe"),
    [
        ("fahrzeug_speichern", {"eintrag_id": FEHLENDE_ID, "werte": {"name": "x"}}),
        ("fahrzeug_loeschen", {"eintrag_id": FEHLENDE_ID}),
        ("besitz_loeschen", {"eintrag_id": FEHLENDE_ID}),
        ("restwert_loeschen", {"eintrag_id": FEHLENDE_ID}),
        ("regel_loeschen", {"eintrag_id": FEHLENDE_ID}),
        ("tankung_loeschen", {"eintrag_id": FEHLENDE_ID}),
        ("kostenposten_speichern", {"eintrag_id": FEHLENDE_ID, "werte": {"km": 1}}),
        ("kostenposten_loeschen", {"eintrag_id": FEHLENDE_ID}),
        ("posten_bestaetigen", {"eintrag_id": FEHLENDE_ID}),
        ("kennzahlen", {"fahrzeug_id": FEHLENDE_ID}),
        ("tankungsliste", {"fahrzeug_id": FEHLENDE_ID}),
        ("kalenderjahre", {"fahrzeug_id": FEHLENDE_ID}),
        ("vergleich", {"fahrzeug_ids": [FEHLENDE_ID]}),
        ("berechtigung_entfernen", {"benutzer_id": "ef" * 16}),
        (
            "papierkorb_wiederherstellen",
            {"tabelle": "tankung", "eintrag_id": FEHLENDE_ID},
        ),
        (
            "papierkorb_endgueltig_loeschen",
            {"tabelle": "tankung", "eintrag_id": FEHLENDE_ID, "bestaetigt": True},
        ),
    ],
)
async def test_nicht_gefunden(umgebung, befehl, eingabe):
    await umgebung.erwarte("not_found", befehl, **eingabe)


def _werfen(ausnahme: Exception):
    def funktion(*args, **kwargs):
        raise ausnahme

    return funktion


def _log_ohne_interna(umgebung: Umgebung, caplog, befehl: str, klasse: str) -> None:
    saetze = [s for s in caplog.records if s.levelno >= logging.INFO]
    texte = [s.getMessage() for s in saetze]
    assert any(klasse in t and befehl in t for t in texte), texte
    for satz in saetze:
        assert satz.exc_info is None
        assert "Traceback" not in satz.getMessage()
        assert SENTINEL not in satz.getMessage()
        assert "pfad-auff" not in satz.getMessage()
        for benutzer in umgebung.benutzer.values():
            assert benutzer.id not in satz.getMessage()
        for kennung in umgebung.ids.values():
            assert kennung not in satz.getMessage()
    # Nur die Einzelheiten auf Stufe debug dürfen den Fehlertext tragen.
    einzelheiten = f"Befehl {befehl}: Einzelheiten"
    for satz in caplog.records:
        if satz.getMessage() == einzelheiten:
            assert satz.levelno == logging.DEBUG
            continue
        text = f"{satz.getMessage()} {satz.exc_info!r}"
        assert "pfad-auff" not in text
        assert umgebung.hass.config.config_dir not in text


@pytest.mark.parametrize(
    "ausnahme",
    [
        RuntimeError(SENTINEL),
        DatenbankFehler(SENTINEL),
        ZeroDivisionError(SENTINEL),
        ValueError(SENTINEL),
    ],
    ids=lambda a: type(a).__name__,
)
async def test_interner_fehler_ohne_interna(umgebung, monkeypatch, caplog, ausnahme):
    await umgebung.client("admin")
    monkeypatch.setattr(zugriff, "auflisten", _werfen(ausnahme))
    caplog.clear()
    await umgebung.erwarte("unknown_error", "fahrzeuge")
    _log_ohne_interna(umgebung, caplog, "fahrzeuge", type(ausnahme).__name__)


async def test_dauerhaft_bedienbar_nach_internem_fehler(umgebung, monkeypatch):
    await umgebung.client("admin")
    with monkeypatch.context() as m:
        m.setattr(zugriff, "auflisten", _werfen(RuntimeError(SENTINEL)))
        await umgebung.erwarte("unknown_error", "fahrzeuge")
    await umgebung.ok("fahrzeuge")
