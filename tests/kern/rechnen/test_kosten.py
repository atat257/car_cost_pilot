"""AP2 Kosten (R3, E1, G3, R10/E3) über `kennzahlen.kennzahlen`.

Referenzfall K: Leasing ab 01.01.2030 (10.000 km), Stichtag 31.03.2030 (90 Besitztage),
Kosten aller Kategorien, Periodisierung, Erstattungen, offene Posten. Sollwerte sind aus
den Rechenregeln hergeleitet (Herleitung in den Kommentaren).
"""

from __future__ import annotations

import dataclasses
import random
from datetime import timedelta
from decimal import Decimal

import pytest

from custom_components.car_cost_pilot.kern.rechnen import kennzahlen as kz
from custom_components.car_cost_pilot.kern.rechnen import typen

from .bausteine import (
    ALLE_KATEGORIEN,
    BLOECKE,
    KATEGORIEN,
    besitz,
    codes,
    d,
    daten,
    hinweis_paare,
    kauf,
    posten,
    restwert,
    tankung,
)

HEUTE = d("2030-03-31")


def fall_k():
    b = besitz(
        beginn="2030-01-01", km_beginn=10_000, ende="2032-12-31", ende_geplant=True
    )
    kp = [
        # 365,00 € für 2030 → 90/365 angerechnet = 90,00 €
        posten("2030-01-01", "versicherung", 36500, von="2030-01-01", bis="2030-12-31"),
        # 120,00 € für 10.01.2030–09.01.2031 → 81/365 → 26,63 €
        posten("2030-01-10", "behoerde", 12000, von="2030-01-10", bis="2031-01-09"),
        posten("2030-02-15", "wartung", 25050, km=11_000),
        posten("2030-03-31", "pflege", 1999),
        posten("2030-04-01", "sonstiges", 500),  # nach dem Stichtag
        posten(
            "2030-01-01", "leasing_miete", 29900, von="2030-01-01", bis="2030-01-31"
        ),
        posten(
            "2030-02-01", "leasing_miete", 29900, von="2030-02-01", bis="2030-02-28"
        ),
        posten(
            "2030-03-01", "leasing_miete", 29900, von="2030-03-01", bis="2030-03-31"
        ),
        posten("2030-03-15", "einnahme", -5000),
        posten("2030-03-20", "einnahme_energie", -1234),
        posten("2030-03-01", "versicherung", 10000, status="offen"),
        posten("2030-05-01", "wartung", 7000, status="offen"),
    ]
    tk = [
        tankung("2030-01-05", 10_300, 30_000, 5100),
        tankung("2030-02-10", 10_900, 40_000, 6800),
        tankung("2030-03-20", 11_500, 35_000, 6300),
    ]
    return daten([b], tk, kp)


@pytest.fixture
def k():
    return kz.kennzahlen(fall_k(), HEUTE)


ERWARTET_K = {
    "behoerde": (12000, 2663),
    "versicherung": (36500, 9000),
    "leasing_miete": (89700, 89700),
    "pflege": (1999, 1999),
    "wartung": (25050, 25050),
    "tuning": (0, 0),
    "sonstiges": (0, 0),
    "dienstwagen": (0, 0),
    "einnahme": (-5000, -5000),
    "einnahme_energie": (-1234, -1234),
    "tanken": (18200, 18200),
}


def test_kategorien_gezahlt_und_angerechnet(k):
    assert set(k.kosten.kategorien) == set(ALLE_KATEGORIEN)
    for kategorie, (gezahlt, angerechnet) in ERWARTET_K.items():
        wert = k.kosten.kategorien[kategorie]
        assert (wert.gezahlt_cent, wert.angerechnet_cent) == (gezahlt, angerechnet), (
            kategorie
        )


def test_kategoriewert_typ(k):
    wert = k.kosten.kategorien["versicherung"]
    assert wert == typen.Kategoriewert(gezahlt_cent=36500, angerechnet_cent=9000)


def test_bloecke(k):
    kosten = k.kosten
    # 2663 + 9000 + 89700 + 1999 + 25050 + 0 + 0 − 5000
    assert kosten.unterhalt_cent == 123_412
    assert kosten.unterhalt_ohne_wertverlust_cent == 123_412
    assert kosten.energie_cent == 18_200 - 1234
    assert kosten.gesamt_cent == 140_378
    assert kosten.gesamt_ohne_wertverlust_cent == 140_378


def test_offene_posten_getrennt(k):
    assert k.kosten.offen_anzahl == 2
    assert k.kosten.offen_summe_cent == 17_000


SAETZE_K = {
    "gesamt": ("1559.755556", "47475.059722", "569700.716667", "93.585333"),
    "gesamt_ohne_wertverlust": (
        "1559.755556",
        "47475.059722",
        "569700.716667",
        "93.585333",
    ),
    "unterhalt": ("1371.244444", "41737.252778", "500847.033333", "82.274667"),
    "unterhalt_ohne_wertverlust": (
        "1371.244444",
        "41737.252778",
        "500847.033333",
        "82.274667",
    ),
    "energie": ("188.511111", "5737.806944", "68853.683333", "11.310667"),
}


@pytest.mark.parametrize("block", BLOECKE)
def test_saetze(k, block):
    """Je Tag = Block / 90; je Monat × 30,4375; je Jahr × 365,25; je km / 1.500."""
    tag, monat, jahr, je_km = SAETZE_K[block]
    assert k.kosten.je_tag[block] == Decimal(tag)
    assert k.kosten.je_monat[block] == Decimal(monat)
    assert k.kosten.je_jahr[block] == Decimal(jahr)
    assert k.kosten.je_km[block] == Decimal(je_km)


def test_ohne_kaufbesitz_kein_wertverlust(k):
    assert k.kosten.wertverlust.restwert_cent is None
    assert k.kosten.wertverlust.wertverlust_cent is None
    assert codes(k.hinweise) == set()


# ------------------------------------------------------------- Periodisierung
def _einzeln(kp, heute="2030-03-31", b=None, **weiteres):
    b = b or besitz(beginn="2030-01-01")
    return kz.kennzahlen(daten([b], (), kp), d(heute), **weiteres)


def test_beispiel_periodisierung():
    """365,00 €, Leistungszeitraum 01.01.–31.12.2030, Stichtag 31.03.2030 → 90,00 €."""
    kp = [
        posten("2030-01-01", "versicherung", 36500, von="2030-01-01", bis="2030-12-31")
    ]
    k = _einzeln(kp)
    wert = k.kosten.kategorien["versicherung"]
    assert (wert.gezahlt_cent, wert.angerechnet_cent) == (36500, 9000)


def test_periodisierung_schaltjahr():
    """366,00 € für 2032 (366 Tage), Stichtag 29.02.2032 → 60/366 = 60,00 €."""
    b = besitz(beginn="2032-01-01")
    k = _einzeln(
        [posten("2032-01-01", "behoerde", 36600, von="2032-01-01", bis="2032-12-31")],
        heute="2032-02-29",
        b=b,
    )
    assert k.kosten.kategorien["behoerde"].angerechnet_cent == 6000


def test_periodisierung_je_kategorie_exakt_summiert():
    """Zwei Posten je 1,00 € über 3 Tage, Stichtag am ersten Tag: 2 × 1/3 € = 0,67 €."""
    kp = [
        posten("2030-03-01", "versicherung", 100, von="2030-03-01", bis="2030-03-03"),
        posten("2030-03-01", "versicherung", 100, von="2030-03-01", bis="2030-03-03"),
    ]
    k = _einzeln(kp, heute="2030-03-01")
    assert k.kosten.kategorien["versicherung"].angerechnet_cent == 67


@pytest.mark.parametrize(("betrag", "erwartet"), [(1, 1), (-1, -1), (3, 2), (-3, -2)])
def test_periodisierung_kaufmaennisch_gerundet(betrag, erwartet):
    kp = [posten("2030-03-01", "einnahme", betrag, von="2030-03-01", bis="2030-03-02")]
    k = _einzeln(kp, heute="2030-03-01")
    assert k.kosten.kategorien["einnahme"].angerechnet_cent == erwartet


def test_leistungszeitraum_beginnt_nach_stichtag():
    """Vorauszahlung: gezahlt, aber noch nichts angerechnet."""
    kp = [
        posten("2030-03-01", "versicherung", 36500, von="2030-04-01", bis="2031-03-31")
    ]
    wert = _einzeln(kp).kosten.kategorien["versicherung"]
    assert (wert.gezahlt_cent, wert.angerechnet_cent) == (36500, 0)


def test_leistungszeitraum_vor_stichtag_beendet():
    kp = [
        posten("2030-01-05", "versicherung", 4321, von="2030-01-01", bis="2030-01-31")
    ]
    wert = _einzeln(kp).kosten.kategorien["versicherung"]
    assert (wert.gezahlt_cent, wert.angerechnet_cent) == (4321, 4321)


def test_leistungszeitraum_endet_am_stichtag():
    kp = [
        posten("2030-03-01", "versicherung", 3100, von="2030-03-01", bis="2030-03-31")
    ]
    assert _einzeln(kp).kosten.kategorien["versicherung"].angerechnet_cent == 3100


def test_leistungszeitraum_ein_tag_vor_ende():
    kp = [
        posten("2030-03-01", "versicherung", 3100, von="2030-03-01", bis="2030-04-01")
    ]
    # 31 von 32 Tagen: 3100 × 31 / 32 = 3003,125
    assert _einzeln(kp).kosten.kategorien["versicherung"].angerechnet_cent == 3003


def test_leistungszeitraum_vor_besitzbeginn_teilweise():
    """Der Anteil zählt ab `von`, auch wenn `von` vor dem Besitzbeginn liegt."""
    b = besitz(beginn="2030-01-10")
    kp = [posten("2030-01-10", "behoerde", 36500, von="2030-01-01", bis="2030-12-31")]
    k = _einzeln(kp, b=b)
    assert k.kosten.kategorien["behoerde"].angerechnet_cent == 9000


# --------------------------------------------------------------- Belegdatum
def test_beleg_nach_stichtag_zaehlt_nicht():
    kp = [
        posten("2030-04-01", "wartung", 9999),
        posten("2030-04-01", "versicherung", 36500, von="2030-01-01", bis="2030-12-31"),
    ]
    k = _einzeln(kp)
    for kategorie in ("wartung", "versicherung"):
        wert = k.kosten.kategorien[kategorie]
        assert (wert.gezahlt_cent, wert.angerechnet_cent) == (0, 0)


def test_beleg_am_stichtag_zaehlt():
    k = _einzeln([posten("2030-03-31", "wartung", 9999)])
    assert k.kosten.kategorien["wartung"].gezahlt_cent == 9999


def test_beleg_am_besitzbeginn_zaehlt():
    k = _einzeln([posten("2030-01-01", "wartung", 1111)], heute="2030-01-01")
    assert k.kosten.kategorien["wartung"].gezahlt_cent == 1111


def test_vorbesitzer_posten_zaehlen_nicht():
    kp = [
        posten("2029-12-31", "wartung", 50_000, km=9_000),
        posten("2029-06-01", "versicherung", 36500, von="2029-06-01", bis="2030-05-31"),
    ]
    k = _einzeln(kp)
    assert k.kosten.kategorien["wartung"].gezahlt_cent == 0
    assert k.kosten.kategorien["versicherung"].angerechnet_cent == 0
    assert k.kosten.gesamt_cent == 0


def test_tankung_vor_besitzbeginn_zaehlt_nicht():
    b = besitz(beginn="2030-01-01")
    k = kz.kennzahlen(daten([b], [tankung("2029-12-30", 9_900, 40_000, 7000)]), HEUTE)
    assert k.kosten.kategorien["tanken"].gezahlt_cent == 0


def test_tankung_nach_stichtag_zaehlt_nicht():
    b = besitz(beginn="2030-01-01")
    tk = [
        tankung("2030-03-31", 10_500, 40_000, 7000),
        tankung("2030-04-01", 10_900, 40_000, 7100),
    ]
    k = kz.kennzahlen(daten([b], tk), HEUTE)
    assert k.kosten.kategorien["tanken"] == typen.Kategoriewert(7000, 7000)


def test_tankung_zaehlt_nach_lokalem_datum():
    """Maßgeblich ist das lokale Datum, nicht der Zeitpunkt in UTC."""
    b = besitz(beginn="2030-01-01")
    spaet = tankung("2030-04-01", 10_900, 40_000, 7100, uhrzeit=0)
    k = kz.kennzahlen(daten([b], [spaet]), HEUTE)
    assert spaet.zeitpunkt.date() == d("2030-04-01")
    assert k.kosten.kategorien["tanken"].gezahlt_cent == 0


# ----------------------------------------------------------- Vorzeichen, Status
def test_erstattungen_negativ_unveraendert():
    kp = [
        posten("2030-02-01", "wartung", 20_000),
        posten("2030-02-10", "wartung", -3_000),  # Kulanz
        posten("2030-02-15", "einnahme", -12_345),
        posten("2030-02-20", "einnahme_energie", -2_000),
    ]
    k = _einzeln(kp)
    assert k.kosten.kategorien["wartung"].gezahlt_cent == 17_000
    assert k.kosten.unterhalt_cent == 17_000 - 12_345
    assert k.kosten.energie_cent == -2_000
    assert "einnahme_positiv" not in codes(k.hinweise)


@pytest.mark.parametrize("kategorie", ["einnahme", "einnahme_energie"])
def test_positive_einnahme_hinweis_ohne_korrektur(kategorie):
    p = posten("2030-02-15", kategorie, 1500)
    k = _einzeln([p])
    assert ("einnahme_positiv", p.id) in hinweis_paare(k.hinweise)
    assert k.kosten.kategorien[kategorie].gezahlt_cent == 1500


def test_einnahme_null_ohne_hinweis():
    k = _einzeln([posten("2030-02-15", "einnahme", 0)])
    assert "einnahme_positiv" not in codes(k.hinweise)


def test_positive_kosten_anderer_kategorien_ohne_hinweis():
    k = _einzeln([posten("2030-02-15", "wartung", 1500)])
    assert "einnahme_positiv" not in codes(k.hinweise)


def test_offene_posten_zaehlen_nicht_in_kosten():
    kp = [
        posten("2030-01-15", "versicherung", 10_000, status="offen"),
        posten(
            "2030-02-15",
            "versicherung",
            20_000,
            von="2030-02-15",
            bis="2030-03-14",
            status="offen",
        ),
        posten("2030-06-15", "behoerde", 3_000, status="offen"),
        posten("2030-02-01", "versicherung", 5_000),
    ]
    k = _einzeln(kp)
    assert k.kosten.kategorien["versicherung"] == typen.Kategoriewert(5000, 5000)
    assert k.kosten.kategorien["behoerde"] == typen.Kategoriewert(0, 0)
    assert k.kosten.offen_anzahl == 3
    assert k.kosten.offen_summe_cent == 33_000


def test_ohne_offene_posten():
    k = _einzeln([posten("2030-02-01", "versicherung", 5_000)])
    assert (k.kosten.offen_anzahl, k.kosten.offen_summe_cent) == (0, 0)


# ------------------------------------------------------- Cent-genaue Summen
def test_gezahlt_gleich_summe_der_eingaben():
    """Viele Posten mit krummen Beträgen: `gezahlt` ist exakt die Summe je Kategorie."""
    kp = []
    erwartet = dict.fromkeys(KATEGORIEN, 0)
    for i in range(90):
        kategorie = KATEGORIEN[i % len(KATEGORIEN)]
        betrag = (i * 7919) % 30011 + 1
        if kategorie.startswith("einnahme"):
            betrag = -betrag
        datum = (d("2030-01-01") + timedelta(days=i)).isoformat()
        if i % 4 == 0:
            kp.append(posten(datum, kategorie, betrag, von=datum, bis="2030-12-31"))
        else:
            kp.append(posten(datum, kategorie, betrag))
        erwartet[kategorie] += betrag
    k = _einzeln(kp)
    for kategorie in KATEGORIEN:
        assert k.kosten.kategorien[kategorie].gezahlt_cent == erwartet[kategorie]


def test_bloecke_aus_gerundeten_kategorien():
    """Jede Kategorie für sich gerundet: 0,50 € + 0,50 € = 1,00 € statt 0,99 € o. ä."""
    kp = [
        posten("2030-03-01", "behoerde", 1, von="2030-03-01", bis="2030-03-02"),
        posten("2030-03-01", "versicherung", 1, von="2030-03-01", bis="2030-03-02"),
        posten("2030-03-01", "pflege", 1, von="2030-03-01", bis="2030-03-02"),
    ]
    k = _einzeln(kp, heute="2030-03-01")
    for kategorie in ("behoerde", "versicherung", "pflege"):
        assert k.kosten.kategorien[kategorie].angerechnet_cent == 1
    assert k.kosten.unterhalt_cent == 3
    assert k.kosten.gesamt_cent == 3


def test_blocksummen_gleich_summe_der_teile():
    kp = fall_k().kostenposten
    b = kauf(beginn="2030-01-01", kaufpreis_cent=2_000_000)
    k = kz.kennzahlen(
        daten([b], fall_k().tankungen, kp, [restwert("2031-01-01", 1_600_000)]),
        HEUTE,
    )
    kat = {n: w.angerechnet_cent for n, w in k.kosten.kategorien.items()}
    wv = k.kosten.wertverlust.wertverlust_cent
    ohne = sum(kat[n] for n in KATEGORIEN[:8])
    assert k.kosten.unterhalt_ohne_wertverlust_cent == ohne
    assert k.kosten.unterhalt_cent == ohne + wv
    assert k.kosten.energie_cent == kat["tanken"] + kat["einnahme_energie"]
    assert k.kosten.gesamt_cent == k.kosten.unterhalt_cent + k.kosten.energie_cent
    assert k.kosten.gesamt_ohne_wertverlust_cent == ohne + k.kosten.energie_cent
    assert wv != 0


# --------------------------------------------------------------- Fremdwährung
@pytest.mark.parametrize(
    ("betrag", "hinweis"),
    [(8121, False), (8122, False), (8120, False), (8123, True), (8119, True)],
)
def test_fremdwaehrung_abweichung(betrag, hinweis):
    """78,50 CHF × 1,0345 = 81,21 €; Hinweis erst ab mehr als 1 Cent Abweichung."""
    t = tankung(
        "2030-02-01",
        10_500,
        40_000,
        betrag,
        waehrung="CHF",
        original_betrag_cent=7850,
        kurs_eur="1.0345",
    )
    k = kz.kennzahlen(daten([besitz()], [t]), HEUTE)
    assert (("fremdwaehrung_abweichung", t.id) in hinweis_paare(k.hinweise)) is hinweis
    # maßgeblich bleibt der gespeicherte Betrag
    assert k.kosten.kategorien["tanken"].gezahlt_cent == betrag


def test_euro_tankung_ohne_fremdwaehrungshinweis():
    t = tankung("2030-02-01", 10_500, 40_000, 8123)
    k = kz.kennzahlen(daten([besitz()], [t]), HEUTE)
    assert "fremdwaehrung_abweichung" not in codes(k.hinweise)


# ------------------------------------------------------------------ Sätze je km
def test_je_km_ohne_gefahrene_km():
    k = _einzeln([posten("2030-02-01", "versicherung", 5_000)])
    assert k.km.gefahren == 0
    for block in BLOECKE:
        assert k.kosten.je_km[block] is None
    assert k.kosten.je_tag["gesamt"] == Decimal("55.555556")


def test_saetze_ohne_kosten():
    k = _einzeln([])
    for block in BLOECKE:
        assert k.kosten.je_tag[block] == Decimal("0")
        assert k.kosten.je_monat[block] == Decimal("0")
        assert k.kosten.je_jahr[block] == Decimal("0")


# ------------------------------------------------------------ Kategorie Tuning
def test_p1_tuning_zaehlt_zum_unterhalt_wie_wartung():
    tuning = _einzeln([posten("2030-02-15", "tuning", 25050)]).kosten
    wartung = _einzeln([posten("2030-02-15", "wartung", 25050)]).kosten
    assert tuning.kategorien["tuning"] == wartung.kategorien["wartung"]
    assert tuning.kategorien["wartung"].gezahlt_cent == 0
    for feld in dataclasses.fields(wartung):
        if feld.name not in ("kategorien", "unterarten"):
            assert getattr(tuning, feld.name) == getattr(wartung, feld.name), feld.name


# ------------------------------------------------------------ Unterarten
def _werte(kosten, kategorie):
    return {
        name: (w.gezahlt_cent, w.angerechnet_cent)
        for name, w in kosten.unterarten.get(kategorie, {}).items()
    }


def _drittel(art, betrag=100):
    return posten(
        "2030-03-01",
        "versicherung",
        betrag,
        von="2030-03-01",
        bis="2030-03-03",
        unterart=art,
    )


def _summen_gleich(kosten):
    assert set(kosten.unterarten) <= set(kosten.kategorien)
    for kategorie, wert in kosten.kategorien.items():
        if kategorie in ("tanken", "laden"):
            continue
        arten = _werte(kosten, kategorie).values()
        summe = (sum(a[0] for a in arten), sum(a[1] for a in arten))
        assert summe == (wert.gezahlt_cent, wert.angerechnet_cent), kategorie
        assert (0, 0) not in arten, kategorie


@pytest.mark.parametrize(
    ("posten_je_art", "heute", "erwartet"),
    [
        # je 33,33 bei Summe 100: Rest an den ersten nach Namen
        (
            {"Motor": 100, "Bremsen": 100, "Fahrwerk": 100},
            "2030-03-01",
            {"Bremsen": 34, "Fahrwerk": 33, "Motor": 33},
        ),
        # je 66,67 bei Summe 200: ein Cent zu viel
        (
            {"Motor": 100, "Bremsen": 100, "Fahrwerk": 100},
            "2030-03-02",
            {"Bremsen": 66, "Fahrwerk": 67, "Motor": 67},
        ),
        # Rest an den größten Betrag, auch wenn er nach Namen zuletzt kommt
        (
            {"Aussen": 100, "Boden": 100, "Zusatz": 400},
            "2030-03-01",
            {"Aussen": 33, "Boden": 33, "Zusatz": 134},
        ),
    ],
    ids=["rest_plus", "rest_minus", "groesster"],
)
def test_p3_rundungsrest_haelt_summe_der_kategorie(posten_je_art, heute, erwartet):
    kp = [_drittel(art, betrag) for art, betrag in posten_je_art.items()]
    kosten = _einzeln(kp, heute=heute).kosten
    assert {n: w[1] for n, w in _werte(kosten, "versicherung").items()} == erwartet
    _summen_gleich(kosten)


def test_p3_ohne_unterart_erstattung_offen_und_vor_uebernahme():
    kp = [
        posten("2030-02-01", "wartung", 5000, unterart="Reifen"),
        posten("2030-02-02", "wartung", -1500, unterart="Reifen"),
        posten("2030-02-03", "wartung", 700),
        posten("2030-02-04", "wartung", 900, unterart="Offen", status="offen"),
        posten("2029-12-01", "wartung", 800, unterart="Vorher"),
        posten("2030-02-05", "tuning", 2000, unterart="Licht"),
        posten("2030-02-06", "tuning", -2000, unterart="Licht"),
        posten("2030-02-07", "einnahme", -400, unterart="Bonus"),
    ]
    kosten = _einzeln(kp).kosten
    assert _werte(kosten, "wartung") == {"Reifen": (3500, 3500), "": (700, 700)}
    assert _werte(kosten, "einnahme") == {"Bonus": (-400, -400)}
    assert _werte(kosten, "tuning") == {}
    assert "tanken" not in kosten.unterarten and "laden" not in kosten.unterarten
    _summen_gleich(kosten)


def test_p3_leistungszeitraum_ueber_den_stichtag_und_besitzende():
    kosten = _einzeln([_drittel("Haftpflicht", 300)], heute="2030-03-01").kosten
    assert _werte(kosten, "versicherung") == {"Haftpflicht": (300, 100)}
    kp = [
        posten(
            "2030-01-01",
            "versicherung",
            36500,
            von="2030-01-01",
            bis="2030-12-31",
            unterart="Vollkasko",
        )
    ]
    kosten = _einzeln(kp, b=besitz(beginn="2030-01-01", ende="2030-01-31")).kosten
    wert = kosten.kategorien["versicherung"]
    assert _werte(kosten, "versicherung") == {
        "Vollkasko": (wert.gezahlt_cent, wert.angerechnet_cent)
    }


def _zufallsposten():
    zufall = random.Random(1207)
    ergebnis = []
    for _ in range(60):
        monat, tag = zufall.randint(1, 6), zufall.randint(1, 28)
        start = f"2030-{monat:02d}-{tag:02d}"
        spanne = {}
        if zufall.random() < 0.5:
            spanne = {"von": start, "bis": f"2030-{monat + 5:02d}-{tag:02d}"}
        ergebnis.append(
            posten(
                start,
                zufall.choice(["wartung", "tuning", "pflege", "einnahme"]),
                zufall.randint(-3000, 9000) or 1,
                unterart=zufall.choice([None, "A", "B", "C", "D"]),
                **spanne,
            )
        )
    return ergebnis


def test_p3_summe_gleicht_der_kategorie_auch_in_teilzeitraeumen():
    fz = daten([besitz(beginn="2030-01-01")], [], _zufallsposten())
    heute = d("2030-09-30")
    for stichtag in ("2030-01-31", "2030-03-17", "2030-06-30", "2030-09-30"):
        _summen_gleich(kz.kennzahlen(fz, heute, d(stichtag)).kosten)
    ganz, erster, zweiter = (
        kz.zeitraum(fz, heute, d(von), d(bis)).kosten
        for von, bis in (
            ("2030-01-01", "2030-09-30"),
            ("2030-01-01", "2030-04-15"),
            ("2030-04-16", "2030-09-30"),
        )
    )
    for kosten in (ganz, erster, zweiter):
        _summen_gleich(kosten)
    for kategorie in ("wartung", "tuning", "pflege", "einnahme"):
        teile = {}
        for kosten in (erster, zweiter):
            for name, (gezahlt, _) in _werte(kosten, kategorie).items():
                teile[name] = teile.get(name, 0) + gezahlt
        soll = {n: w[0] for n, w in _werte(ganz, kategorie).items() if w[0]}
        assert {n: w for n, w in teile.items() if w} == soll, kategorie
        summe = sum(
            kosten.kategorien[kategorie].angerechnet_cent
            for kosten in (erster, zweiter)
        )
        assert summe == ganz.kategorien[kategorie].angerechnet_cent, kategorie
