"""Ladungsliste, AdBlue-Posten, Zeitfenster der Ladung und Bordcomputerfelder."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from custom_components.car_cost_pilot.kern.daten import papierkorb

from .hilfen_ap05 import datei, fahrzeugzeile, kennung, vorschau
from .hilfen_ws import (  # noqa: F401
    BESITZ,
    ELEKTRO,
    FAHRZEUG,
    PROFILE,
    Umgebung,
    darf,
    kontext,
    ladung,
    tankung,
    umgebung_fixture,
)
from .test_import import _abgelehnt, leer  # noqa: F401

PHEV = ELEKTRO | {"antrieb": "phev", "kraftstoffart": "benzin", "akku_netto_wh": 12_000}
DIESEL = FAHRZEUG | {"name": "Testwagen Diesel", "kraftstoffart": "diesel"}


async def _fahrzeug(umgebung, werte=ELEKTRO) -> str:
    fz = (await umgebung.ok("fahrzeug_speichern", werte=dict(werte)))["id"]
    await umgebung.ok("besitz_speichern", werte=BESITZ | {"fahrzeug_id": fz})
    return fz


async def _laden(umgebung, fz, tag, km, **abw) -> str:
    werte = ladung(fz, tag, km, **abw)
    return (await umgebung.ok("ladung_speichern", werte=werte))["id"]


async def _liste(umgebung, fz, profil="admin") -> dict[str, dict]:
    antwort = await umgebung.ok("ladungsliste", profil, fahrzeug_id=fz)
    return {e["ladung_id"]: e for e in antwort["eintraege"]}


def _zahl(wert):
    return None if wert is None else pytest.approx(float(wert), abs=1e-5)


def _setzen(verbindung, eintrag_id, spalte, wert) -> None:
    verbindung.execute(
        f"UPDATE ladung SET {spalte} = ? WHERE id = ?", (wert, eintrag_id)
    )


async def _referenz(umgebung, fz) -> list[str]:
    ids = [
        await _laden(umgebung, fz, "2025-02-01", 10200, soc_nach=80),
        await _laden(
            umgebung,
            fz,
            "2025-02-10",
            10400,
            wh_gemessen=30_000,
            soc_nach=80,
            anzeige_ab_laden="18.0",
        ),
        await _laden(umgebung, fz, "2025-02-20", 10600, soc_nach=80),
        await _laden(umgebung, fz, "2025-03-01", 10800, wh_gemessen=34_000),
        await _laden(
            umgebung,
            fz,
            "2025-03-10",
            11000,
            wh_gemessen=34_000,
            soc_nach=80,
            anzeige_ab_laden="18.0",
        ),
    ]
    # Abgerechnete Menge und 0 Wh kommen nicht über den Erfassungsbefehl
    await umgebung.db(_setzen, ids[1], "wh_abgerechnet", 34_000)
    await umgebung.db(_setzen, ids[2], "wh_gemessen", 0)
    return ids


# ----------------------------------------------------------------- Ladungsliste


async def test_p6_liste_elektro(umgebung):
    fz = await _fahrzeug(umgebung)
    eins, zwei, drei, vier, fuenf = await _referenz(umgebung, fz)
    liste = await _liste(umgebung, fz)
    assert set(liste) == {eins, zwei, drei, vier, fuenf}
    assert set(liste[eins]) >= {
        "nummer",
        "ladung_id",
        "gefahren",
        "wh",
        "cent_je_kwh",
        "kwh_100km",
        "ausgeschlossen",
        "abweichung",
    }
    ids = (eins, zwei, drei, vier, fuenf)
    assert [liste[i]["gefahren"] for i in ids] == [200] * 5
    assert [liste[i]["wh"] for i in ids] == [30_125, 34_000, 0, 34_000, 34_000]
    assert float(liste[zwei]["cent_je_kwh"]) == _zahl(1234 / 34)
    assert liste[drei]["cent_je_kwh"] is None
    assert liste[eins]["kwh_100km"] is None
    assert float(liste[zwei]["kwh_100km"]) == _zahl(17)
    assert liste[zwei]["ausgeschlossen"] is None
    assert liste[drei]["ausgeschlossen"] == "energie_nicht_positiv"
    assert float(liste[zwei]["abweichung"]) == _zahl(1)
    # Abschnitt beginnt nicht an der unmittelbar vorherigen Ladung
    assert liste[fuenf]["abweichung"] is None
    assert liste[eins]["abweichung"] is None

    await umgebung.ok("ladung_loeschen", eintrag_id=drei)
    assert set(await _liste(umgebung, fz)) == {eins, zwei, vier, fuenf}


async def test_p6_liste_phev_ohne_streckenwerte(umgebung):
    fz = await _fahrzeug(umgebung, PHEV)
    eins = await _laden(
        umgebung, fz, "2025-02-01", 10200, wh_gemessen=8_000, soc_nach=80
    )
    zwei = await _laden(
        umgebung, fz, "2025-02-10", 10400, wh_gemessen=8_000, soc_nach=80
    )
    liste = await _liste(umgebung, fz)
    assert set(liste) == {eins, zwei}
    assert liste[zwei]["gefahren"] == 200
    assert float(liste[zwei]["cent_je_kwh"]) == _zahl(1234 / 8)
    for eintrag in liste.values():
        assert eintrag["kwh_100km"] is None
        assert eintrag["ausgeschlossen"] is None
        assert eintrag["abweichung"] is None


async def test_p6_liste_verbrenner_leer(umgebung):
    antwort = await umgebung.ok("ladungsliste", fahrzeug_id=umgebung.ids["a"])
    assert antwort["eintraege"] == []


@pytest.mark.parametrize("profil", list(PROFILE))
async def test_p6_rechte(umgebung, profil):
    fz = await _fahrzeug(umgebung)
    await _laden(umgebung, fz, "2025-02-01", 10200, soc_nach=80)
    if not darf(profil, "ladungsliste"):
        await umgebung.erwarte("unauthorized", "ladungsliste", profil, fahrzeug_id=fz)
        return
    assert len(await _liste(umgebung, fz, profil)) == 1


async def test_p6_fahrzeug_im_papierkorb_wie_tankungsliste(umgebung):
    fz = (await umgebung.ok("fahrzeug_speichern", werte=dict(ELEKTRO)))["id"]
    await umgebung.ok("fahrzeug_loeschen", eintrag_id=fz)
    vergleich = await umgebung.ws("admin", "tankungsliste", fahrzeug_id=fz)
    antwort = await umgebung.ws("admin", "ladungsliste", fahrzeug_id=fz)
    assert antwort["success"] == vergleich["success"], antwort
    if antwort["success"]:
        assert antwort["result"]["eintraege"] == []
    else:
        assert antwort["error"]["code"] == vergleich["error"]["code"]


@pytest.mark.parametrize("profil", ["erfassen", "finanz", "beide"])
async def test_p6_strom_und_mix_ohne_kostenfelder(umgebung, profil):
    elektro = await _fahrzeug(umgebung)
    await _referenz(umgebung, elektro)
    hybrid = await _fahrzeug(umgebung, PHEV)
    for tag, km in (("2025-02-01", 10500), ("2025-03-01", 11500)):
        werte = tankung(hybrid, tag, km, voll=True)
        await umgebung.ok("tankung_speichern", werte=werte)
        await _laden(umgebung, hybrid, tag, km + 1, wh_gemessen=8_000, soc_nach=80)
    finanz = profil != "erfassen"
    for fz, feld in ((elektro, "strom"), (hybrid, "mix")):
        antwort = await umgebung.ok("kennzahlen", profil, fahrzeug_id=fz)
        assert antwort[feld], (profil, feld)
        assert bool(antwort.get("kosten")) is finanz
    eintraege = (
        await umgebung.ok("vergleich", profil, fahrzeug_ids=[elektro, hybrid])
    )["eintraege"]
    assert eintraege[0]["strom"] and eintraege[1]["mix"]
    assert all(bool(e.get("kosten")) is finanz for e in eintraege)


# ------------------------------------------------------- AdBlue und Zeitfenster


async def _posten(umgebung, fz) -> list[dict]:
    antwort = await umgebung.ok("kostenposten", fahrzeug_id=fz)
    return antwort["eintraege"]


@pytest.mark.parametrize("betrag", [1_850, 0])
@pytest.mark.parametrize("weg", ["tankung_speichern", "adblue_speichern"])
async def test_p11_adblue_ein_posten_mit_einer_position(umgebung, weg, betrag):
    fz = await _fahrzeug(umgebung, DIESEL)
    mengen = {"menge_ml": 12_500, "betrag_cent": betrag}
    if weg == "tankung_speichern":
        werte = tankung(fz, "2025-07-01", 40000)
        await umgebung.ok(weg, werte=werte, adblue=mengen)
    else:
        await umgebung.ok(
            weg,
            fahrzeug_id=fz,
            zeitpunkt="2025-07-01T12:00:00+02:00",
            km=40000,
            **mengen,
        )
    (posten,) = await _posten(umgebung, fz)
    assert posten["betrag_cent"] == betrag
    assert not posten.get("material")
    (position,) = posten["positionen"]
    assert position["bezeichnung"] == "AdBlue"
    assert position["material"] == "12,50 L"
    assert position["betrag_cent"] == betrag

    neu = {"betrag_cent": betrag + 150, "positionen": [position | {}]}
    neu["positionen"][0]["betrag_cent"] = betrag + 150
    await umgebung.ok("kostenposten_speichern", eintrag_id=posten["id"], werte=neu)
    (geaendert,) = await _posten(umgebung, fz)
    assert geaendert["betrag_cent"] == betrag + 150
    assert geaendert["positionen"][0]["material"] == "12,50 L"


def _in_minuten(minuten: int) -> str:
    return (datetime.now(UTC) + timedelta(minutes=minuten)).isoformat()


@pytest.mark.parametrize("aendern", [False, True], ids=["anlegen", "aendern"])
async def test_p11_ladung_kurz_in_der_zukunft(umgebung, aendern):
    fz = await _fahrzeug(umgebung)
    werte = ladung(fz, "2025-07-01", 12500)
    zusatz = {}
    if aendern:
        zusatz["eintrag_id"] = await _laden(umgebung, fz, "2025-07-01", 12500)
    neu = {"start": _in_minuten(9)} if aendern else werte | {"start": _in_minuten(9)}
    await umgebung.ok("ladung_speichern", werte=neu, **zusatz)
    vorher = await umgebung.dump()
    zu_spaet = {"start": _in_minuten(11)}
    if not aendern:
        zu_spaet = werte | zu_spaet
    fehler = await umgebung.fehler("ladung_speichern", werte=zu_spaet, **zusatz)
    assert "start" in fehler["message"], fehler
    assert await umgebung.dump() == vorher


# ------------------------------------------------------- Bordcomputer am Befehl


async def test_p13_loeschen_und_wiederherstellen(umgebung):
    fz = await _fahrzeug(umgebung)
    await _laden(umgebung, fz, "2025-02-01", 10200, soc_nach=80)
    wert = await _laden(
        umgebung,
        fz,
        "2025-02-10",
        10400,
        soc_nach=80,
        anzeige_verbrauch="16.0",
    )
    reset = await _laden(
        umgebung, fz, "2025-02-20", 10600, soc_nach=80, anzeige_reset_km=10400
    )
    await _laden(
        umgebung,
        fz,
        "2025-03-01",
        10900,
        soc_nach=80,
        anzeige_verbrauch="17.0",
    )

    async def strom() -> dict:
        return (await umgebung.ok("kennzahlen", fahrzeug_id=fz))["strom"]

    voll = await strom()
    assert voll["anzeige_km"] == 700
    assert float(voll["anzeige_kwh_100km"]) == _zahl((16 * 200 + 17 * 500) / 700)
    # Ohne den ersten Wert deckt der zweite ab dem Zählerstart 10400 nur 300 km
    for kennung_, strecke in ((wert, 300), (reset, 700)):
        await umgebung.db(papierkorb.loeschen, "ladung", kennung_, kontext())
        ohne = await strom()
        assert ohne["anzeige_km"] == strecke
        await umgebung.ok(
            "papierkorb_wiederherstellen", tabelle="ladung", eintrag_id=kennung_
        )
        assert await strom() == voll


@pytest.mark.parametrize("fall", ["anlegen", "reset_aendern", "km_aendern"])
async def test_p15_reset_km_ueber_kilometerstand(umgebung, fall):
    fz = await _fahrzeug(umgebung)
    zusatz = {}
    werte = ladung(fz, "2025-07-01", 12500, anzeige_reset_km=12501)
    if fall != "anlegen":
        zusatz["eintrag_id"] = await _laden(
            umgebung, fz, "2025-07-01", 12500, anzeige_reset_km=12500
        )
        werte = (
            {"anzeige_reset_km": 12501} if fall == "reset_aendern" else {"km": 12499}
        )
    vorher = await umgebung.dump()
    fehler = await umgebung.fehler("ladung_speichern", werte=werte, **zusatz)
    assert "reset_km" in fehler["message"], fehler
    assert await umgebung.dump() == vorher


@pytest.mark.parametrize(
    ("feld", "wert"),
    [("anzeige_ab_laden", "abc"), ("anzeige_reset_km", -1)],
)
async def test_p15_ungueltige_bordcomputerwerte(umgebung, feld, wert):
    fz = await _fahrzeug(umgebung)
    vorher = await umgebung.dump()
    werte = ladung(fz, "2025-07-01", 12500, **{feld: wert})
    fehler = await umgebung.fehler("ladung_speichern", werte=werte)
    assert feld.removeprefix("anzeige_") in fehler["message"], fehler
    assert await umgebung.dump() == vorher


# --------------------------------------------------------------- Export, Import


async def test_p15_export_enthaelt_beide_spalten(umgebung, hass_client_no_auth):
    fz = await _fahrzeug(umgebung)
    await _laden(
        umgebung,
        fz,
        "2025-07-01",
        12500,
        anzeige_reset_km=12000,
        anzeige_ab_laden="17.5",
    )
    url = (await umgebung.ok("export_vorbereiten"))["url"]
    client = await hass_client_no_auth()
    daten = await (await client.get(url)).json(content_type=None)
    assert daten["schema_version"] == 6
    (zeile,) = daten["tabellen"]["ladung"]
    assert (zeile["anzeige_reset_km"], zeile["anzeige_ab_laden"]) == (12000, "17.5")


def _importdatei(version: int, spalten: dict) -> dict:
    fz = fahrzeugzeile(1, antrieb="elektro", kraftstoffart="strom")
    fz["akku_netto_wh"] = 58_000
    zeile = {"id": kennung(3), "herkunft": "manuell"} | ladung(
        fz["id"], "2025-02-10", 10500, **spalten
    )
    return datei(
        {
            "fahrzeug": [fz],
            "besitz": [{"id": kennung(2), "fahrzeug_id": fz["id"]} | BESITZ],
            "ladung": [zeile],
        },
        schema_version=version,
    )


@pytest.mark.parametrize(
    ("version", "spalten"),
    [
        (4, {}),
        (5, {"anzeige_verbrauch": "16.5"}),
        (6, {"anzeige_reset_km": 10000, "anzeige_ab_laden": "17.5"}),
    ],
)
async def test_p15_import_der_versionen(leer, version, spalten):  # noqa: F811
    umgebung, client = leer
    ergebnis = await vorschau(client, _importdatei(version, spalten))
    assert ergebnis["pruefbericht"]["gueltig"] is True, ergebnis
    await umgebung.ok("import_ausfuehren", import_id=ergebnis["import_id"])
    gespeichert = await umgebung.lesen("ladung", kennung(3))
    for spalte in ("anzeige_reset_km", "anzeige_ab_laden"):
        assert gespeichert[spalte] == spalten.get(spalte)


@pytest.mark.parametrize(
    ("version", "spalten"),
    [
        (3, {}),
        (7, {}),
        (6, {"anzeige_reset_km": 10501}),
        (6, {"anzeige_ab_laden": "abc"}),
    ],
)
async def test_p15_import_abgelehnt(leer, version, spalten):  # noqa: F811
    umgebung, client = leer
    await _abgelehnt(umgebung, client, _importdatei(version, spalten))
