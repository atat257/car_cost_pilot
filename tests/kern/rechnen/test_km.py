"""AP2 Kilometer (R2) über `kennzahlen.kennzahlen`: KM aktuell, Fahrleistung, Prognose,
Monotonie. `km_am` wird über die Kalenderjahre geprüft (`test_ansichten.py`)."""

from __future__ import annotations

import random
from datetime import timedelta
from decimal import Decimal

import pytest

from custom_components.car_cost_pilot.kern.rechnen import eingabe, km, typen
from custom_components.car_cost_pilot.kern.rechnen import kennzahlen as kz

from .bausteine import besitz, codes, d, daten, hinweis_paare, posten, tankung
from .test_eingabe import MEZ, besitz_zeile, fahrzeug_zeile
from .test_kosten import HEUTE, fall_k
from .test_strom import ladung_zeile


def test_referenzfall_km():
    """Fall K: letzte Messung 20.03.2030 bei 11.500 km, 79 Tage inklusiv."""
    k = kz.kennzahlen(fall_k(), HEUTE)
    assert k.km.km_beginn == 10_000
    assert k.km.km_aktuell == 11_500
    assert k.km.gefahren == 1_500
    assert k.km.fahrleistung_tag == Decimal("18.987342")  # 1.500 / 79
    assert k.km.fahrleistung_monat == Decimal("577.927215")  # × 30,4375
    assert k.km.fahrleistung_jahr == Decimal("6935.126582")  # × 365,25


def test_referenzfall_prognose_bei_ende():
    """11.500 + 1.500/79 × 1.017 Tage (20.03.2030 → 31.12.2032) = 11.500 + 19.310,13."""
    k = kz.kennzahlen(fall_k(), HEUTE)
    assert k.km.prognose_ende == 30_810
    assert type(k.km.prognose_ende) is int


def test_referenzfall_zeit():
    k = kz.kennzahlen(fall_k(), HEUTE)
    assert k.zeit.besitztage == 90
    assert k.zeit.besitzmonate == (3, 0)


def _k(tk=(), kp=(), heute="2030-03-31", **besitzangaben):
    b = besitz(beginn="2030-01-01", km_beginn=10_000, **besitzangaben)
    return kz.kennzahlen(daten([b], tk, kp), d(heute))


@pytest.mark.parametrize(
    ("messungen", "zu_niedrig", "aktuell", "leistung", "prognose", "am_15_februar"),
    [
        (
            [("2030-02-01", 12_000), ("2030-02-10", 11_900)],
            [1],
            12_000,
            ("62.500000", "1902.343750", "22828.125000"),  # 2.000 / 32
            32_813,
            12_000,
        ),
        (
            [("2030-02-01", 12_000), ("2030-03-01", 1_200)],
            [1],
            12_000,
            ("62.500000", "1902.343750", "22828.125000"),
            32_813,
            12_000,
        ),
        ([("2030-02-01", 1_200)], [0], 10_000, (None, None, None), None, 10_000),
        (
            [("2030-02-01", 12_000), ("2030-02-10", 11_900), ("2030-03-01", 14_000)],
            [1],
            14_000,
            ("66.666667", "2029.166667", "24350.000000"),  # 4.000 / 60
            34_333,
            13_000,
        ),
    ],
)
def test_p1_zu_niedrige_staende_zaehlen_nicht_als_messung(
    messungen, zu_niedrig, aktuell, leistung, prognose, am_15_februar
):
    """Gemeldet, ohne Wirkung auf Fahrleistung, Prognose und Interpolation; der Betrag
    des Belegs zählt weiter."""
    (tag, stand), *weitere = messungen
    tk = [tankung(tag, stand, 40_000, 7000)]
    kp = [posten(datum, "wartung", 9000, km=wert) for datum, wert in weitere]
    k = _k(tk, kp, ende="2030-12-31", ende_geplant=True)
    belege = [*tk, *kp]
    assert k.km.km_aktuell == aktuell
    assert k.km.gefahren == aktuell - 10_000
    assert (
        k.km.fahrleistung_tag,
        k.km.fahrleistung_monat,
        k.km.fahrleistung_jahr,
    ) == tuple(None if w is None else Decimal(w) for w in leistung)
    assert k.km.prognose_ende == prognose
    assert hinweis_paare(k.hinweise) >= {
        ("km_nicht_monoton", belege[i].id) for i in zu_niedrig
    }
    assert {h.bezug_id for h in k.hinweise if h.code == "km_nicht_monoton"} == {
        belege[i].id for i in zu_niedrig
    }
    assert k.kosten.kategorien["tanken"].gezahlt_cent == 7000
    assert k.kosten.kategorien["wartung"].gezahlt_cent == 9000 * len(kp)
    verlauf = km.Kilometerverlauf(
        d("2030-01-01"),
        10_000,
        [typen.Messpunkt(d(datum), wert) for datum, wert in messungen],
    )
    assert verlauf.km_am(d("2030-02-15"), d("2030-03-31")) == am_15_februar


def _zufallsmessungen(zufall: random.Random) -> list[typen.Messpunkt]:
    """Ungeordnete Stände; wenige Tage, damit mehrere auf denselben Tag fallen."""
    tage = (0, 1, 5, 5, 20, 31, 31, 45, 60, 89)
    return [
        typen.Messpunkt(
            d("2030-01-01") + timedelta(days=zufall.choice(tage)),
            zufall.randrange(9_000, 20_000, 100),
            f"mp-{i}",
        )
        for i in range(zufall.randint(1, 8))
    ]


def _zaehlende(messungen) -> tuple[set[str], set[str]]:
    """Je Tag nach Stand: (zählende, unter einem früheren Stand liegende) Kennungen."""
    hoechster, gut, schlecht = 10_000, set(), set()
    for p in sorted(messungen, key=lambda p: (p.datum, p.km)):
        (schlecht if p.km < hoechster else gut).add(p.id)
        hoechster = max(hoechster, p.km)
    return gut, schlecht


def _auswertung(messungen):
    kp = [
        posten(p.datum.isoformat(), "wartung", 100, km=p.km, id=p.id) for p in messungen
    ]
    k = _k(kp=kp, ende="2030-12-31", ende_geplant=True)
    verlauf = km.Kilometerverlauf(d("2030-01-01"), 10_000, messungen)
    je_tag = [
        verlauf.km_am(d("2030-01-01") + timedelta(days=i), HEUTE) for i in range(120)
    ]
    return k, verlauf, je_tag


@pytest.mark.parametrize("saat", range(8))
def test_p2_eigenschaften_bei_beliebigen_staenden(saat):
    zufall = random.Random(saat)
    for _ in range(25):
        messungen = _zufallsmessungen(zufall)
        k, verlauf, je_tag = _auswertung(messungen)
        gut, schlecht = _zaehlende(messungen)
        assert k.km.fahrleistung_tag is None or k.km.fahrleistung_tag >= 0, messungen
        assert {
            h.bezug_id for h in k.hinweise if h.code == "km_nicht_monoton"
        } == schlecht, messungen

        stichtag = d("2030-01-01") + timedelta(days=zufall.choice((5, 31, 89)))
        gueltige = verlauf.gueltige(stichtag)
        reihe = [(p.datum, p.km) for p in gueltige]
        assert reihe == sorted(reihe), messungen
        assert [p.km for p in gueltige] == sorted(p.km for p in gueltige), messungen
        assert {p.id for p in gueltige if p.id is not None} == {
            p.id for p in messungen if p.id in gut and p.datum <= stichtag
        }, messungen

        tag = d("2030-01-01") + timedelta(days=zufall.choice((0, 5, 20, 31, 75, 89)))
        frueher = max([10_000, *(p.km for p in messungen if p.datum < tag)])
        neu = typen.Messpunkt(tag, zufall.randrange(0, frueher), "mp-neu")
        k_neu, _, je_tag_neu = _auswertung([*messungen, neu])
        assert k_neu.km == k.km, (messungen, neu)
        assert je_tag_neu == je_tag, (messungen, neu)
        assert hinweis_paare(k_neu.hinweise) == hinweis_paare(k.hinweise) | {
            ("km_nicht_monoton", neu.id)
        }, (messungen, neu)


def test_gleiches_datum_hoechster_km_als_letzte_messung():
    t = tankung("2030-02-10", 11_950, 40_000, 7000)
    p = posten("2030-02-10", "wartung", 9000, km=11_900)
    k = _k([t], [p])
    assert k.km.km_aktuell == 11_950
    assert k.km.fahrleistung_tag == Decimal("47.560976")  # 1.950 / 41
    assert "km_nicht_monoton" not in codes(k.hinweise)


def test_ohne_messung():
    kp = [posten("2030-02-10", "wartung", 9000)]
    k = _k(kp=kp, ende="2030-12-31", ende_geplant=True)
    assert k.km.km_aktuell == 10_000
    assert k.km.gefahren == 0
    assert k.km.fahrleistung_tag is None
    assert k.km.fahrleistung_monat is None
    assert k.km.fahrleistung_jahr is None
    assert k.km.prognose_ende is None


def test_messungen_nach_stichtag_zaehlen_nicht():
    tk = [
        tankung("2030-03-01", 11_000, 40_000, 7000),
        tankung("2030-04-01", 12_000, 40_000, 7000),
    ]
    kp = [posten("2030-04-02", "wartung", 9000, km=12_500)]
    k = _k(tk, kp)
    assert k.km.km_aktuell == 11_000
    assert k.km.fahrleistung_tag == Decimal("16.666667")  # 1.000 / 60


def test_vorbesitzer_km_zaehlen_nicht():
    kp = [posten("2029-12-30", "wartung", 9000, km=50_000)]
    k = _k([tankung("2030-01-31", 10_500, 40_000, 7000)], kp)
    assert k.km.km_aktuell == 10_500
    assert "km_nicht_monoton" not in codes(k.hinweise)


def test_kostenposten_mit_km_ist_messpunkt():
    k = _k(kp=[posten("2030-01-31", "wartung", 9000, km=10_620)])
    assert k.km.km_aktuell == 10_620
    assert k.km.fahrleistung_tag == Decimal("20.000000")  # 620 / 31


def test_prognose_kaufmaennisch_gerundet():
    """Fahrleistung 0,5 km/Tag, ein Tag bis zum Ende → 0,5 → 1 km."""
    t = tankung("2030-01-02", 10_001, 1000, 200)
    k = _k([t], heute="2030-01-02", ende="2030-01-03", ende_geplant=True)
    assert k.km.prognose_ende == 10_002


def test_prognose_ohne_ende():
    k = _k([tankung("2030-02-01", 11_000, 40_000, 7000)])
    assert k.km.prognose_ende is None


def test_prognose_bei_erreichtem_geplantem_ende():
    """Geplantes Ende liegt am Stichtag: erreicht, keine Prognose; Besitz nicht beendet."""
    k = _k(
        [tankung("2030-02-01", 11_000, 40_000, 7000)],
        ende="2030-03-31",
        ende_geplant=True,
    )
    assert k.beendet is False
    assert k.km.prognose_ende is None


def test_prognose_bei_ueberschrittenem_geplantem_ende():
    k = _k(
        [tankung("2030-02-01", 11_000, 40_000, 7000)],
        ende="2030-03-01",
        ende_geplant=True,
    )
    assert k.stichtag == HEUTE
    assert k.km.prognose_ende is None


def test_prognose_bei_beendetem_besitz():
    k = _k([tankung("2030-02-01", 11_000, 40_000, 7000)], ende="2030-03-01")
    assert k.beendet is True
    assert k.km.prognose_ende is None


def test_prognose_bei_festem_kuenftigem_ende():
    """Ende gesetzt (nicht geplant), aber noch nicht erreicht: Prognose 11.000 + 1.000/32 × 30."""
    t = tankung("2030-02-01", 11_000, 40_000, 7000)
    k = _k([t], heute="2030-02-01", ende="2030-03-03")
    assert k.beendet is False
    # 1.000 / 32 × 30 = 937,5 → 938
    assert k.km.prognose_ende == 11_938


@pytest.mark.parametrize(
    ("km_folge", "nicht_monoton"),
    [
        ([10_500, 10_900, 11_400], []),
        ([10_500, 10_400, 11_400], [1]),
        ([10_500, 10_900, 10_600], [2]),
        ([10_500, 10_400, 10_300], [1, 2]),
        ([10_500, 10_500, 10_500], []),
        ([9_999, 10_500, 10_600], [0]),  # unter dem KM-Stand bei Beginn
    ],
)
def test_km_monotonie(km_folge, nicht_monoton):
    tk = [
        tankung(f"2030-0{i + 1}-15", km, 40_000, 7000) for i, km in enumerate(km_folge)
    ]
    k = _k(tk)
    gefunden = {h.bezug_id for h in k.hinweise if h.code == "km_nicht_monoton"}
    assert gefunden == {tk[i].id for i in nicht_monoton}


def test_km_monotonie_gleiches_datum_nach_km_sortiert():
    """Am selben Tag wird nach km sortiert: keine Meldung."""
    tk = [
        tankung("2030-02-01", 11_000, 40_000, 7000, uhrzeit=8),
        tankung("2030-02-01", 10_800, 40_000, 7000, uhrzeit=18),
    ]
    k = _k(tk)
    assert "km_nicht_monoton" not in codes(k.hinweise)


def test_km_monotonie_ueber_tankungen_und_kostenposten():
    t = tankung("2030-03-01", 11_000, 40_000, 7000)
    p = posten("2030-02-01", "wartung", 9000, km=11_200)
    k = _k([t], [p])
    assert hinweis_paare(k.hinweise) == {("km_nicht_monoton", t.id)}


# ---------------------------------------------------------------- Kilometerverlauf


def _punkte(daten_, heute="2030-03-31") -> list:
    return [(p.datum.isoformat(), p.km) for p in kz.km_verlauf(daten_, d(heute))]


@pytest.mark.parametrize(
    ("ende", "spaetere"),
    [(None, [("2030-02-20", 11_300)]), ("2030-02-15", [])],
    ids=["laufend", "beendet"],
)
def test_p7_km_verlauf_ein_punkt_je_tag(ende, spaetere):
    b = besitz(beginn="2030-01-01", km_beginn=10_000, ende=ende)
    tk = [
        tankung("2030-02-01", 11_000, 40_000, 7000),
        tankung("2030-02-01", 11_100, 10_000, 2000),
        tankung("2030-02-10", 10_500, 40_000, 7000),  # niedriger als zuvor
        tankung("2030-04-15", 12_000, 40_000, 7000),  # nach heute
    ]
    kp = [
        posten("2030-01-15", "wartung", 1000, km=10_200),
        posten("2030-01-20", "wartung", 1000),
        posten("2030-02-20", "wartung", 1000, km=11_300),
    ]
    daten_ = daten([b], tk, kp)
    erwartet = [
        ("2030-01-01", 10_000),
        ("2030-01-15", 10_200),
        ("2030-02-01", 11_100),
        *spaetere,
    ]
    assert _punkte(daten_) == erwartet
    assert erwartet[-1][1] == kz.kennzahlen(daten_, d("2030-03-31")).km.km_aktuell


def test_p7_km_verlauf_nur_uebernahme():
    b = besitz(beginn="2030-01-01", km_beginn=10_000)
    assert _punkte(daten([b])) == [("2030-01-01", 10_000)]


def test_p7_km_verlauf_mit_ladungen():
    daten_ = eingabe.fahrzeugdaten_aus_zeilen(
        fahrzeug_zeile(antrieb="elektro", kraftstoffart="strom", akku_netto_wh=60_000),
        [besitz_zeile(beginn="2030-01-01", ende=None, km_beginn=9_900)],
        [],
        [],
        [],
        MEZ,
        ladungen=[ladung_zeile("2030-02-01", 10_000, 500)],
    )
    assert _punkte(daten_) == [("2030-01-01", 9_900), ("2030-02-01", 10_000)]


@pytest.mark.parametrize(
    "besitze",
    [[], [besitz(beginn="2030-05-01", km_beginn=10_000)]],
    ids=["ohne_besitz", "besitz_beginnt_spaeter"],
)
@pytest.mark.parametrize(("tage", "warnung_ab"), [(1, 11_501), (10, 15_001)])
def test_p14_warnung_ab_ohne_begonnenen_besitz(besitze, tage, warnung_ab):
    """100 km je Tag; gewarnt wird über 1.500 km und über dem Fünffachen."""
    assert kz.warnung_ab(daten(besitze), d("2030-03-31"), 10_000, tage) == warnung_ab


# ------------------------------------------------- Kilometerstand am Ende (km_ende)
ENDE = {"ende": "2030-03-20", "ende_geplant": False}


def _tankungen_vor_ende():
    return [
        tankung("2030-01-15", 10_500, 30_000, 5_000),
        tankung("2030-02-10", 11_000, 30_000, 5_000),
    ]


@pytest.mark.parametrize("art", ["kauf", "leasing_miete", "dienstwagen"])
def test_p16_km_ende_zaehlt_als_messpunkt_am_endtag(art):
    tk = _tankungen_vor_ende()
    angaben = ENDE | {"art": art}
    if art == "kauf":
        angaben["kaufpreis_cent"] = 2_000_000
    ohne = _k(tk, **angaben)
    k = _k(tk, km_ende=11_800, **angaben)
    assert ohne.km.km_aktuell == 11_000
    assert k.km.km_aktuell == 11_800
    assert k.km.gefahren == 1_800
    assert k.km.fahrleistung_tag == Decimal("22.784810")  # 1.800 / 79
    assert "km_nicht_monoton" not in codes(k.hinweise)
    gleich = _k(tk, km_ende=11_000, **angaben)
    assert (gleich.km.km_aktuell, gleich.km.gefahren) == (11_000, 1_000)
    assert "km_nicht_monoton" not in codes(gleich.hinweise)


@pytest.mark.parametrize(
    ("heute", "ende_geplant", "erwartet"),
    [
        ("2030-03-31", True, 11_000),  # geplantes Ende zählt nicht
        ("2030-03-01", False, 11_000),  # Stichtag vor dem Ende
        ("2030-03-20", False, 11_800),  # Stichtag am Endtag
    ],
)
def test_p16_km_ende_erst_ab_tatsaechlichem_ende(heute, ende_geplant, erwartet):
    k = _k(
        _tankungen_vor_ende(),
        heute=heute,
        ende="2030-03-20",
        ende_geplant=ende_geplant,
        km_ende=11_800,
    )
    assert k.km.km_aktuell == erwartet


def test_p16_km_ende_nach_den_belegen_des_endtags():
    am_endtag = [posten("2030-03-20", "wartung", 1_000, km=11_700)]
    k = _k(_tankungen_vor_ende(), am_endtag, km_ende=11_800, **ENDE)
    assert k.km.km_aktuell == 11_800
    assert "km_nicht_monoton" not in codes(k.hinweise)


def test_p16_beleg_nach_dem_ende_ohne_hinweis():
    nachher = [posten("2030-03-25", "wartung", 1_000, km=12_000)]
    k = _k(_tankungen_vor_ende(), nachher, km_ende=11_800, **ENDE)
    assert "km_nicht_monoton" not in codes(k.hinweise)


def test_p16_unpassender_wert_nur_hinweis():
    k = _k(_tankungen_vor_ende(), km_ende=10_800, **ENDE)
    assert "km_nicht_monoton" in codes(k.hinweise)
    assert k.km.km_beginn == 10_000
