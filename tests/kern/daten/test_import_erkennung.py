"""Import erkennt vorhandene Fahrzeuge und Belege (AK-08, AK-09). Alle Werte sind
erfunden."""

from __future__ import annotations

import logging
import re
from zoneinfo import ZoneInfo

import pytest

from custom_components.car_cost_pilot.kern.daten import (
    export_import,
    papierkorb,
    zugriff,
)

from .hilfen import eintrag, fahrzeug, grundwerte, kontext, rufe

BERLIN = ZoneInfo("Europe/Berlin")
TABELLEN = (
    "fahrzeug",
    "besitz",
    "regel",
    "restwert",
    "tankung",
    "kostenposten",
    "staffel",
    "ladung",
    "bordcomputer",
    "einstellung",
    "berechtigung",
)
WAGEN = {
    "name": "Testwagen Delta",
    "hersteller": "Beispielwerke",
    "modell": "Kombi 3",
    "antrieb": "phev",
    "kraftstoffart": "benzin",
    "akku_netto_wh": 12_000,
}
FIN = "TESTFIN0000000001"
FIN2 = "TESTFIN0000000002"


def kennung(nummer: int) -> str:
    return f"b0000000-0000-4000-8000-{nummer:012d}"


DATEIWAGEN = kennung(1)


def wagenzeile(**abw) -> dict:
    return {"id": DATEIWAGEN} | grundwerte("fahrzeug", **WAGEN | abw)


def zeile(tabelle: str, nummer: int, fz: str = DATEIWAGEN, **abw) -> dict:
    return {"id": kennung(nummer)} | grundwerte(tabelle, fz, **abw)


def datei(fahrzeuge=None, **tabellen) -> dict:
    return {
        "format": "car_cost_pilot",
        "version": 1,
        "schema_version": 4,
        "erstellt": "2030-06-01T10:00:00Z",
        "synthetisch": True,
        "tabellen": {t: [] for t in TABELLEN}
        | {"fahrzeug": fahrzeuge or [wagenzeile()]}
        | tabellen,
    }


def vorschau(db, inhalt) -> dict:
    k = kontext(quelle="import")
    return rufe(db, export_import.vorschau, inhalt, k, BERLIN)


def ausfuehren(db, inhalt) -> dict:
    k = kontext(quelle="import")
    return rufe(db, export_import.ausfuehren, inhalt, k, BERLIN)


def bestand(db, tabelle: str, fz: str | None = None) -> list:
    angaben = {} if fz is None else {"fahrzeug_id": fz}
    return rufe(db, zugriff.auflisten, tabelle, **angaben)


def zahl(bericht: dict, tabelle: str) -> dict:
    return {k: n for k, n in bericht["tabellen"][tabelle].items() if n}


# ----------------------------------------------------------------- Fahrzeug


@pytest.mark.parametrize(
    ("vorhanden", "in_datei", "grund"),
    [
        ({"fin": FIN}, {"fin": FIN, "name": "Anderer Name"}, "fin"),
        (
            {"kennzeichen": "XY-AB 123"},
            {"kennzeichen": "xyab123", "name": "Anderer Name"},
            "kennzeichen",
        ),
        ({}, {}, "name"),
        ({"fin": FIN, "kennzeichen": "XY-AB 1"}, {}, "name"),
        ({"fin": FIN, "kennzeichen": "XY-AB 1"}, {"fin": FIN2}, None),
        ({"kennzeichen": "XY-AB 1"}, {"kennzeichen": "XY-AB 2"}, None),
        ({}, {"modell": "Kombi 4"}, None),
    ],
    ids=[
        "fin",
        "kennzeichen_andere_schreibweise",
        "name",
        "name_ohne_fin_in_datei",
        "andere_fin",
        "anderes_kennzeichen",
        "anderes_modell",
    ],
)
def test_p3_fahrzeug_wird_erkannt(db, vorhanden, in_datei, grund):
    fz = fahrzeug(db, **WAGEN | vorhanden)
    bericht = vorschau(db, datei([wagenzeile(**in_datei)]))
    assert bericht["gueltig"], bericht["meldungen"]
    (wagen,) = bericht["fahrzeuge"]
    assert wagen["id"] == DATEIWAGEN
    if grund is None:
        assert wagen["ziel"] == "neu"
        assert not wagen["grund"]
    else:
        assert (wagen["ziel"], wagen["grund"]) == (fz, grund)
        assert wagen["ziel_name"] == WAGEN["name"]
    assert not wagen["fest"]
    assert {m["id"] for m in wagen["moeglich"]} - {"neu"} == {fz}


def test_p3_fahrzeug_mehrdeutig_ist_konflikt(db):
    beide = {fahrzeug(db, **WAGEN), fahrzeug(db, **WAGEN)}
    bericht = vorschau(db, datei())
    assert not bericht["gueltig"]
    (wagen,) = bericht["fahrzeuge"]
    assert not wagen["ziel"]
    assert {m["id"] for m in wagen["moeglich"]} - {"neu"} == beide


def test_p3_anderer_antrieb_ist_konflikt(db):
    fahrzeug(db, **WAGEN | {"antrieb": "verbrenner", "akku_netto_wh": None}, fin=FIN)
    bericht = vorschau(db, datei([wagenzeile(fin=FIN)]))
    assert not bericht["gueltig"]
    (wagen,) = bericht["fahrzeuge"]
    assert {m["id"] for m in wagen["moeglich"]} - {"neu"} == set()


def test_p3_fahrzeug_im_papierkorb_wird_nicht_erkannt(db):
    fz = fahrzeug(db, **WAGEN, fin=FIN)
    rufe(
        db,
        lambda v: (
            v.execute(
                "UPDATE fahrzeug SET geloescht_am = '2030-01-02T00:00:00Z' WHERE id = ?",
                (fz,),
            ).rowcount
        ),
    )
    bericht = vorschau(db, datei([wagenzeile(fin=FIN)]))
    assert bericht["gueltig"], bericht["meldungen"]
    assert bericht["fahrzeuge"][0]["ziel"] == "neu"


def test_p4_fahrzeug_ueber_kennung_und_ueber_belege_ist_fest(db):
    fz = fahrzeug(db, **WAGEN)
    eigene = datei([wagenzeile() | {"id": fz}])
    (wagen,) = vorschau(db, eigene)["fahrzeuge"]
    assert (wagen["ziel"], wagen["grund"]) == (fz, "id")
    assert wagen["fest"]

    tk = eintrag(db, "tankung", fz)
    belege = datei(
        [wagenzeile(name="Anderer Name")],
        tankung=[zeile("tankung", 2) | {"id": tk}],
    )
    (wagen,) = vorschau(db, belege)["fahrzeuge"]
    assert (wagen["ziel"], wagen["grund"]) == (fz, "belege")
    assert wagen["fest"]


# ------------------------------------------------------------------- Belege

TAG = "2030-03-02T{}:00+01:00"
FAELLE = {
    # (Tabelle, vorhanden, Datei, erwarteter Zähler)
    "tankung_gleich": ("tankung", {}, {}, "erkannt"),
    "tankung_uhrzeit": (
        "tankung",
        {"zeitpunkt": TAG.format("07:41")},
        {"zeitpunkt": TAG.format("12:00")},
        "erkannt",
    ),
    "tankung_tag_ueber_mitternacht_utc": (
        "tankung",
        {"zeitpunkt": TAG.format("00:30")},
        {"zeitpunkt": TAG.format("12:00")},
        "erkannt",
    ),
    "tankung_anderer_tag": (
        "tankung",
        {},
        {"zeitpunkt": TAG.format("12:00")},
        "konflikt",
    ),
    "tankung_anderer_betrag": ("tankung", {}, {"betrag_cent": 9123}, "konflikt"),
    "tankung_andere_menge": ("tankung", {}, {"menge_ml": 46000}, "konflikt"),
    "tankung_anderer_stand": ("tankung", {}, {"km": 1900}, "neu"),
    "tankung_nur_freitext": ("tankung", {}, {"kommentar": "Notiz"}, "erkannt"),
    "ladung_gleich": ("ladung", {}, {}, "erkannt"),
    "ladung_anderer_tag": ("ladung", {}, {"start": TAG.format("18:00")}, "konflikt"),
    "ladung_anderer_betrag": ("ladung", {}, {"betrag_cent": 990}, "konflikt"),
    "ladung_andere_energie": ("ladung", {}, {"wh_gemessen": 31000}, "konflikt"),
    "ladung_zweite_am_selben_stand": (
        "ladung",
        {},
        {"wh_gemessen": 11000, "betrag_cent": 400},
        "neu",
    ),
    "ladung_zwei_kostenlose": (
        "ladung",
        {"betrag_cent": 0},
        {"betrag_cent": 0, "wh_gemessen": 11000},
        "neu",
    ),
    "ladung_ladestand_abweichend": (
        "ladung",
        {"soc_nach": 80},
        {"soc_nach": 90},
        "konflikt",
    ),
    "ladung_ladestand_nur_einseitig": ("ladung", {}, {"soc_nach": 90}, "erkannt"),
    "posten_gleich": ("kostenposten", {}, {}, "erkannt"),
    "posten_andere_bezeichnung": (
        "kostenposten",
        {},
        {"bezeichnung": "Werkstatt"},
        "erkannt",
    ),
    "posten_anderer_betrag": ("kostenposten", {}, {"betrag_cent": 26000}, "konflikt"),
    "posten_gross_klein_anderer_betrag": (
        "kostenposten",
        {},
        {"bezeichnung": "INSPEKTION", "betrag_cent": 26000},
        "konflikt",
    ),
    "posten_anderer_stand": ("kostenposten", {"km": 1500}, {"km": 1600}, "konflikt"),
    "posten_stand_nur_einseitig": ("kostenposten", {}, {"km": 1600}, "erkannt"),
    "posten_anderes_datum": ("kostenposten", {}, {"datum": "2030-04-01"}, "neu"),
    "tankung_teilbetankung": (
        "tankung",
        {"voll": True},
        {"voll": False},
        "konflikt",
    ),
    "tankung_andere_waehrung": (
        "tankung",
        {},
        {"waehrung": "CHF", "original_betrag_cent": 7850},
        "konflikt",
    ),
    "tankung_anderes_land": ("tankung", {"land": "DE"}, {"land": "AT"}, "konflikt"),
    # Beim Laden darf das Land fehlen, beim Tanken steht sonst immer eines.
    "ladung_land_nur_in_datei": ("ladung", {}, {"land": "AT"}, "erkannt"),
    "tankung_land_nur_vorhanden": ("tankung", {"land": "DE"}, {}, "erkannt"),
    "ladung_ladestand_vorher_abweichend": (
        "ladung",
        {"soc_vor": 20},
        {"soc_vor": 30},
        "konflikt",
    ),
    "posten_andere_unterart": (
        "kostenposten",
        {"unterart": "Ölwechsel"},
        {"unterart": "Bremsen"},
        "konflikt",
    ),
    "posten_unterart_nur_vorhanden": (
        "kostenposten",
        {"unterart": "Ölwechsel"},
        {},
        "erkannt",
    ),
    "posten_anderer_zeitraum": (
        "kostenposten",
        {"leistung_von": "2030-01-01", "leistung_bis": "2030-06-30"},
        {"leistung_von": "2030-01-01", "leistung_bis": "2030-12-31"},
        "konflikt",
    ),
    "posten_zeitraum_nur_einseitig": (
        "kostenposten",
        {},
        {"leistung_von": "2030-01-01", "leistung_bis": "2030-12-31"},
        "erkannt",
    ),
    "besitz_gleich": ("besitz", {}, {}, "erkannt"),
    "besitz_anderer_beginn": ("besitz", {}, {"beginn": "2030-02-01"}, "konflikt"),
    "restwert_gleich": ("restwert", {}, {}, "erkannt"),
    "restwert_anderer_wert": ("restwert", {}, {"wert_cent": 1_100_000}, "konflikt"),
    "restwert_anderes_datum": ("restwert", {}, {"datum": "2030-04-01"}, "neu"),
    "regel_gleich": ("regel", {}, {}, "erkannt"),
    "regel_anderer_start": (
        "regel",
        {},
        {"start": "2030-02-01", "betraege": [{"ab": "2030-02-01", "betrag_cent": 5}]},
        "neu",
    ),
    "ladung_anderer_stand": ("ladung", {}, {"km": 1600}, "neu"),
    "ladung_energie_nur_abgerechnet": (
        "ladung",
        {},
        {"wh_gemessen": None, "wh_abgerechnet": 30125},
        "erkannt",
    ),
    "posten_andere_positionsbetraege": (
        "kostenposten",
        {
            "positionen": [
                {"bezeichnung": "Öl", "betrag_cent": 10_000},
                {"bezeichnung": "Filter", "betrag_cent": 15_000},
            ]
        },
        {
            "positionen": [
                {"bezeichnung": "Öl", "betrag_cent": 20_000},
                {"bezeichnung": "Filter", "betrag_cent": 5_000},
            ]
        },
        "konflikt",
    ),
    "besitz_rate_nur_in_datei": (
        "besitz",
        {"art": "dienstwagen", "kaufpreis_cent": None},
        {"art": "dienstwagen", "kaufpreis_cent": None, "rate_cent": 30_000},
        "konflikt",
    ),
}


@pytest.mark.parametrize("fall", list(FAELLE))
def test_p3_beleg_wird_erkannt_konflikt_oder_neu(db, fall):
    tabelle, vorhanden, in_datei, erwartet = FAELLE[fall]
    fz = fahrzeug(db, **WAGEN)
    eintrag(db, tabelle, fz, **vorhanden)
    vorher = bestand(db, tabelle, fz)
    inhalt = datei(**{tabelle: [zeile(tabelle, 2, **in_datei)]})
    bericht = vorschau(db, inhalt)
    assert zahl(bericht, tabelle) == {erwartet: 1}, bericht["meldungen"]
    assert bericht["gueltig"] is (erwartet != "konflikt")
    assert [e["tabelle"] for e in bericht["erkannte"] if e["tabelle"] == tabelle] == (
        [tabelle] if erwartet == "erkannt" else []
    )
    if erwartet == "konflikt":
        (meldung,) = bericht["meldungen"]
        assert (meldung["tabelle"], meldung["grund"]) == (tabelle, "aehnlich")
        assert "zeile" in meldung and meldung["abweichungen"]
    else:
        ausfuehren(db, inhalt)
        nachher = bestand(db, tabelle, fz)
        assert len(nachher) == len(vorher) + (erwartet == "neu")
        assert all(alt in nachher for alt in vorher)


def test_p3_konflikt_nennt_beide_werte_und_spielt_nichts_ein(db, caplog):
    caplog.set_level(logging.DEBUG)
    fz = fahrzeug(db, **WAGEN)
    eintrag(db, "tankung", fz, km=1537)
    inhalt = datei(
        tankung=[zeile("tankung", 2, km=1537, betrag_cent=9177)],
        kostenposten=[zeile("kostenposten", 3)],
    )
    bericht = vorschau(db, inhalt)
    (meldung,) = bericht["meldungen"]
    text = str(meldung["abweichungen"])
    assert "8123" in text and "9177" in text
    assert "1537" in str(meldung) and "2030-03-01" in str(meldung)
    with pytest.raises(export_import.UngueltigeDaten):
        ausfuehren(db, inhalt)
    assert bestand(db, "kostenposten", fz) == []
    assert len(bestand(db, "tankung", fz)) == 1
    assert len(bestand(db, "fahrzeug")) == 1
    assert "9177" not in caplog.text and "8123" not in caplog.text


@pytest.mark.parametrize("vorhanden", [0, 1, 2])
def test_p3_jeder_vorhandene_eintrag_deckt_eine_zeile(db, vorhanden):
    fz = fahrzeug(db, **WAGEN)
    for _ in range(vorhanden):
        eintrag(db, "kostenposten", fz)
    inhalt = datei(
        kostenposten=[zeile("kostenposten", 2), zeile("kostenposten", 3)],
    )
    bericht = vorschau(db, inhalt)
    zaehler = bericht["tabellen"]["kostenposten"]
    assert (zaehler["erkannt"], zaehler["neu"]) == (vorhanden, 2 - vorhanden)
    ausfuehren(db, inhalt)
    assert len(bestand(db, "kostenposten", fz)) == 2


def test_p3_genaue_treffer_vor_konflikten(db):
    fz = fahrzeug(db, **WAGEN)
    eintrag(db, "tankung", fz)
    inhalt = datei(
        tankung=[
            zeile("tankung", 2, zeitpunkt=TAG.format("12:00")),
            zeile("tankung", 3),
        ]
    )
    bericht = vorschau(db, inhalt)
    assert bericht["gueltig"], bericht["meldungen"]
    assert zahl(bericht, "tankung") == {"erkannt": 1, "neu": 1}


def test_p3_zweiter_import_derselben_datei_legt_nichts_an(db):
    fz = fahrzeug(db, **WAGEN)
    regel = eintrag(db, "regel", fz)
    inhalt = datei(
        regel=[zeile("regel", 2)],
        tankung=[zeile("tankung", 3, kommentar="aus der Datei")],
        kostenposten=[zeile("kostenposten", 4, regel_id=kennung(2))],
    )
    probe = vorschau(db, inhalt)
    ergebnis = ausfuehren(db, inhalt)
    assert ergebnis == probe["tabellen"]
    (posten,) = bestand(db, "kostenposten", fz)
    assert posten["regel_id"] == regel

    stand = {t: bestand(db, t) for t in ("fahrzeug", "regel", "tankung")}
    zweiter = vorschau(db, inhalt)
    assert zweiter["gueltig"], zweiter["meldungen"]
    assert not any(z["neu"] for z in zweiter["tabellen"].values())
    ausfuehren(db, inhalt)
    assert {t: bestand(db, t) for t in stand} == stand
    assert len(bestand(db, "kostenposten", fz)) == 1


def test_p3_datei_nach_loeschen_des_fahrzeugs_erneut_pruefen(db):
    """N2: Die Belege der Datei gehören zu einem Fahrzeug im Papierkorb. Es kommt
    ein Prüfbericht, und was er als gültig nennt, lässt sich auch einspielen."""
    fz = fahrzeug(db, **WAGEN)
    inhalt = datei(tankung=[zeile("tankung", 3)])
    ausfuehren(db, inhalt)
    assert len(bestand(db, "tankung", fz)) == 1
    rufe(db, papierkorb.loeschen, "fahrzeug", fz, kontext())

    bericht = vorschau(db, inhalt)
    assert [w["id"] for w in bericht["fahrzeuge"]] == [DATEIWAGEN]
    assert bericht["fahrzeuge"][0]["ziel"] != fz
    if bericht["gueltig"]:
        ausfuehren(db, inhalt)
    else:
        assert bericht["meldungen"]
        with pytest.raises(export_import.UngueltigeDaten):
            ausfuehren(db, inhalt)


def test_p3_pruefbericht_nennt_hoechstens_hundert_erkannte(db):
    fz = fahrzeug(db, **WAGEN)
    for nummer in range(101):
        eintrag(db, "kostenposten", fz, betrag_cent=1000 + nummer)
    inhalt = datei(
        kostenposten=[
            zeile("kostenposten", 10 + n, betrag_cent=1000 + n) for n in range(101)
        ]
    )
    bericht = vorschau(db, inhalt)
    assert bericht["tabellen"]["kostenposten"]["erkannt"] == 101
    assert len(bericht["erkannte"]) == 100
    assert all({"tabelle", "zeile"} <= set(e) for e in bericht["erkannte"])


@pytest.mark.parametrize("schluessel", ["bezeichnung", "material"])
def test_p3_freitext_der_positionen_ist_nur_ein_hinweis(db, schluessel):
    position = {"bezeichnung": "Öl", "material": "Sorte A", "betrag_cent": 25_000}
    fz = fahrzeug(db, **WAGEN)
    eintrag(db, "kostenposten", fz, positionen=[position])
    anders = position | {schluessel: "anderer Text"}
    bericht = vorschau(
        db, datei(kostenposten=[zeile("kostenposten", 2, positionen=[anders])])
    )
    assert bericht["gueltig"], bericht["meldungen"]
    assert zahl(bericht, "kostenposten") == {"erkannt": 1}
    assert [h["grund"] for h in bericht["hinweise"]] == ["freitext"]


def test_p3_notiz_des_fahrzeugs_ist_nur_ein_hinweis(db):
    fz = fahrzeug(db, **WAGEN, notiz="steht in der Garage")
    inhalt = datei([wagenzeile(notiz="Winterreifen im Keller")])
    bericht = vorschau(db, inhalt)
    assert bericht["gueltig"], bericht["meldungen"]
    assert zahl(bericht, "fahrzeug") == {"erkannt": 1}
    assert [(h["tabelle"], h["grund"]) for h in bericht["hinweise"]] == [
        ("fahrzeug", "freitext")
    ]
    ausfuehren(db, inhalt)
    (wagen,) = bestand(db, "fahrzeug")
    assert wagen["id"] == fz and wagen["notiz"] == "steht in der Garage"


@pytest.mark.parametrize(
    ("tabelle", "abweichung"),
    [
        ("tankung", {"zeitpunkt": "kein Datum"}),
        ("tankung", {"spalte_unbekannt": 1}),
    ],
    ids=["zeitpunkt_unlesbar", "unbekannte_spalte"],
)
def test_p3_ungueltige_zeile_zum_vorhandenen_fahrzeug(db, tabelle, abweichung):
    fz = fahrzeug(db, **WAGEN)
    eintrag(db, tabelle, fz)
    vorher = bestand(db, tabelle, fz)
    bericht = vorschau(db, datei(**{tabelle: [zeile(tabelle, 2, **abweichung)]}))
    assert not bericht["gueltig"]
    assert bestand(db, tabelle, fz) == vorher


def test_p3_fehlender_wert_ist_kein_konflikt(db):
    """Gleicher Stand, ohne Betrag: nichts widerspricht, die Zeile ist nur ungültig."""
    fz = fahrzeug(db, **WAGEN)
    eintrag(db, "tankung", fz)
    bericht = vorschau(db, datei(tankung=[zeile("tankung", 2, betrag_cent=None)]))
    assert not bericht["gueltig"]
    assert zahl(bericht, "tankung") == {"fehler": 1}, bericht["meldungen"]
    assert [m["grund"] for m in bericht["meldungen"]] == ["zeile"]


def test_p3_fahrzeugzeile_ohne_kennung_ist_ungueltig(db):
    fahrzeug(db, **WAGEN)
    ohne = {k: w for k, w in wagenzeile().items() if k != "id"}
    bericht = vorschau(db, datei([ohne]))
    assert not bericht["gueltig"]


def test_p4_zwei_fahrzeuge_der_datei_mit_demselben_treffer(db):
    fahrzeug(db, **WAGEN)
    zweites = wagenzeile() | {"id": kennung(50)}
    bericht = vorschau(db, datei([wagenzeile(), zweites]))
    assert not bericht["gueltig"]
    assert [w["ziel"] for w in bericht["fahrzeuge"]] == ["", ""]


def test_n4_doppelte_fahrzeugzeilen_lesen_die_belege_nicht_erneut(db):
    """Dieselbe neue Fahrzeug-ID steht auf vielen Zeilen: Die Zahl der Lesezugriffe
    auf die Belege hängt nicht davon ab, wie oft."""
    fz = fahrzeug(db, **WAGEN)
    vorhanden = eintrag(db, "tankung", fz)
    belege = {
        "tankung": [
            zeile("tankung", 2) | {"id": vorhanden},
            zeile("tankung", 3, km=1900),
        ],
        "kostenposten": [zeile("kostenposten", 4)],
    }
    muster = re.compile(
        r"\bFROM\s+\W?(besitz|regel|restwert|tankung|kostenposten|ladung|bordcomputer)\b",
        re.IGNORECASE,
    )

    def gemessen(zeilen: int) -> tuple[dict, int]:
        anweisungen: list[str] = []
        inhalt = datei([wagenzeile() for _ in range(zeilen)], **belege)

        def lauf(v):
            v.set_trace_callback(anweisungen.append)
            try:
                k = kontext(quelle="import")
                return export_import.vorschau(v, inhalt, k, BERLIN)
            finally:
                v.set_trace_callback(None)

        bericht = rufe(db, lauf)
        return bericht, sum(bool(muster.search(a)) for a in anweisungen)

    wenige, gelesen_wenige = gemessen(2)
    viele, gelesen_viele = gemessen(20)

    for bericht, zeilen in ((wenige, 2), (viele, 20)):
        assert not bericht["gueltig"]
        assert (
            bericht["fahrzeuge"]
            == [
                {
                    "id": DATEIWAGEN,
                    "name": WAGEN["name"],
                    "ziel": "",
                    "ziel_name": None,
                    "grund": "",
                    "moeglich": [{"id": fz, "name": WAGEN["name"]}],
                    "fest": True,
                }
            ]
            * zeilen
        )
    assert gelesen_wenige > 0
    assert gelesen_viele == gelesen_wenige


def test_p4_zielwahl_fuer_fahrzeug_ausserhalb_der_datei(db):
    k = kontext(quelle="import")
    with pytest.raises(export_import.UngueltigeDaten):
        rufe(db, export_import.vorschau, datei(), k, BERLIN, {kennung(99): "neu"})


# ------------------------------------------------------------- Dezimaltexte

FREMD = {"waehrung": "CHF", "original_betrag_cent": 7850, "kurs_eur": "1.05"}
# Alle als Dezimaltext gespeicherten Spalten der wiedererkannten Belege
DEZIMALFELDER = [
    ("tankung", "anzeige_verbrauch", {}),
    ("tankung", "kurs_eur", FREMD),
    ("ladung", "anzeige_verbrauch", {}),
    ("ladung", "anzeige_ab_laden", {}),
    ("ladung", "kurs_eur", FREMD),
    ("besitz", "zinssatz", {}),
    ("besitz", "satz_mehr_eur_km", {}),
    ("besitz", "satz_minder_eur_km", {}),
]
dezimalfelder = pytest.mark.parametrize(
    ("tabelle", "spalte", "weitere"),
    DEZIMALFELDER,
    ids=[f"{t}_{s}" for t, s, _ in DEZIMALFELDER],
)


def mit_dezimalwert(db, tabelle, spalte, weitere, wert) -> str:
    fz = fahrzeug(db, **WAGEN)
    eintrag(db, tabelle, fz, **weitere | {spalte: wert})
    return fz


def dezimaldatei(tabelle, spalte, weitere, wert) -> dict:
    return datei(**{tabelle: [zeile(tabelle, 2, **weitere | {spalte: wert})]})


@dezimalfelder
@pytest.mark.parametrize(
    ("vorhanden", "in_datei"),
    [("8.1", "8.10"), ("8.10", "8.1")],
    ids=["null_in_datei", "null_vorhanden"],
)
def test_gleiche_zahl_in_anderer_schreibweise_ist_erkannt(
    db, tabelle, spalte, weitere, vorhanden, in_datei
):
    fz = mit_dezimalwert(db, tabelle, spalte, weitere, vorhanden)
    vorher = bestand(db, tabelle, fz)
    inhalt = dezimaldatei(tabelle, spalte, weitere, in_datei)
    bericht = vorschau(db, inhalt)
    assert bericht["gueltig"], bericht["meldungen"]
    assert zahl(bericht, tabelle) == {"erkannt": 1}
    assert bericht["meldungen"] == []
    assert bericht["hinweise"] == []
    ausfuehren(db, inhalt)
    assert bestand(db, tabelle, fz) == vorher


@dezimalfelder
def test_andere_zahl_ist_konflikt_mit_beiden_werten(db, tabelle, spalte, weitere):
    mit_dezimalwert(db, tabelle, spalte, weitere, "8.1")
    bericht = vorschau(db, dezimaldatei(tabelle, spalte, weitere, "8.2"))
    assert not bericht["gueltig"]
    assert zahl(bericht, tabelle) == {"konflikt": 1}
    (meldung,) = bericht["meldungen"]
    assert meldung["abweichungen"] == [
        {"feld": spalte, "vorhanden": "8.1", "datei": "8.2"}
    ]


@dezimalfelder
def test_unlesbarer_dezimalwert_der_datei_bricht_nicht_ab(db, tabelle, spalte, weitere):
    fz = mit_dezimalwert(db, tabelle, spalte, weitere, "8.1")
    vorher = bestand(db, tabelle, fz)
    for wert in ("acht", "8,1", "NaN", "sNaN", "Infinity", ["8.1"], {"wert": "8.1"}):
        inhalt = dezimaldatei(tabelle, spalte, weitere, wert)
        bericht = vorschau(db, inhalt)
        assert not bericht["gueltig"], wert
        assert bericht["meldungen"], wert
        with pytest.raises(export_import.UngueltigeDaten):
            ausfuehren(db, inhalt)
        assert bestand(db, tabelle, fz) == vorher, wert


# ------------------------------------ AP11 P5: Beleg ohne Fahrzeug in der Datei
BELEGTABELLEN = (
    "besitz",
    "regel",
    "restwert",
    "tankung",
    "kostenposten",
    "ladung",
    "bordcomputer",
)
FEHLT_TEXT = "Das Fahrzeug zu diesem Eintrag fehlt in der Datei."
ALLE_BELEGE = (*BELEGTABELLEN, "fahrzeug")


def mit_fremdem_beleg(tabelle: str, fremd: dict) -> dict:
    """Ein gültiger Kostenposten zum Fahrzeug der Datei und dazu die Zeile `fremd`."""
    tabellen = {"kostenposten": [zeile("kostenposten", 50)]}
    tabellen[tabelle] = tabellen.get(tabelle, []) + [fremd]
    return datei(**tabellen)


def abgelehnt_ohne_aenderung(db, inhalt) -> None:
    vorher = {t: bestand(db, t) for t in ALLE_BELEGE}
    with pytest.raises(export_import.UngueltigeDaten):
        ausfuehren(db, inhalt)
    assert {t: bestand(db, t) for t in ALLE_BELEGE} == vorher


@pytest.mark.parametrize("in_datenbank", [True, False], ids=["vorhanden", "unbekannt"])
@pytest.mark.parametrize("tabelle", BELEGTABELLEN)
def test_p5_beleg_ohne_fahrzeug_in_der_datei(db, caplog, tabelle, in_datenbank):
    caplog.set_level(logging.DEBUG)
    fz = fahrzeug(db, **WAGEN | {"name": "Bestandswagen"}) if in_datenbank else None
    fz = fz or kennung(900)
    inhalt = mit_fremdem_beleg(tabelle, zeile(tabelle, 60, fz))
    bericht = vorschau(db, inhalt)
    assert bericht["gueltig"] is False
    assert zahl(bericht, tabelle)["fehler"] == 1
    assert [
        (m["grund"], m["text"]) for m in bericht["meldungen"] if m["tabelle"] == tabelle
    ] == [("fahrzeug_fehlt", FEHLT_TEXT)]
    abgelehnt_ohne_aenderung(db, inhalt)
    assert fz not in caplog.text
    assert kennung(60) not in caplog.text


def test_p5_gleicher_eintrag_im_bestand_gilt_nicht_als_erkannt(db):
    fz = fahrzeug(db, **WAGEN | {"name": "Bestandswagen"})
    nummer = eintrag(db, "tankung", fz)
    inhalt = datei(tankung=[{"id": nummer} | grundwerte("tankung", fz)])
    bericht = vorschau(db, inhalt)
    assert bericht["gueltig"] is False
    assert zahl(bericht, "tankung") == {"fehler": 1}
    assert [m["grund"] for m in bericht["meldungen"]] == ["fahrzeug_fehlt"]
    abgelehnt_ohne_aenderung(db, inhalt)


@pytest.mark.parametrize(
    "wert",
    [..., None, 5, ["x"], {"a": 1}],
    ids=["fehlt", "null", "zahl", "liste", "objekt"],
)
def test_p5_fahrzeug_id_fehlt_oder_falscher_typ(db, wert):
    fremd = zeile("tankung", 60)
    if wert is ...:
        del fremd["fahrzeug_id"]
    else:
        fremd["fahrzeug_id"] = wert
    inhalt = mit_fremdem_beleg("tankung", fremd)
    try:
        assert vorschau(db, inhalt)["gueltig"] is False
    except export_import.UngueltigeDaten:
        pass
    abgelehnt_ohne_aenderung(db, inhalt)
