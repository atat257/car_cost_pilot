"""AP7d Teil A: Verbrenner unveraendert und Demodaten zum 25.12.2026.

`referenz_ap07d_verbrenner.json` haelt die Antworten der Verbrenner-Demofahrzeuge
vom Stand 7d756b0 (Version 0.7.23) zum 25.12.2026 fest.
"""

import json
from pathlib import Path

import pytest

from .hilfen_ap05 import DEMODATEN, vorschau
from .hilfen_ws import BESITZ, ELEKTRO, Umgebung, ladung

REFERENZ = Path(__file__).with_name("referenz_ap07d_verbrenner.json")
JETZT = "2026-12-25T12:00:00+01:00"
VERBRENNER = ("Musterkombi", "Stadtflitzer", "Erdgaskombi", "Altwagen")
ABFRAGEN = ("kennzahlen", "verlauf", "kalenderjahre", "tankungsliste")
NEUE_SCHLUESSEL = ("laden", "strom", "mix", "geladen_wh", "real_kwh_100km")


@pytest.fixture
async def demo(hass, hass_ws_client, hass_client, freezer):
    freezer.move_to(JETZT)
    umgebung = await Umgebung(hass, hass_ws_client).aufbauen(daten=False)
    client = await hass_client(umgebung.token["admin"])
    inhalt = json.loads(await hass.async_add_executor_job(DEMODATEN.read_bytes))
    ergebnis = await vorschau(client, inhalt)
    assert ergebnis["pruefbericht"]["gueltig"] is True, ergebnis["pruefbericht"]
    await umgebung.ok("import_ausfuehren", import_id=ergebnis["import_id"])
    yield umgebung
    await umgebung.schliessen()


async def _nach_name(demo) -> dict:
    antwort = await demo.ok("fahrzeuge", mit_beendeten=True)
    eintraege = antwort["eintraege"] if isinstance(antwort, dict) else antwort
    return {e["name"]: e["id"] for e in eintraege}


def _ohne_neue(wert):
    if isinstance(wert, dict):
        return {k: _ohne_neue(v) for k, v in wert.items() if k not in NEUE_SCHLUESSEL}
    if isinstance(wert, list):
        return [_ohne_neue(v) for v in wert]
    return wert


def _kategorienbloecke(wert):
    if isinstance(wert, dict):
        if "tanken" in wert:
            yield wert
        for v in wert.values():
            yield from _kategorienbloecke(v)
    elif isinstance(wert, list):
        for v in wert:
            yield from _kategorienbloecke(v)


# ----------------------------------------------------- P1 Verbrenner unveraendert
@pytest.mark.parametrize("name", VERBRENNER)
async def test_p1_werte_wie_vor_der_umstellung(demo, name):
    fz = (await _nach_name(demo))[name]
    referenz = json.loads(
        await demo.hass.async_add_executor_job(REFERENZ.read_text, "utf-8")
    )[name]
    for befehl in ABFRAGEN:
        antwort = await demo.ok(befehl, fahrzeug_id=fz)
        assert _ohne_neue(antwort) == referenz[befehl], befehl


@pytest.mark.parametrize("name", VERBRENNER)
async def test_p1_neu_sind_nur_laden_null_und_strom_mix_leer(demo, name):
    fz = (await _nach_name(demo))[name]
    kennzahlen = await demo.ok("kennzahlen", fahrzeug_id=fz)
    assert kennzahlen["strom"] is None
    assert kennzahlen["mix"] is None
    jahre = await demo.ok("kalenderjahre", fahrzeug_id=fz)
    bloecke = list(_kategorienbloecke([kennzahlen, jahre]))
    assert len(bloecke) == 1 + len(jahre["eintraege"])
    for block in bloecke:
        assert block["laden"] == {"gezahlt_cent": 0, "angerechnet_cent": 0}


# ------------------------------------------------ P2 zwei Fahrzeuge, Papierkorb
@pytest.fixture
async def zwei(hass, hass_ws_client, freezer):
    freezer.move_to(JETZT)
    umgebung = await Umgebung(hass, hass_ws_client).aufbauen(daten=False)
    ids = []
    for name in ("Strom Eins", "Strom Zwei"):
        werte = ELEKTRO | {"name": name}
        fz = (await umgebung.ok("fahrzeug_speichern", werte=werte))["id"]
        await umgebung.ok("besitz_speichern", werte={"fahrzeug_id": fz, **BESITZ})
        ids.append(fz)
    yield umgebung, ids
    await umgebung.schliessen()


async def _stand(umgebung, fz: str) -> tuple[int, int]:
    antwort = await umgebung.ok("kennzahlen", fahrzeug_id=fz)
    return (
        antwort["kosten"]["kategorien"]["laden"]["gezahlt_cent"],
        antwort["km"]["km_aktuell"],
    )


async def test_p2_ladungen_je_fahrzeug_und_papierkorb(zwei):
    umgebung, (eins, andere) = zwei
    erste = await umgebung.ok(
        "ladung_speichern", werte=ladung(eins, "2025-07-01", 12_500, betrag_cent=900)
    )
    await umgebung.ok(
        "ladung_speichern", werte=ladung(andere, "2025-07-01", 14_000, betrag_cent=250)
    )
    assert await _stand(umgebung, eins) == (900, 12_500)
    assert await _stand(umgebung, andere) == (250, 14_000)

    await umgebung.ok("ladung_loeschen", eintrag_id=erste["id"])
    assert await _stand(umgebung, eins) == (0, 10_000)
    assert await _stand(umgebung, andere) == (250, 14_000)
    eintraege = (await umgebung.ok("vergleich", fahrzeug_ids=[eins, andere]))[
        "eintraege"
    ]
    assert [e["kosten"]["kategorien"]["laden"]["gezahlt_cent"] for e in eintraege] == [
        0,
        250,
    ]

    await umgebung.ok(
        "papierkorb_wiederherstellen", tabelle="ladung", eintrag_id=erste["id"]
    )
    assert await _stand(umgebung, eins) == (900, 12_500)


# ------------------------------------------------------- P3 Demodaten Ladungen
DEMO_SOLL = {
    "Stromer": {"km_aktuell": 17_916, "laden_cent": 113_507},
    "Pendlerlimousine": {"km_aktuell": 32_300, "laden_cent": 34_191},
}


@pytest.mark.parametrize("name", DEMO_SOLL)
async def test_p3_km_stand_und_kategorie_laden(demo, name):
    fz = (await _nach_name(demo))[name]
    kennzahlen = await demo.ok("kennzahlen", fahrzeug_id=fz)
    soll = DEMO_SOLL[name]
    assert kennzahlen["km"]["km_aktuell"] == soll["km_aktuell"]
    laden = kennzahlen["kosten"]["kategorien"]["laden"]
    assert laden["gezahlt_cent"] == soll["laden_cent"]
    assert laden["angerechnet_cent"] == soll["laden_cent"]


async def test_p3_stromer_verbrauch(demo):
    fz = (await _nach_name(demo))["Stromer"]
    kennzahlen = await demo.ok("kennzahlen", fahrzeug_id=fz)
    assert kennzahlen["km"]["gefahren"] == 17_904
    assert kennzahlen["strom"]["real_kwh_100km"] == "19.533396"
    assert kennzahlen["mix"] is None


async def test_p3_pendlerlimousine_mischverbrauch(demo):
    fz = (await _nach_name(demo))["Pendlerlimousine"]
    kennzahlen = await demo.ok("kennzahlen", fahrzeug_id=fz)
    mix = kennzahlen["mix"]
    assert mix["km"] == 9_256
    assert mix["l_100km"] == "2.549190"
    assert mix["kwh_100km"] == "10.024946"
    assert mix["l_100km"] == kennzahlen["verbrauch"]["real_l_100km"]


@pytest.mark.parametrize("name", DEMO_SOLL)
async def test_p3_vergleich_jahre_und_verlauf_stimmen_ueberein(demo, name):
    fz = (await _nach_name(demo))[name]
    kennzahlen = await demo.ok("kennzahlen", fahrzeug_id=fz)
    (eintrag,) = (await demo.ok("vergleich", fahrzeug_ids=[fz]))["eintraege"]
    for feld in ("km", "kosten", "verbrauch", "strom", "mix"):
        assert eintrag[feld] == kennzahlen[feld], feld

    jahre = (await demo.ok("kalenderjahre", fahrzeug_id=fz))["eintraege"]
    summe = sum(j["kategorien"]["laden"]["gezahlt_cent"] for j in jahre)
    assert summe == DEMO_SOLL[name]["laden_cent"]

    letzter = (await demo.ok("verlauf", fahrzeug_id=fz))["eintraege"][-1]
    assert letzter["datum"] == kennzahlen["stichtag"]
    assert letzter["gefahren"] == kennzahlen["km"]["gefahren"]
    kosten = kennzahlen["kosten"]
    for feld in ("gesamt_cent", "gesamt_ohne_wertverlust_cent"):
        assert letzter[feld] == kosten[feld], feld
    assert letzter["je_km"] == kosten["je_km"]["gesamt"]


# ------------------------------------- Demodaten Haushalt und Jahreswerte
AKTIV = {
    "Musterkombi",
    "Stadtflitzer",
    "Erdgaskombi",
    "Pendlerlimousine",
    "Stromer",
}


async def test_p3_haushalt_demodaten(demo):
    namen = {kennung: name for name, kennung in (await _nach_name(demo)).items()}

    ohne = await demo.ok("haushalt")
    assert set(ohne) == {"fahrzeuge", "summe_aktiv", "summe_alle"}
    assert all(set(e) == {"fahrzeug_id", "aktiv"} for e in ohne["fahrzeuge"])
    assert {namen[e["fahrzeug_id"]] for e in ohne["fahrzeuge"]} == AKTIV
    assert len(ohne["fahrzeuge"]) == len(AKTIV)
    assert all(e["aktiv"] for e in ohne["fahrzeuge"])
    assert ohne["summe_alle"] is None

    summe = ohne["summe_aktiv"]
    assert summe["je_monat"]["gesamt"] == "211229.021778"
    assert summe["je_jahr"]["gesamt"] == "2534748.261344"
    assert summe["je_jahr"]["gesamt_ohne_wertverlust"] == "1491764.470065"
    assert summe["je_jahr"]["energie"] == "481592.164584"
    assert summe["fahrleistung_jahr"] == "62256.405327"

    mit = await demo.ok("haushalt", mit_vergangenen=True)
    assert {namen[e["fahrzeug_id"]]: e["aktiv"] for e in mit["fahrzeuge"]} == {
        **dict.fromkeys(AKTIV, True),
        "Altwagen": False,
    }
    assert mit["summe_aktiv"] == summe
    assert mit["summe_alle"]["gesamt_cent"] == 4_490_427
    assert mit["summe_alle"]["gefahren"] == 111_450


# (geladen_wh, real_kwh_100km, (km, l_100km, kwh_100km)); sonst (0, None, None)
JAHRE_SOLL = {
    ("Stromer", 2025): (719_489, "19.831496", None),
    ("Stromer", 2026): (2_776_365, "19.461708", None),
    ("Pendlerlimousine", 2026): (1_087_492, None, (9_256, "2.549190", "10.024946")),
}


async def test_p4_jahreswerte_demodaten(demo):
    gesehen, abweichungen = set(), []
    for name, fz in (await _nach_name(demo)).items():
        for j in (await demo.ok("kalenderjahre", fahrzeug_id=fz))["eintraege"]:
            schluessel = (name, j["jahr"])
            gesehen.add(schluessel)
            mix = j["mix"] and tuple(
                j["mix"][f] for f in ("km", "l_100km", "kwh_100km")
            )
            ist = (j["geladen_wh"], j["real_kwh_100km"], mix)
            soll = JAHRE_SOLL.get(schluessel, (0, None, None))
            if ist != soll:
                abweichungen.append((schluessel, soll, ist))
    assert set(JAHRE_SOLL) <= gesehen
    assert abweichungen == []
