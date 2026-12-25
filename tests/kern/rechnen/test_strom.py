"""AP7d A1/A2: Ladungen als Kosten und Kilometer-Messpunkte."""

from __future__ import annotations

from datetime import date

import pytest

from custom_components.car_cost_pilot.kern.rechnen import eingabe, kennzahlen

from .bausteine import codes, hinweis_paare
from .test_eingabe import (
    META,
    MEZ,
    NY,
    besitz_zeile,
    fahrzeug_zeile,
    posten_zeile,
    tankung_zeile,
)

HEUTE = date(2030, 12, 31)
STICHTAG = date(2030, 6, 30)


def ladung_zeile(tag: str, km: int, betrag: int = 1_000, **abweichungen) -> dict:
    zeile = {
        "id": f"ld-{tag}-{km}",
        "fahrzeug_id": "fz-0001",
        "herkunft": "manuell",
        "quelle_domain": None,
        "session_id": None,
        "revision": None,
        "start": f"{tag}T12:00:00+00:00",
        "ende": None,
        "km": km,
        "wh_gemessen": 30_000,
        "wh_abgerechnet": None,
        "wh_soc": None,
        "akku_netto_wh": None,
        "energie_quelle": None,
        "soc_vor": None,
        "soc_nach": 80,
        "betrag_cent": betrag,
        "original_betrag_cent": None,
        "waehrung": "EUR",
        "kurs_eur": None,
        "kosten_status": "final",
        "ladeart": None,
        "ort_typ": None,
        "ort_name": None,
        "leistung_w": None,
        "tags": [],
        "merker": [],
        "kommentar": None,
        "land": None,
        "anzeige_verbrauch": None,
        "anzeige_reset_km": None,
        "anzeige_ab_laden": None,
        **META,
    }
    zeile.update(abweichungen)
    return zeile


def tanken(tag: str, km: int, betrag: int = 1_000, **abweichungen) -> dict:
    werte = {
        "id": f"tk-{tag}-{km}",
        "zeitpunkt": f"{tag}T12:00:00+00:00",
        "km": km,
        "betrag_cent": betrag,
        "original_betrag_cent": None,
        "waehrung": "EUR",
        "kurs_eur": None,
        "land": None,
        "anzeige_verbrauch": None,
        "tags": [],
        "merker": [],
    } | abweichungen
    return tankung_zeile(**werte)


def offen(**abweichungen) -> dict:
    werte = {"ende": None, "verkaufspreis_cent": None} | abweichungen
    return besitz_zeile(**werte)


def daten(
    ladungen=(),
    *,
    antrieb="elektro",
    besitze=None,
    tankungen=(),
    posten=(),
    zone=MEZ,
    **fahrzeug,
):
    kraftstoff = {"elektro": "strom", "phev": "diesel", "verbrenner": "benzin"}
    fz = fahrzeug_zeile(
        antrieb=antrieb,
        kraftstoffart=kraftstoff[antrieb],
        akku_netto_wh=None if antrieb == "verbrenner" else 58_000,
        **fahrzeug,
    )
    return eingabe.fahrzeugdaten_aus_zeilen(
        fz,
        besitze or [offen()],
        list(tankungen),
        list(posten),
        [],
        zone,
        ladungen=list(ladungen),
    )


def rechne(d, stichtag=None, heute=HEUTE):
    return kennzahlen.kennzahlen(d, heute, stichtag=stichtag)


def laden(k) -> int:
    wert = k.kosten.kategorien["laden"]
    assert wert.gezahlt_cent == wert.angerechnet_cent
    return wert.gezahlt_cent


# ------------------------------------------------------------ Stichtag, Betrag
@pytest.mark.parametrize(
    ("tag", "zaehlt"),
    [("2030-06-29", True), ("2030-06-30", True), ("2030-07-01", False)],
    ids=["davor", "am_stichtag", "danach"],
)
def test_p2_ladung_und_stichtag(tag, zaehlt):
    k = rechne(daten([ladung_zeile(tag, 11_000, 2_345)]), STICHTAG)
    assert laden(k) == (2_345 if zaehlt else 0)
    assert k.km.km_aktuell == (11_000 if zaehlt else 10_000)
    assert k.km.gefahren == (1_000 if zaehlt else 0)


def test_p2_betrag_null_ist_messpunkt():
    k = rechne(daten([ladung_zeile("2030-02-01", 11_000, 0)]))
    assert laden(k) == 0
    assert k.km.km_aktuell == 11_000
    assert "ladungen_fehlen" not in codes(k.hinweise)


def test_p2_ladung_im_papierkorb_zaehlt_nicht():
    weg = ladung_zeile("2030-03-01", 15_000, 900, geloescht_am="2030-03-02T08:00:00Z")
    k = rechne(daten([ladung_zeile("2030-02-01", 11_000, 100), weg]))
    assert laden(k) == 100
    assert k.km.km_aktuell == 11_000


@pytest.mark.parametrize(
    ("zone", "zaehlt"), [(MEZ, False), (NY, True)], ids=["folgetag", "gleicher_tag"]
)
def test_p2_tag_des_beginns_in_der_zeitzone(zone, zaehlt):
    nachts = ladung_zeile("2030-06-30", 11_000, 500, start="2030-06-30T23:30:00+00:00")
    k = rechne(daten([nachts], zone=zone), STICHTAG)
    assert laden(k) == (500 if zaehlt else 0)
    assert k.km.km_aktuell == (11_000 if zaehlt else 10_000)


# --------------------------------------------- Besitz: Regeln wie bei Tankungen
ENDE = {"ende": "2030-06-30", "verkaufspreis_cent": 1_500_000}
ZWEITER = {"id": "bz-0002", "beginn": "2030-09-01", "km_beginn": 20_000}


@pytest.mark.parametrize(
    ("besitze", "tag", "km", "erwartet"),
    [
        ([offen()], "2029-12-31", 9_900, 0),
        ([offen(**ENDE)], "2030-07-05", 12_000, 700),
        ([offen(**ENDE), offen(**ZWEITER)], "2030-07-05", 12_000, 0),
        ([offen(**ENDE), offen(**ZWEITER)], "2030-09-05", 20_500, 700),
    ],
    ids=["vor_dem_besitz", "nach_dem_ende", "zwischen_zwei", "im_zweiten_besitz"],
)
def test_p2_besitzzuordnung_wie_bei_tankungen(besitze, tag, km, erwartet):
    geladen = rechne(daten([ladung_zeile(tag, km, 700)], besitze=besitze))
    getankt = rechne(
        daten(antrieb="verbrenner", tankungen=[tanken(tag, km, 700)], besitze=besitze)
    )
    assert laden(geladen) == getankt.kosten.kategorien["tanken"].gezahlt_cent
    assert laden(geladen) == erwartet
    assert geladen.km.km_aktuell == getankt.km.km_aktuell
    assert geladen.km.gefahren == getankt.km.gefahren


# ------------------------------------------------------------------ Kilometer
def test_p2_ladung_als_hoechster_stand():
    k = rechne(
        daten(
            [ladung_zeile("2030-04-01", 12_000)],
            antrieb="phev",
            tankungen=[tanken("2030-03-01", 11_000)],
        )
    )
    assert k.km.km_aktuell == 12_000
    assert k.km.gefahren == 2_000


def test_p2_ladung_als_zwischenstand_interpoliert_wie_eine_tankung():
    besitze = [offen(beginn="2030-12-01")]
    heute = date(2031, 3, 1)
    ende = tanken("2031-03-01", 15_000)
    mit_ladung = daten(
        [ladung_zeile("2031-01-10", 14_000)],
        antrieb="phev",
        besitze=besitze,
        tankungen=[ende],
        mindest_km_verlauf=0,
    )
    mit_tankung = daten(
        antrieb="phev",
        besitze=besitze,
        tankungen=[tanken("2031-01-10", 14_000), ende],
        mindest_km_verlauf=0,
    )
    ohne = daten(
        antrieb="phev", besitze=besitze, tankungen=[ende], mindest_km_verlauf=0
    )

    def jahre(d):
        return {j.jahr: j.km for j in kennzahlen.kalenderjahre(d, heute)}

    def verlauf(d):
        return [(p.datum, p.gefahren) for p in kennzahlen.verlauf(d, heute)]

    assert jahre(mit_ladung) == jahre(mit_tankung)
    assert verlauf(mit_ladung) == verlauf(mit_tankung)
    assert jahre(mit_ladung)[2030] > jahre(ohne)[2030]


def test_p2_zu_niedriger_stand():
    zu_niedrig = ladung_zeile("2030-03-01", 11_000)
    k = rechne(daten([ladung_zeile("2030-02-01", 12_000), zu_niedrig]))
    assert k.km.km_aktuell == 12_000
    assert ("km_nicht_monoton", zu_niedrig["id"]) in hinweis_paare(k.hinweise)


# --------------------------------------------------------------- Fremdwährung
@pytest.mark.parametrize(
    ("betrag", "hinweis"),
    [(8121, False), (8122, False), (8120, False), (8123, True), (8119, True)],
)
def test_p2_fremdwaehrungshinweis_fuer_ladungen(betrag, hinweis):
    """78,50 CHF × 1,0345 = 81,21 €; maßgeblich bleibt der gespeicherte Betrag."""
    fremd = ladung_zeile(
        "2030-02-01",
        11_000,
        betrag,
        waehrung="CHF",
        original_betrag_cent=7_850,
        kurs_eur="1.0345",
    )
    k = rechne(daten([fremd]))
    paar = ("fremdwaehrung_abweichung", fremd["id"])
    assert (paar in hinweis_paare(k.hinweise)) is hinweis
    assert laden(k) == betrag


# -------------------------------------------------------------------- Summen
def test_p2_summen_aus_gerundeten_kategoriewerten():
    d = daten(
        [
            ladung_zeile("2030-02-01", 11_000, 3_333),
            ladung_zeile("2030-03-01", 12_000, 1_111),
        ],
        antrieb="phev",
        tankungen=[tanken("2030-02-15", 11_500, 5_000)],
        posten=[
            posten_zeile(
                kategorie="einnahme_energie",
                betrag_cent=-1_234,
                datum="2030-03-15",
                leistung_von=None,
                leistung_bis=None,
                status="bezahlt",
            )
        ],
    )
    k = rechne(d)
    assert laden(k) == 4_444
    assert k.kosten.energie_cent == 5_000 + 4_444 - 1_234
    assert k.kosten.gesamt_cent == k.kosten.unterhalt_cent + k.kosten.energie_cent
    assert (
        k.kosten.gesamt_ohne_wertverlust_cent
        == k.kosten.unterhalt_ohne_wertverlust_cent + k.kosten.energie_cent
    )


@pytest.mark.parametrize("antrieb", ["verbrenner", "elektro", "phev"])
def test_p2_kategorie_laden_immer_vorhanden(antrieb):
    k = rechne(daten(antrieb=antrieb))
    assert laden(k) == 0
    assert list(k.kosten.kategorien)[-1] == "laden"


# ----------------------------------------------------------- ladungen_fehlen
@pytest.mark.parametrize("antrieb", ["elektro", "phev"])
@pytest.mark.parametrize(
    ("tage", "fehlt"),
    [([], True), (["2030-07-01"], True), (["2030-06-30"], False)],
    ids=["ohne_ladung", "erst_nach_stichtag", "am_stichtag"],
)
def test_p2_ladungen_fehlen_bis_zur_ersten_ladung(antrieb, tage, fehlt):
    ladungen = [ladung_zeile(t, 11_000) for t in tage]
    k = rechne(daten(ladungen, antrieb=antrieb), STICHTAG)
    assert ("ladungen_fehlen" in codes(k.hinweise)) is fehlt
    assert "stromverbrauch_nicht_berechnet" not in codes(k.hinweise)


def test_p2_verbrenner_ohne_hinweis_ladungen_fehlen():
    k = rechne(daten(antrieb="verbrenner"))
    assert "ladungen_fehlen" not in codes(k.hinweise)
