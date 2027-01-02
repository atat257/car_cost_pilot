"""Stromverbrauch (R6), Verbrenner-Strom-Mix (R8) und Bordcomputervergleich."""

import random
from datetime import date
from decimal import Decimal

import pytest

from custom_components.car_cost_pilot.kern.rechnen import eingabe, kennzahlen

from .test_eingabe import (
    MEZ,
    besitz_zeile,
    fahrzeug_zeile,
    posten_zeile,
    tankung_zeile,
)
from .test_strom import ladung_zeile

HEUTE = date(2030, 12, 31)


def l(tag, km, wh=30000, soc=80, betrag=1000, **abw):  # noqa: E743
    return ladung_zeile(
        tag,
        km,
        betrag,
        **{"wh_gemessen": wh, "soc_nach": soc} | abw,
    )


def tanke(tag, km, menge_ml, voll=1, stunde="12:00", betrag=1000):
    zeile = tankung_zeile(
        id=f"tk-{tag}-{km}",
        zeitpunkt=f"{tag}T{stunde}:00+00:00",
        km=km,
        menge_ml=menge_ml,
        betrag_cent=betrag,
        voll=voll,
    )
    zeile["merker"] = []
    return zeile


def rechne(
    ladungen,
    *,
    antrieb="elektro",
    akku=60000,
    tankungen=(),
    posten=(),
    stichtag=None,
    liste=False,
    jahre=False,
    heute=HEUTE,
    **fahrzeug,
):
    art = {
        "elektro": "strom",
        "phev": "benzin",
        "verbrenner": "benzin",
        "hev": "benzin",
    }
    fz = fahrzeug_zeile(
        antrieb=antrieb,
        kraftstoffart=art[antrieb],
        akku_netto_wh=None if antrieb in ("verbrenner", "hev") else akku,
        **fahrzeug,
    )
    besitz = besitz_zeile(beginn="2030-01-01", ende=None, km_beginn=9900)
    if antrieb == "phev" or antrieb == "hev":
        besitz["km_beginn"] = 4900
    daten = eingabe.fahrzeugdaten_aus_zeilen(
        fz,
        [besitz],
        list(tankungen),
        list(posten),
        [],
        MEZ,
        ladungen=list(ladungen),
    )
    if jahre:
        return {j.jahr: j for j in kennzahlen.kalenderjahre(daten, heute)}
    if liste:
        return kennzahlen.ladungsliste(daten, HEUTE)
    return kennzahlen.kennzahlen(daten, HEUTE, stichtag=stichtag)


def sechs(wert) -> Decimal:
    return Decimal(wert).quantize(Decimal("0.000001"))


def codes(k) -> set:
    return {h.code for h in k.hinweise}


# --- R6 ---


def referenz(soc_l5=70):
    return [
        l("2030-01-02", 10000, 30000, 80),
        l("2030-01-06", 10200, 40000, 90),
        l("2030-01-10", 10450, 45000, 85),
        l("2030-01-14", 10500, 5000, None),
        l("2030-01-18", 10700, 30000, soc_l5, wh_abgerechnet=33000),
    ]


def test_p4_referenzfall_mit_ladestandausgleich():
    s = rechne(referenz()).strom
    assert [(x.km, x.wh, x.kwh_100km) for x in s.segmente] == [
        (200, 34000, sechs("17")),
        (250, 48000, sechs("19.2")),
        (250, 47000, sechs("18.8")),
    ]
    assert all(x.ausgeschlossen is None for x in s.segmente)
    assert s.real_kwh_100km == sechs("18.428571")
    assert s.naeherung is False
    assert s.min_segment.kwh_100km == sechs("17")
    assert s.max_segment.kwh_100km == sechs("19.2")


def test_p4_referenzfall_ohne_ladestand_am_ende():
    s = rechne(referenz(soc_l5=None)).strom
    assert [x.km for x in s.segmente] == [200, 250]
    assert s.real_kwh_100km == sechs("17.571429")
    assert s.naeherung is True


def test_p4_ladestand_fehlt_nur_bei_der_ersten_ladung():
    zeilen = referenz()
    zeilen[0]["soc_nach"] = None
    s = rechne(zeilen).strom
    assert s.naeherung is True
    assert s.real_kwh_100km == sechs("17.571429")
    assert [x.km for x in s.segmente] == [250, 250]


def test_p4_erste_ladung_zaehlt_nur_im_preis():
    basis = rechne(referenz()).strom
    zeilen = referenz()
    zeilen[0]["wh_gemessen"] = 90000
    zeilen[0]["betrag_cent"] = 9000
    anders = rechne(zeilen).strom
    assert anders.real_kwh_100km == basis.real_kwh_100km
    assert anders.segmente == basis.segmente
    # Summe Betrag je Summe Energie über alle fünf Ladungen
    assert basis.preis_je_kwh_cent == sechs(Decimal(5000) / Decimal("153"))
    assert anders.preis_je_kwh_cent == sechs(Decimal(13000) / Decimal("213"))


def test_p11_ladung_zu_null_euro_zaehlt_mit_ihrer_energie():
    zeilen = referenz()
    zeilen[0]["betrag_cent"] = 0
    assert rechne(zeilen).strom.preis_je_kwh_cent == sechs(
        Decimal(4000) / Decimal("153")
    )


@pytest.mark.parametrize("anzahl", [0, 1, 2])
def test_p4_anzahl_der_ladungen(anzahl):
    k = rechne(referenz()[:anzahl])
    assert k.strom is not None
    assert ("ladungen_fehlen" in codes(k)) is (anzahl == 0)
    if anzahl < 2:
        assert k.strom.real_kwh_100km is None
        assert list(k.strom.segmente) == []
        assert k.strom.min_segment is None and k.strom.max_segment is None
    else:
        assert k.strom.real_kwh_100km == sechs("17")


@pytest.mark.parametrize(
    ("km", "soc", "grund"),
    [
        (10150, 80, "km_nicht_positiv"),
        (10450, 100, "energie_nicht_positiv"),
    ],
)
def test_p4_ungueltiges_segment(km, soc, grund):
    # drittes Segment: 1000 Wh, bei soc 100 gleicht der Ausgleich das mehr als aus
    zeilen = [
        l("2030-01-02", 10000, 30000, 80),
        l("2030-01-06", 10200, 34000, 80),
        l("2030-01-10", km, 1000, soc),
        l("2030-01-14", 10700, 50000, 80),
    ]
    k = rechne(zeilen)
    s = k.strom
    assert s.segmente[1].ausgeschlossen == grund
    assert s.min_segment.ausgeschlossen is None
    assert s.max_segment.ausgeschlossen is None
    assert s.min_segment.kwh_100km > 0
    # Gesamtwert aus erster und letzter Ladung, unabhängig vom Ausschluss
    assert s.real_kwh_100km == sechs(Decimal(85000) / Decimal(700) / Decimal(10))
    assert ("ladung_km_ungueltig" in codes(k)) is (grund == "km_nicht_positiv")


@pytest.mark.parametrize(("strecke", "zaehlt"), [(100, True), (99, False)])
def test_p4_mindeststrecke_extremwerte(strecke, zaehlt):
    zeilen = [
        l("2030-01-02", 10000, 30000, 80),
        l("2030-01-06", 10300, 51000, 80),
        l("2030-01-10", 10300 + strecke, 9900, 80),
    ]
    s = rechne(zeilen).strom
    assert len(s.segmente) == 2
    assert s.max_segment.kwh_100km == sechs("17")
    erwartet = sechs(Decimal(9900) / strecke / 10) if zaehlt else sechs("17")
    assert s.min_segment.kwh_100km == erwartet


@pytest.mark.parametrize("saat", range(25))
def test_p4_segmentsumme_ergibt_gesamtwert(saat):
    zufall = random.Random(saat)
    km, zeilen = 10000, []
    for nummer in range(zufall.randint(2, 8)):
        zeilen.append(
            l(
                f"2030-02-{nummer + 1:02d}",
                km,
                zufall.randint(40000, 60000),
                zufall.randint(60, 90),
            )
        )
        km += zufall.randint(150, 400)
    s = rechne(zeilen).strom
    assert all(x.ausgeschlossen is None for x in s.segmente)
    wh = sum(x.wh for x in s.segmente)
    strecke = sum(x.km for x in s.segmente)
    assert s.real_kwh_100km == sechs(Decimal(wh) / strecke / 10)


def test_p4_phev_nur_preis_und_merker_ohne_wirkung():
    s = rechne(referenz(), antrieb="phev", akku=12000).strom
    assert list(s.segmente) == []
    assert s.real_kwh_100km is None
    assert s.preis_je_kwh_cent is not None
    mit_merker = referenz()
    mit_merker[2]["merker"] = ["sonderfahrt"]
    assert rechne(mit_merker).strom == rechne(referenz()).strom


@pytest.mark.parametrize("antrieb", ["verbrenner", "hev"])
def test_p5_ohne_netzladen_weder_strom_noch_mix(antrieb):
    tankungen = [
        tanke("2030-01-03", 5000, 40000),
        tanke("2030-01-20", 6000, 60000),
    ]
    k = rechne([], antrieb=antrieb, tankungen=tankungen)
    assert k.strom is None and k.mix is None
    assert k.verbrauch.real_l_100km == sechs("6")
    assert not {"ladungen_fehlen", "stromverbrauch_nicht_berechnet"} & codes(k)


# --- R8 ---

TANKUNGEN = [
    tanke("2030-01-03", 5000, 40000),
    tanke("2030-01-10", 5400, 10000, voll=0),
    tanke("2030-01-20", 6000, 30000),
]


def mixladungen():
    return [
        l("2030-01-02", 4950, 8000, 100),
        l("2030-01-06", 5200, 9000, 90),
        l("2030-01-14", 5500, 10000, None),
        l("2030-01-18", 5800, 11000, 80),
        l("2030-01-25", 6200, 9500, 100),
    ]


def mix(ladungen, tankungen=TANKUNGEN, **abw):
    return rechne(ladungen, antrieb="phev", akku=12000, tankungen=tankungen, **abw)


def test_p5_referenzfall_mit_ausgleich():
    k = mix(mixladungen())
    m = k.mix
    assert (m.km, m.menge_ml, m.wh) == (1000, 40000, 32400)
    assert m.l_100km == sechs("4")
    assert m.l_100km == k.verbrauch.real_l_100km
    assert m.kwh_100km == sechs("3.24")
    assert m.ladestand_beruecksichtigt is True


def test_p5_referenzfall_ohne_ladung_vor_der_ersten_volltankung():
    m = mix(mixladungen()[1:]).mix
    assert m.wh == 30000
    assert m.kwh_100km == sechs("3")
    assert m.ladestand_beruecksichtigt is False


@pytest.mark.parametrize(
    ("start", "wh"),
    [
        ("2030-01-03T12:00:00+00:00", 30000),
        ("2030-01-03T12:00:01+00:00", 37000),
        ("2030-01-20T12:00:00+00:00", 37000),
        ("2030-01-20T12:00:01+00:00", 30000),
    ],
)
def test_p5_ladung_an_den_grenzen_der_volltankungen(start, wh):
    # Ladestand überall gleich, damit der Ausgleich null ergibt
    zeilen = [
        l("2030-01-02", 4950, 8000, 50),
        l("2030-01-06", 5200, 30000, 50),
        l("2030-01-12", 5300, 7000, 50, start=start, id="ld-grenze"),
    ]
    assert mix(zeilen).mix.wh == wh


def test_p5_keine_ladung_im_bereich_und_negativer_ausgleich():
    ohne = mix([l("2030-01-02", 4950, 8000, 100)]).mix
    assert (ohne.wh, ohne.kwh_100km) == (0, sechs("0"))
    negativ = mix(
        [l("2030-01-02", 4950, 8000, 0), l("2030-01-06", 5200, 1000, 100)]
    ).mix
    assert negativ.wh == 1000
    assert negativ.ladestand_beruecksichtigt is False


def test_p5_nur_eine_volltankung():
    assert mix(mixladungen(), tankungen=TANKUNGEN[:2]).mix is None


def test_p5_heimladeerstattung_senkt_energiekosten():
    ohne = mix(mixladungen())
    erstattung = posten_zeile(
        kategorie="einnahme_energie", betrag_cent=-1500, datum="2030-01-25"
    )
    mit = mix(mixladungen(), posten=[erstattung])
    assert mit.kosten.je_km["energie"] < ohne.kosten.je_km["energie"]
    assert mit.mix == ohne.mix


# --- Werte je Kalenderjahr ---


def _jahreswerte(jahre: dict) -> dict:
    return {jahr: (j.geladen_wh, j.real_kwh_100km, j.mix) for jahr, j in jahre.items()}


def test_p4_verbrauch_je_jahr_teilstueck_zaehlt_im_endjahr():
    zeilen = [
        l("2030-12-01", 10000, 30000),
        l("2030-12-20", 10200, 40000),
        l("2031-01-10", 10450, 45000),
        l("2031-02-10", 10950, 80000),
        # ohne Strecke: das Teilstück ist ausgeschlossen
        l("2031-03-01", 10950, 5000),
        # ein Jahr nur mit einem ausgeschlossenen Teilstück
        l("2032-01-05", 10950, 6000),
    ]
    jahre = rechne(zeilen, jahre=True, heute=date(2033, 3, 1))
    assert _jahreswerte(jahre) == {
        2030: (70000, sechs("20"), None),
        2031: (130000, sechs("18"), None),
        # die Ladungen auf 10950 sind ein Ladestopp, das Teilstück endet hier
        2032: (6000, sechs("18.2"), None),
        2033: (0, None, None),
    }


@pytest.mark.parametrize(
    ("start", "jahr"),
    [("2030-12-31T22:59:00+00:00", 2030), ("2030-12-31T23:00:00+00:00", 2031)],
    ids=["kurz_vor_mitternacht", "mitternacht"],
)
def test_p4_jahr_der_ladung_in_der_zeitzone(start, jahr):
    zeilen = [l("2030-12-01", 10000, 30000), l("2030-12-31", 10200, 7000, start=start)]
    jahre = rechne(zeilen, jahre=True, heute=date(2031, 3, 1))
    geladen = {2030: 30000, 2031: 0}
    geladen[jahr] += 7000
    assert {j: w.geladen_wh for j, w in jahre.items()} == geladen
    anderes = 4061 - jahr
    assert jahre[jahr].real_kwh_100km == sechs("3.5")
    assert jahre[anderes].real_kwh_100km is None


def test_p4_summe_der_jahre_gleich_alle_ladungen():
    zufall = random.Random(4711)
    for lauf in range(20):
        tage = sorted(
            date.fromordinal(date(2030, 1, 1).toordinal() + zufall.randrange(1095))
            for _ in range(zufall.randrange(1, 12))
        )
        mengen = [zufall.randrange(1, 90000) for _ in tage]
        zeilen = [
            l(tag.isoformat(), 10000 + 100 * n, wh, id=f"ld-{n}")
            for n, (tag, wh) in enumerate(zip(tage, mengen, strict=True))
        ]
        jahre = rechne(zeilen, jahre=True, heute=date(2032, 12, 31))
        assert sum(j.geladen_wh for j in jahre.values()) == sum(mengen), lauf


@pytest.mark.parametrize(
    ("soc_vor_2030", "wh"),
    [(50, (6000, 16000)), (40, (7200, 14800))],
    ids=["ohne_ausgleich", "mit_ausgleich"],
)
def test_p4_mischverbrauch_je_jahr(soc_vor_2030, wh):
    tankungen = [
        tanke("2030-12-01", 5000, 40000),
        tanke("2030-12-20", 5500, 30000),
        tanke("2031-01-15", 6000, 20000),
        tanke("2031-02-15", 7000, 40000),
    ]
    ladungen = [
        l("2030-11-30", 4950, 8000, 50),
        l("2030-12-10", 5200, 6000, soc_vor_2030),
        # nach der letzten Volltankung 2030, gehört zur Strecke 2031
        l("2030-12-25", 5700, 7000, 50),
        l("2031-02-01", 6500, 9000, 50),
    ]
    jahre = rechne(
        ladungen,
        antrieb="phev",
        akku=12000,
        tankungen=tankungen,
        jahre=True,
        heute=date(2032, 3, 1),
    )
    assert {j: (w.geladen_wh, w.real_kwh_100km) for j, w in jahre.items()} == {
        2030: (21000, None),
        2031: (9000, None),
        2032: (0, None),
    }
    assert jahre[2032].mix is None
    erwartet = {
        2030: (500, 30000, wh[0], sechs("6"), sechs(Decimal(wh[0]) / 5000)),
        2031: (1500, 60000, wh[1], sechs("4"), sechs(Decimal(wh[1]) / 15000)),
    }
    for jahr, soll in erwartet.items():
        m = jahre[jahr].mix
        assert (m.km, m.menge_ml, m.wh, m.l_100km, m.kwh_100km) == soll, jahr
        assert m.ladestand_beruecksichtigt is True


# --- Bordcomputervergleich ---


def bordcomputer(aenderungen: dict, soc=None, antrieb="elektro"):
    zeilen = referenz()
    for nummer, felder in aenderungen.items():
        zeilen[nummer - 1].update(felder)
    for nummer, wert in (soc or {}).items():
        zeilen[nummer - 1]["soc_vor"] = wert
    return rechne(zeilen, antrieb=antrieb)


def ab_reset(wert, reset=None) -> dict:
    return {"anzeige_verbrauch": wert, "anzeige_reset_km": reset}


def ab_laden(wert) -> dict:
    return {"anzeige_ab_laden": wert}


A7 = {
    "1": ({3: ab_reset("16.5")}, None, 450, "16.5", "18.222222", "-1.722222"),
    "2": (
        {3: ab_reset("16.5"), 5: ab_reset("16.9")},
        None,
        700,
        "16.9",
        "18.428571",
        "-1.528571",
    ),
    "3": (
        {2: ab_laden("15.5"), 3: ab_laden("17.0")},
        None,
        450,
        "16.333333",
        "18.222222",
        "-1.888889",
    ),
    "4": (
        {
            2: ab_laden("15.5"),
            3: ab_reset("16.5"),
            4: ab_laden("18.0"),
            5: ab_laden("17.5"),
        },
        None,
        700,
        "16.892857",
        "18.428571",
        "-1.535714",
    ),
    "5": (
        {3: ab_reset("16.5"), 4: ab_laden("18.0")},
        None,
        450,
        "16.5",
        "18.222222",
        "-1.722222",
    ),
    "6": (
        {2: ab_laden("15.5"), 5: ab_laden("17.5")},
        None,
        200,
        "15.5",
        "17.0",
        "-1.5",
    ),
    "7_reset_auf_ladung": (
        {3: ab_reset("16.5"), 5: ab_reset("17.0", 10450)},
        None,
        700,
        "16.678571",
        "18.428571",
        "-1.75",
    ),
    "8_reset_zwischen_ladungen": (
        {3: ab_reset("16.5"), 4: ab_laden("18.0"), 5: ab_reset("17.0", 10480)},
        None,
        700,
        "16.75",
        "18.428571",
        "-1.678571",
    ),
    "9": ({5: ab_reset("15.8", 10200)}, None, 500, "15.8", "19.0", "-3.2"),
    "11_reset_an_eigener_ladung": (
        {5: ab_reset("15.8", 10700)},
        None,
        700,
        "15.8",
        "18.428571",
        "-2.628571",
    ),
    "12_soc_vor_deutlich_hoeher": (
        {2: ab_laden("15.5"), 3: ab_laden("17.0")},
        {3: 95},
        200,
        "15.5",
        "17.0",
        "-1.5",
    ),
    "soc_vor_genau_ein_punkt": (
        {2: ab_laden("15.5"), 3: ab_laden("17.0")},
        {3: 91},
        450,
        "16.333333",
        "18.222222",
        "-1.888889",
    ),
    "soc_vor_ueber_ein_punkt": (
        {2: ab_laden("15.5"), 3: ab_laden("17.0")},
        {3: 91.5},
        200,
        "15.5",
        "17.0",
        "-1.5",
    ),
    "reset_an_frueherer_ladung_nachgetragen": (
        {3: {"anzeige_reset_km": 10200}, 5: ab_reset("15.8")},
        None,
        500,
        "15.8",
        "19.0",
        "-3.2",
    ),
    "ab_laden_an_erster_ladung_ignoriert": (
        {1: ab_laden("12.0"), 2: ab_laden("15.5")},
        None,
        200,
        "15.5",
        "17.0",
        "-1.5",
    ),
}


@pytest.mark.parametrize("fall", list(A7))
def test_p13_referenzfaelle(fall):
    aenderungen, soc, km, anzeige, vergleich, abweichung = A7[fall]
    s = bordcomputer(aenderungen, soc).strom
    assert s.anzeige_vorhanden is True
    assert s.anzeige_km == km
    assert s.anzeige_kwh_100km == sechs(anzeige)
    assert s.vergleich_real_kwh_100km == sechs(vergleich)
    assert s.abweichung_kwh_100km == sechs(abweichung)
    prozent = s.abweichung_kwh_100km / s.vergleich_real_kwh_100km * 100
    assert abs(s.abweichung_prozent - prozent) < Decimal("0.0001")
    assert s.vergleich_naeherung is False


@pytest.mark.parametrize(
    "aenderungen",
    [
        {},
        {1: ab_laden("12.0")},
        {5: ab_reset("15.8", 10600)},
        {1: ab_reset("16.0")},
    ],
    ids=["ohne_wert", "erste_ab_laden", "fall_10", "erste_ab_reset"],
)
def test_p13_ohne_abgedeckten_abschnitt_kein_vergleich(aenderungen):
    s = bordcomputer(aenderungen).strom
    assert s.anzeige_kwh_100km is None
    assert s.vergleich_real_kwh_100km is None
    assert s.abweichung_kwh_100km is None
    assert s.abweichung_prozent is None
    assert not s.anzeige_km


def test_p13_ladestand_fehlt_am_rand():
    """Ab-Reset-Abschnitte bleiben, der Vergleich wird zur Näherung."""
    s = bordcomputer({4: ab_reset("16.5")}).strom
    assert s.anzeige_km == 500
    assert s.anzeige_kwh_100km == sechs("16.5")
    # (40000 + 45000 + 5000) Wh auf 500 km ohne Ausgleich
    assert s.vergleich_real_kwh_100km == sechs("18")
    assert s.vergleich_naeherung is True


def test_p13_ladestand_fehlt_in_der_mitte():
    s = bordcomputer({5: ab_reset("17.0")}).strom
    assert s.anzeige_km == 700
    assert s.vergleich_real_kwh_100km == sechs("18.428571")
    assert s.vergleich_naeherung is False


def test_p13_km_nicht_positiv_ohne_ab_laden_wert():
    zeilen = referenz()
    zeilen[2]["km"] = 10200
    zeilen[2]["anzeige_ab_laden"] = "17.0"
    assert rechne(zeilen).strom.anzeige_kwh_100km is None


@pytest.mark.parametrize(
    "soc_vor, abweichung",
    [(None, "-0.5"), (81, "-0.5"), (82, None)],
    ids=["ohne_ladestand_vorher", "ein_punkt_darueber", "ladung_fehlt"],
)
def test_p13_abweichung_je_ladung_nur_ohne_fehlende_ladung(soc_vor, abweichung):
    zeilen = [
        l("2030-03-01", 10000),
        l("2030-03-10", 10200, 35000, soc_vor=soc_vor, anzeige_ab_laden="17.0"),
    ]
    zeile = rechne(zeilen, liste=True)[1]
    # 35 kWh auf 200 km sind 17,5; „ab Laden“ 17,0 liegt 0,5 darunter
    assert zeile.kwh_100km == sechs("17.5")
    assert zeile.abweichung == (None if abweichung is None else sechs(abweichung))


def test_p13_phev_ohne_vergleich():
    s = bordcomputer({3: ab_reset("16.5")}, antrieb="phev").strom
    assert s.anzeige_kwh_100km is None
    assert s.abweichung_kwh_100km is None


@pytest.mark.parametrize("fall", list(A7))
def test_p13_eintraege_aendern_keine_rechenwerte(fall):
    aenderungen, soc, *_ = A7[fall]
    mit = bordcomputer(aenderungen, soc)
    ohne = bordcomputer({}, soc)
    assert mit.kosten == ohne.kosten
    assert mit.verbrauch == ohne.verbrauch
    assert mit.strom.segmente == ohne.strom.segmente
    assert mit.strom.real_kwh_100km == ohne.strom.real_kwh_100km
    assert mit.strom.preis_je_kwh_cent == ohne.strom.preis_je_kwh_cent


@pytest.mark.parametrize("saat", range(40))
def test_p13_richtige_anzeigen_ergeben_keine_abweichung(saat):
    """Zufällige Verbräuche je Abschnitt, beliebig gemischt erfasst."""
    zufall = random.Random(saat)
    anzahl = zufall.randint(3, 8)
    strecken = [100 * zufall.randint(1, 4) for _ in range(anzahl - 1)]
    verbrauch = [zufall.randint(140, 260) for _ in strecken]  # in 0,1 kWh/100km
    kms = [9900]
    for s in strecken:
        kms.append(kms[-1] + s)
    zeilen = [l("2030-03-01", kms[0], 30000, 80)]
    for i, strecke in enumerate(strecken):
        zeilen.append(l(f"2030-03-{i + 2:02d}", kms[i + 1], strecke * verbrauch[i], 80))
    # Zählerbeginn: Besitzbeginn, optional ein Reset an einer Ladung
    reset = zufall.choice([None, *range(1, anzahl - 1)])
    gedeckt: set[int] = set()
    for beginn, ende in (
        [(0, anzahl - 1)] if reset is None else [(0, reset), (reset, anzahl - 1)]
    ):
        if zufall.random() < 0.5:
            continue
        ziel = zufall.randint(beginn + 1, ende)
        summe = sum(strecken[beginn:ziel])
        wh = sum(strecken[i] * verbrauch[i] for i in range(beginn, ziel))
        wert = (Decimal(wh) / summe / 10).quantize(Decimal("0.000001"))
        zeilen[ziel]["anzeige_verbrauch"] = str(wert)
        zeilen[ziel]["anzeige_reset_km"] = None if beginn == 0 else kms[beginn]
        gedeckt.update(range(beginn, ziel))
    for i in range(len(strecken)):
        if zufall.random() < 0.5:
            zeilen[i + 1]["anzeige_ab_laden"] = str(Decimal(verbrauch[i]) / 10)
            gedeckt.add(i)
    s = rechne(zeilen).strom
    if not gedeckt:
        assert s.anzeige_kwh_100km is None
        return
    strecke = sum(strecken[i] for i in gedeckt)
    wahr = Decimal(sum(strecken[i] * verbrauch[i] for i in gedeckt)) / strecke / 10
    assert s.anzeige_km == strecke
    toleranz = Decimal("0.00001")
    assert abs(s.anzeige_kwh_100km - wahr) < toleranz
    assert abs(s.vergleich_real_kwh_100km - wahr) < toleranz
    assert abs(s.abweichung_kwh_100km) < toleranz


# --- Ladestopp: aufeinanderfolgende Ladungen auf demselben km-Stand ---


def um(tag, stunde, km, wh, soc, **abw):
    """Ladung mit eigener Uhrzeit und Kennung."""
    angaben = {"id": f"ld-{tag}-{stunde}-{km}", "start": f"{tag}T{stunde}:00+00:00"}
    return l(tag, km, wh, soc, **angaben | abw)


def stopp(*, soc_erste=50, soc_letzte=80, erste=None, zweite=None, danach=True):
    zeilen = [
        um("2030-01-02", "12:00", 10000, 30000, 80),
        um("2030-01-06", "12:00", 10200, 20000, soc_erste, **erste or {}),
        um("2030-01-06", "13:00", 10200, 22000, soc_letzte, **zweite or {}),
    ]
    if danach:
        zeilen.append(um("2030-01-10", "12:00", 10400, 42000, 80))
    return zeilen


def messung(s):
    return (
        [(x.km, x.wh, x.kwh_100km, x.ausgeschlossen) for x in s.segmente],
        s.real_kwh_100km,
        s.min_segment and s.min_segment.kwh_100km,
        s.max_segment and s.max_segment.kwh_100km,
        s.naeherung,
    )


def zwei_mal_21():
    return [(200, 42000, sechs("21"), None)] * 2


def test_p6_ladestopp_zaehlt_wie_eine_ladung():
    k = rechne(stopp(), akku=66000)
    eine = stopp()
    eine[1:3] = [um("2030-01-06", "12:00", 10200, 42000, 80)]
    ohne_stopp = rechne(eine, akku=66000)
    assert messung(k.strom) == messung(ohne_stopp.strom)
    assert messung(k.strom)[:2] == (zwei_mal_21(), sechs("21"))
    # vier Ladungen: 30 + 20 + 22 + 42 kWh
    assert k.strom.preis_je_kwh_cent == sechs(Decimal(4000) / Decimal(114))
    assert "ladung_km_ungueltig" not in codes(k)
    jahr = rechne(stopp(), akku=66000, jahre=True)[2030]
    assert (jahr.geladen_wh, jahr.real_kwh_100km) == (114000, sechs("21"))


def test_p6_liste_zeigt_den_wert_an_der_letzten_ladung_des_halts():
    zeilen = rechne(stopp(), akku=66000, liste=True)
    assert [z.kwh_100km for z in zeilen] == [None, None, sechs("21"), sechs("21")]
    assert zeilen[1].ausgeschlossen == "ladestopp"
    assert zeilen[2].ausgeschlossen is None


@pytest.mark.parametrize(
    "zeilen",
    [
        [
            um("2030-01-02", "12:00", 10000, 30000, 80),
            um("2030-01-06", "12:00", 10200, 14000, 40),
            um("2030-01-06", "13:00", 10200, 14000, 60),
            um("2030-01-06", "14:00", 10200, 14000, 80),
        ],
        [
            um("2030-01-02", "12:00", 10000, 10000, 40),
            um("2030-01-02", "13:00", 10000, 20000, 80),
            um("2030-01-06", "12:00", 10200, 42000, 80),
        ],
        stopp(danach=False),
    ],
    ids=["drei_im_halt", "halt_am_anfang", "halt_am_ende"],
)
def test_p6_lage_des_halts(zeilen):
    s = rechne(zeilen, akku=66000).strom
    assert messung(s)[:2] == ([(200, 42000, sechs("21"), None)], sechs("21"))


@pytest.mark.parametrize("soc_erste", [50, None], ids=["beide", "erste_fehlt"])
@pytest.mark.parametrize("kennungen", [("a", "b"), ("b", "a")])
def test_p6_gleicher_zeitpunkt_ordnet_nach_ladestand(soc_erste, kennungen):
    zeilen = stopp(
        soc_erste=soc_erste,
        erste={"id": kennungen[0]},
        zweite={"id": kennungen[1], "start": "2030-01-06T12:00:00+00:00"},
    )
    s = rechne(zeilen, akku=66000).strom
    assert messung(s)[:2] == (zwei_mal_21(), sechs("21"))


def test_p6_ladestand_fehlt_bei_der_ersten_ladung_des_halts():
    s = rechne(stopp(soc_erste=None), akku=66000).strom
    assert messung(s)[:2] == (zwei_mal_21(), sechs("21"))


@pytest.mark.parametrize("soc_erste", [50, None], ids=["letzte", "alle"])
def test_p6_ohne_ladestand_am_ende_kein_messpunkt(soc_erste):
    s = rechne(stopp(soc_erste=soc_erste, soc_letzte=None), akku=66000).strom
    assert [(x.km, x.wh) for x in s.segmente] == [(400, 84000)]
    assert s.real_kwh_100km == sechs("21")


def test_p6_halt_ueber_den_jahreswechsel():
    zeilen = stopp(danach=False)
    zeilen[1]["start"] = "2030-12-31T12:00:00+00:00"
    zeilen[2]["start"] = "2031-01-01T12:00:00+00:00"
    jahre = rechne(zeilen, akku=66000, jahre=True, heute=date(2031, 3, 1))
    assert (jahre[2030].geladen_wh, jahre[2030].real_kwh_100km) == (50000, None)
    assert (jahre[2031].geladen_wh, jahre[2031].real_kwh_100km) == (22000, sechs("21"))


def test_p6_stichtag_im_halt():
    zeilen = stopp()
    zeilen[2]["start"] = "2030-01-09T12:00:00+00:00"
    stichtag = date(2030, 1, 8)
    bis = rechne(zeilen, akku=66000, stichtag=stichtag).strom
    nur = rechne(zeilen[:2], akku=66000, stichtag=stichtag).strom
    assert messung(bis) == messung(nur)


@pytest.mark.parametrize(
    ("erste", "zweite", "anzeige"),
    [
        ({"anzeige_ab_laden": "20.0"}, {"anzeige_ab_laden": "25.0"}, "20"),
        ({"anzeige_verbrauch": "20.0"}, {"anzeige_verbrauch": "19.0"}, "19"),
        ({"anzeige_verbrauch": "20.0"}, {}, "20"),
    ],
    ids=["ab_laden_der_ersten", "ab_reset_der_letzten", "ab_reset_nur_erste"],
)
def test_p6_bordcomputerwerte_im_halt(erste, zweite, anzeige):
    s = rechne(stopp(erste=erste, zweite=zweite, danach=False), akku=66000).strom
    assert s.anzeige_km == 200
    assert s.anzeige_kwh_100km == sechs(anzeige)
    assert s.vergleich_real_kwh_100km == sechs("21")


def test_p6_zaehler_reset_an_beliebiger_ladung_des_halts():
    zeilen = stopp(erste={"anzeige_reset_km": 10200})
    zeilen[3]["anzeige_verbrauch"] = "20.0"
    s = rechne(zeilen, akku=66000).strom
    assert s.anzeige_km == 200
    assert s.vergleich_real_kwh_100km == sechs("21")


@pytest.mark.parametrize("saat", range(30))
def test_p6_teilen_einer_ladung_aendert_keine_kennzahl(saat):
    zufall = random.Random(saat)
    km, zeilen = 10000, []
    for i in range(zufall.randint(2, 6)):
        soc = zufall.choice([None, 60, 80, 90])
        wh = zufall.randint(20, 60) * 1000
        zeilen.append(um(f"2030-02-{i + 1:02d}", "12:00", km, wh, soc))
        km += zufall.randint(1, 4) * 100
    stelle = zufall.randrange(len(zeilen))
    ganz = zeilen[stelle]
    anteil = zufall.randint(1, ganz["wh_gemessen"] - 1)
    erste = ganz | {
        "id": "teil",
        "wh_gemessen": anteil,
        "betrag_cent": 400,
        "soc_nach": zufall.choice([None, 30]),
    }
    zweite = ganz | {
        "start": ganz["start"].replace("T12", "T13"),
        "wh_gemessen": ganz["wh_gemessen"] - anteil,
        "betrag_cent": ganz["betrag_cent"] - 400,
    }
    geteilt = zeilen[:stelle] + [erste, zweite] + zeilen[stelle + 1 :]
    a, b = rechne(zeilen), rechne(geteilt)
    assert messung(b.strom) == messung(a.strom)
    assert b.strom.preis_je_kwh_cent == a.strom.preis_je_kwh_cent
    assert b.kosten == a.kosten
    assert b.verbrauch == a.verbrauch
    assert codes(b) == codes(a)


# --- Abweichung je Ladung zum Wert „ab Reset“ ---


@pytest.mark.parametrize(
    ("aenderungen", "nummer", "erwartet"),
    [
        ({3: {"anzeige_verbrauch": "16.5"}}, 3, "-1.722222"),
        ({5: {"anzeige_verbrauch": "16.9"}}, 5, "-1.528571"),
        ({5: {"anzeige_verbrauch": "17.0", "anzeige_reset_km": 10450}}, 5, "-1.8"),
        (
            {3: {"anzeige_reset_km": 10200}, 5: {"anzeige_verbrauch": "15.8"}},
            5,
            "-3.2",
        ),
        ({5: {"anzeige_verbrauch": "15.8", "anzeige_reset_km": 10600}}, 5, None),
        ({1: {"anzeige_verbrauch": "16.0"}}, 1, None),
        ({4: {"anzeige_verbrauch": "16.0"}}, 4, None),
        ({}, 5, None),
    ],
    ids=[
        "seit_uebernahme",
        "ladestand_dazwischen_fehlt",
        "reset_an_derselben_ladung",
        "reset_an_frueherer_ladung",
        "kein_teilstueck_seit_reset",
        "erste_ladung",
        "ladestand_am_ende_fehlt",
        "ohne_wert",
    ],
)
def test_p8_abweichung_ab_reset_je_ladung(aenderungen, nummer, erwartet):
    zeilen = referenz()
    for i, werte in aenderungen.items():
        zeilen[i - 1].update(werte)
    zeile = rechne(zeilen, liste=True)[nummer - 1]
    assert zeile.abweichung_ab_reset == (None if erwartet is None else sechs(erwartet))


@pytest.mark.parametrize(("strecke", "erwartet"), [(100, "0.1"), (99, None)])
def test_p8_abweichung_ab_reset_ab_mindeststrecke(strecke, erwartet):
    zeilen = [
        l("2030-03-01", 10000),
        l("2030-03-10", 10000 + strecke, 9900, anzeige_verbrauch="10.0"),
    ]
    zeile = rechne(zeilen, liste=True)[1]
    assert zeile.abweichung_ab_reset == (None if erwartet is None else sechs(erwartet))


def test_p8_abweichung_ab_reset_im_ladestopp():
    zeilen = stopp(zweite={"anzeige_verbrauch": "20.0"}, danach=False)
    liste = rechne(zeilen, akku=66000, liste=True)
    assert [z.abweichung_ab_reset for z in liste] == [None, None, sechs("-1")]
