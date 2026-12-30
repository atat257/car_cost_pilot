"""AP2 Ansichten (G2): Tankungsliste, Verlauf, Kalenderjahre, Zeitraum, Vergleich,
Haushaltssicht.

Alle Ansichten nutzen dieselbe Berechnung wie `kennzahlen`; die Invarianten werden je
Ansicht gegen Einzelaufrufe geprüft.
"""

from __future__ import annotations

import random
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal, localcontext
from fractions import Fraction
from functools import partial

import pytest

from custom_components.car_cost_pilot.kern.rechnen import kennzahlen as kz

from .bausteine import (
    ALLE_KATEGORIEN,
    besitz,
    d,
    daten,
    fahrzeug,
    kauf,
    posten,
    restwert,
    tankung,
)
from .test_verbrauch import HEUTE as HEUTE_V
from .test_verbrauch import tankungen_v


# --------------------------------------------------------------- Tankungsliste
def test_tankungsliste_referenzfall_v():
    b = besitz(beginn="2030-01-01", km_beginn=10_000)
    liste = kz.tankungsliste(daten([b], list(reversed(tankungen_v()))), HEUTE_V)
    assert [z.nummer for z in liste] == [1, 2, 3, 4, 5, 6, 7, 8]
    assert [z.tankung_id for z in liste] == [f"T{i}" for i in range(8)]
    assert [z.gefahren for z in liste] == [100, 100, 300, 300, 500, 500, 400, 100]
    assert [z.cent_je_liter for z in liste] == [
        Decimal("166.666667"),
        Decimal("175.000000"),
        Decimal("175.000000"),
        Decimal("177.777778"),
        Decimal("180.000000"),
        Decimal("178.125000"),
        Decimal("176.923077"),
        Decimal("180.000000"),
    ]
    assert [z.l_100km for z in liste] == [
        None,
        None,
        None,
        Decimal("7.083333"),
        Decimal("6.000000"),
        Decimal("6.400000"),
        Decimal("6.500000"),
        None,
    ]
    assert [z.abweichung for z in liste] == [
        None,
        None,
        None,
        Decimal("0.416667"),  # 7,5 − 7,083333…
        Decimal("0.000000"),
        None,  # ohne Anzeigewert
        Decimal("0.300000"),
        None,
    ]


def test_tankungsliste_nur_massgeblicher_besitz():
    b1 = besitz(beginn="2030-01-01", ende="2030-06-30", km_beginn=10_000)
    b2 = besitz(beginn="2031-01-01", km_beginn=20_000)
    tk = [
        tankung("2030-03-01", 11_000, 40_000, 7000, id="alt"),
        tankung("2031-02-01", 20_700, 40_000, 7000, id="neu-1"),
        tankung("2031-03-01", 21_300, 30_000, 5100, id="neu-2"),
    ]
    liste = kz.tankungsliste(daten([b1, b2], tk), d("2031-03-31"))
    assert [(z.nummer, z.tankung_id, z.gefahren) for z in liste] == [
        (1, "neu-1", 700),
        (2, "neu-2", 600),
    ]
    assert liste[1].l_100km == Decimal("5.000000")


def test_tankungsliste_leer():
    assert kz.tankungsliste(daten([besitz()]), HEUTE_V) == []


# ---------------------------------------------------------------------- Verlauf
def fall_verlauf(mindest_km=1000):
    b = kauf(beginn="2030-01-15", kaufpreis_cent=2_500_000, km_beginn=10_000)
    tk = [
        tankung("2030-01-31", 10_500, 35_000, 6000),
        tankung("2030-02-28", 11_200, 45_000, 7700),
        tankung("2030-03-15", 12_000, 50_000, 8600),
    ]
    kp = [
        posten(
            "2030-01-15", "versicherung", 48_000, von="2030-01-15", bis="2031-01-14"
        ),
        posten("2030-02-20", "wartung", 12_345, km=11_000),
        posten("2030-03-31", "einnahme", -2_500),
    ]
    rw = [restwert("2030-07-15", 2_300_000)]
    fz = fahrzeug(mindest_km_verlauf=mindest_km)
    return daten([b], tk, kp, rw, fz=fz)


def test_verlauf_punkte_und_mindest_km():
    punkte = kz.verlauf(fall_verlauf(), d("2030-04-10"))
    # 31.01. hat erst 500 km und fällt weg
    assert [p.datum for p in punkte] == [
        d("2030-02-28"),
        d("2030-03-31"),
        d("2030-04-10"),
    ]
    assert [p.gefahren for p in punkte] == [1200, 2000, 2000]


def test_verlauf_mindest_km_aus_fahrzeug():
    punkte = kz.verlauf(fall_verlauf(mindest_km=2000), d("2030-04-10"))
    assert [p.datum for p in punkte] == [d("2030-03-31"), d("2030-04-10")]
    punkte = kz.verlauf(fall_verlauf(mindest_km=0), d("2030-04-10"))
    assert [p.datum for p in punkte] == [
        d("2030-01-31"),
        d("2030-02-28"),
        d("2030-03-31"),
        d("2030-04-10"),
    ]
    assert kz.verlauf(fall_verlauf(mindest_km=2001), d("2030-04-10")) == []


def test_verlauf_stichtag_am_monatsende_nur_einmal():
    punkte = kz.verlauf(fall_verlauf(mindest_km=0), d("2030-03-31"))
    assert [p.datum for p in punkte] == [
        d("2030-01-31"),
        d("2030-02-28"),
        d("2030-03-31"),
    ]


def test_verlauf_monatsende_am_beginn():
    b = besitz(beginn="2030-01-31", km_beginn=0)
    tk = [
        tankung("2030-01-31", 0, 10_000, 1800),
        tankung("2030-02-10", 300, 20_000, 3600),
    ]
    punkte = kz.verlauf(
        daten([b], tk, fz=fahrzeug(mindest_km_verlauf=0)), d("2030-02-15")
    )
    assert [p.datum for p in punkte] == [d("2030-01-31"), d("2030-02-15")]


@pytest.mark.parametrize(
    "heute", ["2030-04-10", "2030-03-31", "2030-07-01", "2031-02-01"]
)
def test_verlauf_gleich_kennzahlen_am_selben_stichtag(heute):
    daten_ = fall_verlauf(mindest_km=0)
    for p in kz.verlauf(daten_, d(heute)):
        einzeln = kz.kennzahlen(daten_, d(heute), p.datum)
        assert p.gefahren == einzeln.km.gefahren
        assert p.gesamt_cent == einzeln.kosten.gesamt_cent
        assert (
            p.gesamt_ohne_wertverlust_cent
            == einzeln.kosten.gesamt_ohne_wertverlust_cent
        )
        assert p.je_km == einzeln.kosten.je_km["gesamt"]
        assert (
            p.je_km_ohne_wertverlust == einzeln.kosten.je_km["gesamt_ohne_wertverlust"]
        )


def test_verlauf_mit_und_ohne_wertverlust_verschieden():
    punkte = kz.verlauf(fall_verlauf(), d("2030-04-10"))
    letzter = punkte[-1]
    assert letzter.gesamt_cent > letzter.gesamt_ohne_wertverlust_cent
    assert letzter.je_km > letzter.je_km_ohne_wertverlust


def test_verlauf_beendeter_besitz_bis_ende():
    b = kauf(
        beginn="2030-01-15",
        kaufpreis_cent=2_500_000,
        ende="2030-03-20",
        verkaufspreis_cent=2_350_000,
    )
    tk = [
        tankung("2030-01-31", 10_500, 35_000, 6000),
        tankung("2030-03-15", 12_000, 50_000, 8600),
    ]
    daten_ = daten([b], tk, fz=fahrzeug(mindest_km_verlauf=0))
    punkte = kz.verlauf(daten_, d("2030-06-01"))
    assert [p.datum for p in punkte] == [
        d("2030-01-31"),
        d("2030-02-28"),
        d("2030-03-20"),
    ]
    assert punkte[-1].gesamt_cent == 6000 + 8600 + 150_000


# --------------------------------------------------------------- Kalenderjahre
def fall_jahre():
    b = kauf(beginn="2030-07-01", kaufpreis_cent=2_000_000, km_beginn=10_000)
    tk = [
        tankung("2030-11-01", 12_000, 40_000, 7000),
        tankung("2031-03-01", 14_000, 50_000, 8000),
        tankung("2031-09-01", 18_000, 60_000, 9500),
    ]
    kp = [
        posten(
            "2030-07-01", "versicherung", 36_500, von="2030-07-01", bis="2031-06-30"
        ),
        posten("2031-01-15", "behoerde", 20_000, von="2031-01-15", bis="2032-01-14"),
        posten("2031-05-05", "wartung", 15_000, km=15_000),
        posten("2032-02-01", "einnahme", -3_000),
        posten("2031-06-01", "einnahme_energie", -1_000),
    ]
    rw = [restwert("2031-07-01", 1_600_000)]
    return daten([b], tk, kp, rw)


HEUTE_J = d("2032-03-01")


def test_kalenderjahre_zeitraeume():
    jahre = kz.kalenderjahre(fall_jahre(), HEUTE_J)
    assert [(j.jahr, j.von, j.bis, j.tage) for j in jahre] == [
        (2030, d("2030-07-01"), d("2030-12-31"), 184),
        (2031, d("2031-01-01"), d("2031-12-31"), 365),
        (2032, d("2032-01-01"), d("2032-03-01"), 61),
    ]


def test_kalenderjahre_km_interpoliert():
    """km_am(31.12.2030) = 12.000 + 2.000 × 60 / 120 = 13.000; danach keine Fortschreibung
    über die letzte Messung (18.000 km am 01.09.2031)."""
    jahre = kz.kalenderjahre(fall_jahre(), HEUTE_J)
    assert [j.km for j in jahre] == [3000, 5000, 0]


def test_kalenderjahre_kosten():
    jahre = {j.jahr: j for j in kz.kalenderjahre(fall_jahre(), HEUTE_J)}
    vers = [jahre[y].kategorien["versicherung"] for y in (2030, 2031, 2032)]
    assert [(w.gezahlt_cent, w.angerechnet_cent) for w in vers] == [
        (36_500, 18_400),  # 184 / 365
        (0, 18_100),
        (0, 0),
    ]
    beh = [jahre[y].kategorien["behoerde"] for y in (2030, 2031, 2032)]
    assert [(w.gezahlt_cent, w.angerechnet_cent) for w in beh] == [
        (0, 0),
        (20_000, 19_233),  # 351 / 365
        (0, 767),
    ]
    assert jahre[2032].kategorien["einnahme"].gezahlt_cent == -3_000
    # Restwert 2030: linear 1.799.452; 2031: 1.430.646; 2032: 1.378.276 (geometrisch)
    assert [jahre[y].wertverlust_cent for y in (2030, 2031, 2032)] == [
        200_548,
        368_806,
        52_370,
    ]


def test_kalenderjahre_liter_und_verbrauch():
    jahre = kz.kalenderjahre(fall_jahre(), HEUTE_J)
    assert [j.liter_ml for j in jahre] == [40_000, 110_000, 0]
    # Segmente enden beide 2031: 110.000 ml / (10 × 6.000 km)
    assert [j.real_l_100km for j in jahre] == [None, Decimal("1.833333"), None]


def test_kalenderjahre_saetze():
    """Je Monat = Gesamt / Tage × 30,4375; je km = Gesamt / km (ohne km: keiner)."""
    jahre = kz.kalenderjahre(fall_jahre(), HEUTE_J)
    for j in jahre:
        assert j.je_monat == _satz(
            Fraction(j.gesamt_cent) / j.tage * Fraction("30.4375")
        )
        if j.km:
            assert j.je_km == _satz(Fraction(j.gesamt_cent, j.km))
        else:
            assert j.je_km is None
    assert jahre[0].je_km is not None
    assert jahre[2].je_km is None


def _satz(wert: Fraction) -> Decimal:
    with localcontext() as kontext:
        kontext.prec = 60
        exakt = Decimal(wert.numerator) / Decimal(wert.denominator)
        return exakt.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)


def _summen_gleich_kennzahlen(daten_, heute, je=None):
    jahre = (je or kz.kalenderjahre)(daten_, heute)
    k = kz.kennzahlen(daten_, heute)
    for kategorie in ALLE_KATEGORIEN:
        for feld in ("gezahlt_cent", "angerechnet_cent"):
            summe = sum(getattr(j.kategorien[kategorie], feld) for j in jahre)
            assert summe == getattr(k.kosten.kategorien[kategorie], feld), (
                kategorie,
                feld,
            )
    for feld in (
        "unterhalt_cent",
        "unterhalt_ohne_wertverlust_cent",
        "energie_cent",
        "gesamt_cent",
        "gesamt_ohne_wertverlust_cent",
    ):
        assert sum(getattr(j, feld) for j in jahre) == getattr(k.kosten, feld), feld
    wv = k.kosten.wertverlust.wertverlust_cent or 0
    assert sum(j.wertverlust_cent or 0 for j in jahre) == wv
    assert sum(j.km for j in jahre) == k.km.gefahren
    for j in jahre:
        teile = sum(j.kategorien[n].angerechnet_cent for n in ALLE_KATEGORIEN)
        assert j.gesamt_cent == teile + (j.wertverlust_cent or 0)
        assert j.gesamt_ohne_wertverlust_cent == teile
    return jahre


def test_kalenderjahre_summe_gleich_kennzahlen():
    _summen_gleich_kennzahlen(fall_jahre(), HEUTE_J)


def fall_verkauft():
    """Wie `fall_jahre`, verkauft am 31.10.2031, Erstattung nach dem Besitzende."""
    b = kauf(
        beginn="2030-07-01",
        kaufpreis_cent=2_000_000,
        km_beginn=10_000,
        ende="2031-10-31",
        verkaufspreis_cent=1_450_000,
    )
    d_ = fall_jahre()
    kp = (*d_.kostenposten, posten("2032-01-20", "versicherung", -6_000))
    return daten([b], d_.tankungen, kp, d_.restwerte)


def test_kalenderjahre_summe_bei_verkauf_mit_erstattung_danach():
    jahre = _summen_gleich_kennzahlen(fall_verkauft(), HEUTE_J)
    assert [j.jahr for j in jahre] == [2030, 2031]
    assert jahre[-1].bis == d("2031-10-31")


def test_kalenderjahre_summe_leasing_ohne_wertverlust():
    d_ = fall_jahre()
    b = besitz(beginn="2030-07-01", km_beginn=10_000)
    _summen_gleich_kennzahlen(daten([b], d_.tankungen, d_.kostenposten), HEUTE_J)


def test_kalenderjahre_ein_jahr():
    b = besitz(beginn="2030-03-01", km_beginn=10_000)
    tk = [tankung("2030-05-01", 10_800, 40_000, 7000)]
    jahre = kz.kalenderjahre(daten([b], tk), d("2030-06-30"))
    assert [(j.jahr, j.von, j.bis, j.tage, j.km) for j in jahre] == [
        (2030, d("2030-03-01"), d("2030-06-30"), 122, 800)
    ]


@pytest.mark.parametrize("fall", [fall_jahre, fall_verkauft])
@pytest.mark.parametrize("je", [kz.kalenderjahre, kz.besitzjahre])
def test_na_saetze_ohne_wertverlust(je, fall):
    """Wie `je_km` und `je_monat`, aus dem Gesamtwert ohne Wertverlust und erst am
    Ende gerundet; ohne gefahrene Kilometer kein Wert je km."""
    jahre = je(fall(), HEUTE_J)
    for j in jahre:
        ohne = Fraction(j.gesamt_ohne_wertverlust_cent)
        assert j.je_monat_ohne_wertverlust == _satz(ohne / j.tage * Fraction("30.4375"))
        if j.km:
            assert j.je_km_ohne_wertverlust == _satz(ohne / j.km)
        else:
            assert j.je_km_ohne_wertverlust is None
    assert jahre[0].je_km_ohne_wertverlust < jahre[0].je_km
    assert jahre[0].je_monat_ohne_wertverlust < jahre[0].je_monat


@pytest.mark.parametrize("je", [kz.kalenderjahre, kz.besitzjahre])
def test_na_ohne_kauf_gleich_dem_wert_mit_wertverlust(je):
    for j in je(_fall_leasing(), HEUTE_J):
        assert (j.je_km_ohne_wertverlust, j.je_monat_ohne_wertverlust) == (
            j.je_km,
            j.je_monat,
        )


# -------------------------------------------------------------------- Zeitraum
TAG = timedelta(days=1)


def _zr(daten_, von=None, bis=None, heute=HEUTE_J):
    return kz.zeitraum(daten_, heute, von and d(von), bis and d(bis))


def _werte(z) -> tuple:
    k = z.kosten
    return (
        k.gesamt_cent,
        k.gesamt_ohne_wertverlust_cent,
        k.energie_cent,
        z.km.gefahren,
    )


def _stand(daten_, tag) -> tuple:
    """Kumulierter Stand am Tag; vor dem Besitz null."""
    if tag < daten_.besitze[0].beginn:
        return (0, 0, 0, 0)
    return _werte(kz.kennzahlen(daten_, HEUTE_J, tag))


@pytest.mark.parametrize(
    ("fall", "schnitte"),
    [
        (fall_jahre, ["2030-07-02"]),
        (fall_jahre, ["2030-11-01", "2031-01-15", "2031-05-05", "2031-07-01"]),
        (fall_jahre, ["2031-03-31", "2031-09-02", "2032-02-01", "2032-03-01"]),
        (fall_verkauft, ["2030-09-10", "2031-10-31"]),
    ],
)
def test_p2_zerlegung_ergibt_den_gesamtwert(fall, schnitte):
    daten_ = fall()
    beginne = [daten_.besitze[0].beginn, *map(d, schnitte)]
    enden = [*(tag - TAG for tag in beginne[1:]), None]
    teile = [
        _werte(kz.zeitraum(daten_, HEUTE_J, von, bis))
        for von, bis in zip(beginne, enden, strict=True)
    ]
    gesamt = _werte(kz.kennzahlen(daten_, HEUTE_J))
    assert tuple(map(sum, zip(*teile, strict=True))) == gesamt


@pytest.mark.parametrize("fall", [fall_jahre, fall_verkauft])
def test_p2_je_kalenderjahr_gleich_kalenderjahre(fall):
    daten_ = fall()
    for j in kz.kalenderjahre(daten_, HEUTE_J):
        z = _zr(daten_, f"{j.jahr}-01-01", f"{j.jahr}-12-31")
        assert (z.von, z.bis, z.zeit.besitztage) == (j.von, j.bis, j.tage)
        assert _werte(z) == (
            j.gesamt_cent,
            j.gesamt_ohne_wertverlust_cent,
            j.energie_cent,
            j.km,
        )
        assert z.kosten.kategorien == j.kategorien
        assert z.verbrauch.real_l_100km == j.real_l_100km
        assert z.kosten.je_km["gesamt"] == j.je_km
        assert z.kosten.je_monat["gesamt"] == j.je_monat


@pytest.mark.parametrize("fall", [fall_jahre, fall_verkauft])
def test_p2_ohne_grenzen_gleich_kennzahlen(fall):
    daten_ = fall()
    z = _zr(daten_)
    k = kz.kennzahlen(daten_, HEUTE_J)
    assert z.fahrzeug_id == k.fahrzeug_id
    assert (z.von, z.bis) == (daten_.besitze[0].beginn, k.stichtag)
    assert z.aktiv is (daten_.besitze[0].ende is None)
    assert _werte(z) == _werte(k)
    assert z.km.fahrleistung_jahr == k.km.fahrleistung_jahr
    for feld in ("unterhalt_cent", "je_km", "je_tag", "je_monat", "je_jahr"):
        assert getattr(z.kosten, feld) == getattr(k.kosten, feld), feld


@pytest.mark.parametrize(
    ("von", "bis", "km"),
    [
        ("2030-07-01", "2030-07-01", 0),  # ein Tag, Übernahmetag
        # 13.000 (31.12., zwischen 12.000 und 14.000) − 10.000
        ("2030-07-02", "2030-12-31", 3000),
        # periodisierter Posten über beide Grenzen:
        # 14.000 + 1.000 × 30/65 → 14.462; 12.000 + 2.000 × 119/120 → 13.983
        ("2031-03-01", "2031-03-31", 479),
        # Restwert-Messpunkt im Zeitraum:
        # 15.000 + 3.000 × 87/119 → 17.193; 15.000 + 3.000 × 26/119 → 15.655
        ("2031-06-01", "2031-07-31", 1538),
        ("2031-10-01", "2031-12-31", 0),  # nach der letzten Messung
    ],
)
def test_p2_stand_am_letzten_tag_minus_vortag(von, bis, km):
    """Der km-Stand eines Tages ist zwischen zwei Messungen interpoliert (R2)."""
    daten_ = fall_jahre()
    ende, vortag = _stand(daten_, d(bis)), _stand(daten_, d(von) - TAG)
    kosten = (a - b for a, b in zip(ende[:3], vortag[:3], strict=True))
    assert _werte(_zr(daten_, von, bis)) == (*kosten, km)


def test_p2_beginn_am_uebernahmetag_und_am_tag_danach():
    daten_ = fall_jahre()
    am = _zr(daten_, "2030-07-01", "2030-12-31").kosten.kategorien["versicherung"]
    danach = _zr(daten_, "2030-07-02", "2030-12-31").kosten.kategorien["versicherung"]
    assert (am.gezahlt_cent, am.angerechnet_cent) == (36_500, 18_400)
    assert (danach.gezahlt_cent, danach.angerechnet_cent) == (0, 18_300)


def test_p2_periodisierter_posten_ueber_beide_grenzen():
    z = _zr(fall_jahre(), "2031-03-01", "2031-03-31")
    behoerde = z.kosten.kategorien["behoerde"]
    # Stand 31.03.: 76/365 von 200 EUR = 4.164 ct; Stand 28.02.: 45/365 = 2.466 ct
    assert (behoerde.gezahlt_cent, behoerde.angerechnet_cent) == (0, 1_698)


@pytest.mark.parametrize(("bis", "tage"), [("2031-03-01", 1), ("2031-03-27", 27)])
def test_p2_unter_28_tagen_keine_hochgerechneten_saetze(bis, tage):
    z = _zr(fall_jahre(), "2031-03-01", bis)
    assert z.zeit.besitztage == tage
    for saetze in (z.kosten.je_tag, z.kosten.je_monat, z.kosten.je_jahr):
        assert saetze
        assert set(saetze.values()) == {None}
    assert z.km.fahrleistung_jahr is None
    assert z.kosten.je_km["gesamt"] is not None


def test_p2_ab_28_tagen_hochgerechnete_saetze():
    z = _zr(fall_jahre(), "2031-03-01", "2031-03-28")
    assert z.zeit.besitztage == 28
    for saetze in (z.kosten.je_tag, z.kosten.je_monat, z.kosten.je_jahr):
        assert None not in saetze.values()
    assert z.km.fahrleistung_jahr is not None


def test_p2_ende_in_der_zukunft_ist_heute():
    daten_ = fall_jahre()
    z = _zr(daten_, "2031-01-01", "2099-01-01")
    assert z.bis == HEUTE_J
    assert z == _zr(daten_, "2031-01-01")


def test_p2_nach_der_letzten_messung():
    z = _zr(fall_jahre(), "2031-10-01", "2031-12-31")
    assert z.km.gefahren == 0
    assert z.km.fahrleistung_jahr is None


@pytest.mark.parametrize("tag", ["2031-01-15", "2031-11-15"])
def test_p3_zu_niedriger_stand_in_zeitraum_und_kalenderjahren(tag):
    """Ohne Grenzen gleich `kennzahlen`; km und Fahrleistung wie ohne den Stand."""
    ohne = fall_jahre()
    beleg = posten(tag, "wartung", 500, km=1_500)
    mit = daten(
        ohne.besitze, ohne.tankungen, (*ohne.kostenposten, beleg), ohne.restwerte
    )
    z = _zr(mit)
    k = kz.kennzahlen(mit, HEUTE_J)
    assert _werte(z) == _werte(k)
    assert z.km.fahrleistung_jahr == k.km.fahrleistung_jahr
    assert k.km == kz.kennzahlen(ohne, HEUTE_J).km
    assert [j.km for j in kz.kalenderjahre(mit, HEUTE_J)] == [3000, 5000, 0]

    danach = _zr(mit, "2031-10-01", "2031-12-31")  # letzte Messung: 01.09.2031
    assert danach.km.gefahren == 0
    assert danach.km.fahrleistung_jahr is None


def test_p2_beleg_nach_dem_besitzende_zaehlt_am_letzten_tag():
    daten_ = fall_verkauft()

    def versicherung(von, bis):
        z = _zr(daten_, von, bis)
        return z.kosten.kategorien["versicherung"].gezahlt_cent

    assert versicherung("2031-10-31", "2031-10-31") == -6_000
    assert versicherung("2031-01-01", "2031-10-30") == 0
    assert _zr(daten_, "2031-10-31").bis == d("2031-10-31")
    assert _zr(daten_, "2031-11-01") is None


@pytest.mark.parametrize(
    ("von", "bis"),
    [
        ("2029-01-01", "2030-06-30"),  # vor dem Besitz
        ("2031-05-01", "2031-04-30"),  # von nach bis
        ("2032-03-02", None),  # Zukunft
    ],
)
def test_p2_zeitraum_ohne_tag_hat_keine_werte(von, bis):
    assert _zr(fall_jahre(), von, bis) is None


def test_p2_ohne_besitz_und_geplant_keine_werte():
    assert kz.zeitraum(daten([]), HEUTE_J, None, None) is None
    assert _zr(daten([besitz(beginn="2033-01-01")])) is None


@pytest.mark.parametrize(
    ("von", "bis", "soll"),
    [
        ("2030-07-01", "2031-02-28", None),
        ("2031-03-01", "2031-08-31", Decimal("2.500000")),  # 50 L auf 2.000 km
        ("2031-03-02", "2031-12-31", Decimal("1.500000")),  # 60 L auf 4.000 km
    ],
)
def test_p2_segmente_die_im_zeitraum_enden(von, bis, soll):
    assert _zr(fall_jahre(), von, bis).verbrauch.real_l_100km == soll


def test_p2_strom_ohne_kapazitaet_ist_naeherung():
    fz = fahrzeug(antrieb="elektro", kraftstoffart="strom")
    z = _zr(daten([besitz()], fz=fz))
    assert z.strom.naeherung is True
    assert z.strom.real_kwh_100km is None
    assert z.mix is None
    assert _zr(fall_jahre()).strom is None


# --------------------------------------------------------------------- Vergleich
def test_vergleich_reihenfolge_und_werte():
    a = fall_jahre()
    b = fall_verlauf()
    liste = kz.vergleich([b, a], HEUTE_J)
    assert liste == [kz.kennzahlen(b, HEUTE_J), kz.kennzahlen(a, HEUTE_J)]
    assert kz.vergleich([], HEUTE_J) == []


# --------------------------------------------------------------- Haushaltssicht
def _fz(id_, beginn, ende=None, verkauf=None, km=10_000):
    """Fahrzeug mit Besitz ab dem 2. eines Monats, zwei Tankungen im selben Monat und
    einer Jahresversicherung."""
    if verkauf is None:
        b = besitz(beginn=beginn, ende=ende, km_beginn=km)
    else:
        b = kauf(
            beginn=beginn,
            kaufpreis_cent=2_000_000,
            ende=ende,
            verkaufspreis_cent=verkauf,
            km_beginn=km,
        )
    monat = beginn[:8]  # "JJJJ-MM-"
    bis = f"{int(beginn[:4]) + 1}{beginn[4:8]}01"
    tk = [
        tankung(monat + "20", km + 700, 45_000, 7900),
        tankung(monat + "27", km + 1100, 28_000, 4950),
    ]
    kp = [
        posten(beginn, "versicherung", 40_000, von=beginn, bis=bis),
        posten(beginn, "wartung", 9_900, km=km + 100),
    ]
    return daten([b], tk, kp, fz=fahrzeug(id=id_))


HEUTE_H = d("2031-01-01")


def haushalt_daten():
    return [
        _fz("fz-c", "2029-01-02", ende="2030-06-30", verkauf=1_600_000),  # vergangen
        _fz("fz-b", "2030-01-02"),  # aktiv
        _fz("fz-d", "2032-01-02"),  # noch kein Besitz
        _fz("fz-x", "2030-03-02"),  # aktiv
        _fz("fz-a", "2030-01-02"),  # aktiv, gleicher Beginn wie fz-b
    ]


def _haushalt(liste, von=None, bis=None, heute=HEUTE_H):
    return kz.haushalt(liste, heute, von and d(von), bis and d(bis))


@pytest.mark.parametrize(
    ("von", "bis"),
    [(None, None), ("2030-01-01", "2030-12-31"), ("2030-07-01", None)],
)
def test_p3_haushalt_summe_gleich_zeitraum_je_fahrzeug(von, bis):
    liste = haushalt_daten()
    h = _haushalt(liste, von, bis)
    einzeln = [z for x in liste if (z := _zr(x, von, bis, HEUTE_H)) is not None]
    for summe, teile in (
        (h.aktive, [z for z in einzeln if z.aktiv]),
        (h.alle, einzeln),
    ):
        assert summe.fahrzeuge == len(teile)
        assert (
            summe.gesamt_cent,
            summe.gesamt_ohne_wertverlust_cent,
            summe.energie_cent,
            summe.gefahren,
        ) == tuple(map(sum, zip(*map(_werte, teile), strict=True)))
        assert summe.von == min(z.von for z in teile)
        assert summe.bis == (d(bis) if bis else HEUTE_H)


def test_p3_haushalt_aktive_ohne_beendeten_besitz():
    h = _haushalt(haushalt_daten())
    assert (h.aktive.fahrzeuge, h.alle.fahrzeuge) == (3, 4)
    assert (h.aktive.von, h.alle.von) == (d("2030-01-02"), d("2029-01-02"))
    # vergangenes Fahrzeug mit Wertverlust 4.000 EUR
    assert h.alle.gesamt_cent - h.alle.gesamt_ohne_wertverlust_cent == 400_000


def _zwei_mit_kosten():
    return [
        daten(
            [besitz(beginn=beginn)],
            (),
            [posten(beginn, "wartung", betrag)],
            fz=fahrzeug(id=beginn),
        )
        for beginn, betrag in (("2030-01-01", 30_000), ("2030-03-01", 6_000))
    ]


@pytest.mark.parametrize("von", [None, "2029-01-01", "2030-01-01"])
def test_p3_haushalt_je_monat_vom_ersten_besitztag(von):
    """36.000 ct über 90 Tage (Januar bis März): × 30,4375 / 90 (R1)."""
    summe = _haushalt(_zwei_mit_kosten(), von, "2030-03-31").aktive
    assert summe.von == d("2030-01-01")
    assert summe.je_monat == Decimal("12175.000000")
    assert summe.je_monat_ohne_wertverlust == Decimal("12175.000000")


@pytest.mark.parametrize(("bis", "vorhanden"), [("01-27", False), ("01-28", True)])
def test_p3_haushalt_je_monat_erst_ab_28_tagen(bis, vorhanden):
    summe = _haushalt(_zwei_mit_kosten(), None, f"2030-{bis}").aktive
    assert (summe.je_monat is not None) is vorhanden
    assert (summe.je_monat_ohne_wertverlust is not None) is vorhanden


@pytest.mark.parametrize(
    ("liste", "von", "bis"),
    [
        ([], None, None),
        (haushalt_daten(), "2020-01-01", "2028-12-31"),  # vor allen Fahrzeugen
        (haushalt_daten(), "2030-05-01", "2030-04-30"),
        (haushalt_daten(), "2031-01-02", None),
    ],
    ids=["ohne_fahrzeuge", "davor", "von_nach_bis", "zukunft"],
)
def test_p3_haushalt_ohne_fahrzeug_im_zeitraum(liste, von, bis):
    h = _haushalt(liste, von, bis)
    assert (h.aktive, h.alle) == (None, None)


# ------------------------------------------------------------------ Besitzjahre


def _grenzen(jahre) -> list:
    return [(j.jahr, j.von.isoformat(), j.bis.isoformat(), j.tage) for j in jahre]


def test_p11_besitzjahre_ab_jahresmitte():
    jahre = kz.besitzjahre(fall_jahre(), HEUTE_J)
    assert _grenzen(jahre) == [
        (1, "2030-07-01", "2031-06-30", 365),
        (2, "2031-07-01", "2032-03-01", 245),
    ]
    beh = [j.kategorien["behoerde"] for j in jahre]
    assert [(w.gezahlt_cent, w.angerechnet_cent) for w in beh] == [
        (20_000, 9_151),  # 167 / 365
        (0, 10_849),
    ]
    for j in jahre:
        z = kz.zeitraum(fall_jahre(), HEUTE_J, j.von, j.bis)
        assert j.gesamt_cent == z.kosten.gesamt_cent
        assert j.gesamt_ohne_wertverlust_cent == z.kosten.gesamt_ohne_wertverlust_cent


def _fall_leasing():
    d_ = fall_jahre()
    b = besitz(beginn="2030-07-01", km_beginn=10_000)
    return daten([b], d_.tankungen, d_.kostenposten)


def _fall_zwei_schaetzungen():
    d_ = fall_jahre()
    rw = [*d_.restwerte, restwert("2032-02-01", 1_300_000)]
    return daten(d_.besitze, d_.tankungen, d_.kostenposten, rw)


def _fall_zufall(saat):
    zufall = random.Random(saat)
    beginn = d("2030-01-01") + zufall.randint(0, 364) * TAG
    b = kauf(beginn=beginn.isoformat(), kaufpreis_cent=2_000_000, km_beginn=10_000)
    km, tk, kp = 10_000, [], []
    for i in range(1, zufall.randint(4, 12)):
        tag = beginn + i * zufall.randint(40, 90) * TAG
        km += zufall.randint(100, 900)
        tk.append(tankung(tag.isoformat(), km, 40_000, zufall.randint(4000, 9000)))
        von = tag - zufall.randint(0, 100) * TAG
        bis = von + zufall.randint(30, 400) * TAG
        kp.append(
            posten(
                von.isoformat(),
                "versicherung",
                zufall.randint(1000, 90_000),
                von=von.isoformat(),
                bis=bis.isoformat(),
            )
        )
    rw = [restwert((beginn + n * TAG).isoformat(), w) for n, w in ((200, 1_700_000),)]
    return daten([b], tk, kp, rw)


@pytest.mark.parametrize(
    "fall",
    [fall_jahre, fall_verkauft, _fall_leasing, _fall_zwei_schaetzungen]
    + [partial(_fall_zufall, saat) for saat in range(8)],
)
def test_p11_summen_der_besitzjahre_und_kalenderjahre(fall):
    heute = d("2033-05-15")
    _summen_gleich_kennzahlen(fall(), heute)
    _summen_gleich_kennzahlen(fall(), heute, je=kz.besitzjahre)


def test_p11_beginn_am_ersten_januar_wie_kalenderjahre():
    b = kauf(beginn="2030-01-01", kaufpreis_cent=2_000_000, km_beginn=10_000)
    daten_ = daten([b], fall_jahre().tankungen, fall_jahre().kostenposten)

    def werte(jahre):
        return [(j.von, j.bis, j.tage, j.km, j.gesamt_cent) for j in jahre]

    heute = d("2032-03-01")
    assert werte(kz.besitzjahre(daten_, heute)) == werte(
        kz.kalenderjahre(daten_, heute)
    )


def test_p11_beginn_am_29_februar():
    b = besitz(beginn="2028-02-29", km_beginn=0)
    jahre = kz.besitzjahre(daten([b]), d("2032-03-05"))
    assert [(j.von.isoformat(), j.bis.isoformat()) for j in jahre] == [
        ("2028-02-29", "2029-02-27"),
        ("2029-02-28", "2030-02-27"),
        ("2030-02-28", "2031-02-27"),
        ("2031-02-28", "2032-02-28"),
        ("2032-02-29", "2032-03-05"),
    ]


@pytest.mark.parametrize(
    ("heute", "erwartet"),
    [
        ("2030-03-10", [("2030-03-10", "2030-03-10", 1)]),
        ("2031-03-09", [("2030-03-10", "2031-03-09", 365)]),
        (
            "2031-03-10",
            [("2030-03-10", "2031-03-09", 365), ("2031-03-10", "2031-03-10", 1)],
        ),
        (
            "2031-03-11",
            [("2030-03-10", "2031-03-09", 365), ("2031-03-10", "2031-03-11", 2)],
        ),
    ],
    ids=["heute_uebernommen", "tag_davor", "jahrestag", "tag_danach"],
)
def test_p11_um_den_jahrestag(heute, erwartet):
    b = besitz(beginn="2030-03-10", km_beginn=0)
    jahre = kz.besitzjahre(daten([b]), d(heute))
    assert [zeile[1:] for zeile in _grenzen(jahre)] == erwartet


def test_p11_beleg_am_ersten_und_letzten_tag():
    b = besitz(beginn="2030-03-10", km_beginn=0)
    kp = [
        posten("2031-03-09", "wartung", 100),
        posten("2031-03-10", "wartung", 200),
    ]
    jahre = kz.besitzjahre(daten([b], (), kp), d("2031-06-01"))
    assert [j.kategorien["wartung"].gezahlt_cent for j in jahre] == [100, 200]
