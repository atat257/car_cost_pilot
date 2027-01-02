"""AP9 Teil A: Excel-Bericht, Inhalt (Pflicht 3) und Abruf (Pflicht 4).

Die Beschriftungen kommen vom Aufrufer. Als Text wird hier der Schlüssel selbst
übergeben, die Blätter werden an ihrer Reihenfolge erkannt. Rechte und
Sicherungspause laufen über die Sammelprüfungen (`hilfen_ws.BEFEHLE`).
"""

from __future__ import annotations

import io
import json
import threading
import zipfile
from datetime import datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import openpyxl
from homeassistant.util import dt as dt_util
from openpyxl.workbook.workbook import Workbook

from .hilfen_demo import besitzbeginn, demo_fixture  # noqa: F401  (Fixture `demo`)
from .hilfen_ws import (
    BESITZ,
    ELEKTRO,
    FAHRZEUG,
    FEHLENDE_ID,
    anlegen,
    excel_texte,
    ladung,
    posten,
    tankung,
    umgebung_fixture,  # noqa: F401  (Fixture `umgebung`)
)

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
AUSGABEN = (
    "behoerde",
    "versicherung",
    "leasing_miete",
    "pflege",
    "wartung",
    "tuning",
    "sonstiges",
    "dienstwagen",
)


async def _vorbereiten(umgebung, fahrzeug_id, profil="admin", texte=None) -> str:
    antwort = await umgebung.ok(
        "excel_vorbereiten",
        profil,
        fahrzeug_id=fahrzeug_id,
        texte=texte or excel_texte(),
    )
    assert set(antwort) == {"url", "gueltig_bis"}
    return antwort["url"]


async def _bericht(umgebung, client, fahrzeug_id, texte=None) -> bytes:
    antwort = await client.get(await _vorbereiten(umgebung, fahrzeug_id, texte=texte))
    assert antwort.status == 200, antwort.status
    return await antwort.read()


def _mappe(inhalt: bytes):
    return openpyxl.load_workbook(io.BytesIO(inhalt))


def _zeilen(blatt) -> list[list]:
    return [list(z) for z in blatt.iter_rows()]


def _datenzeilen(blatt) -> list[list]:
    """Zeilen mit einem Datum: je Beleg eine."""
    return [z for z in _zeilen(blatt) if any(isinstance(c.value, datetime) for c in z)]


def _zahlen(zeile) -> list[float]:
    return [
        c.value
        for c in zeile
        if isinstance(c.value, (int, float)) and not isinstance(c.value, bool)
    ]


def _enthaelt(zeile, wert: float) -> bool:
    return any(abs(z - wert) < 0.006 for z in _zahlen(zeile))


def _zeile_mit(blatt, *werte) -> list | None:
    for zeile in _zeilen(blatt):
        if all(_enthaelt(zeile, w) for w in werte):
            return zeile
    return None


async def _belege(umgebung, fz) -> dict[str, int]:
    def lesen(v):
        def zahl(sql):
            return v.execute(sql, (fz,)).fetchone()[0]

        gebucht = "FROM kostenposten WHERE fahrzeug_id = ? AND status = 'gebucht' "
        gebucht += "AND geloescht_am IS NULL"
        rest = "WHERE fahrzeug_id = ? AND geloescht_am IS NULL"
        positionen = v.execute(f"SELECT positionen {gebucht}", (fz,)).fetchall()
        return {
            "kosten": zahl(f"SELECT COUNT(*) {gebucht}"),
            "positionen": sum(len(json.loads(p[0] or "[]")) for p in positionen),
            "tankungen": zahl(f"SELECT COUNT(*) FROM tankung {rest}"),
            "ladungen": zahl(f"SELECT COUNT(*) FROM ladung {rest}"),
            "wert": zahl(f"SELECT COUNT(*) FROM restwert {rest}"),
        }

    return await umgebung.db(lesen)


def _blaetter(mappe, belege: dict[str, int]) -> dict:
    """Blätter nach Inhalt; Blätter ohne Einträge fehlen."""
    namen = ["uebersicht", "jahre"] + [k for k, n in belege.items() if n]
    assert len(mappe.worksheets) == len(namen), (mappe.sheetnames, belege)
    return dict(zip(namen, mappe.worksheets, strict=True))


# ------------------------------------------------------------------ Pflicht 3
async def test_p3_musterkombi_feste_werte(demo, hass_client):
    umgebung, fahrzeuge = demo
    client = await hass_client(umgebung.token["admin"])
    blatt = _mappe(await _bericht(umgebung, client, fahrzeuge["Musterkombi"]))
    uebersicht = blatt.worksheets[0]
    assert _zeile_mit(uebersicht, 990.00, 967.64), "Versicherung"
    for wert in (3235.40, 5145.61, 10761.65, 37.684806, 5616.04, 63557):
        assert _zeile_mit(uebersicht, wert), wert


async def test_p3_je_demofahrzeug(demo, hass_client):
    umgebung, fahrzeuge = demo
    client = await hass_client(umgebung.token["admin"])
    fehler: list[str] = []
    for name, fz in fahrzeuge.items():
        belege = await _belege(umgebung, fz)
        mappe = _mappe(await _bericht(umgebung, client, fz))
        blaetter = _blaetter(mappe, belege)
        kennzahlen = await umgebung.ok("kennzahlen", fahrzeug_id=fz)
        kosten = kennzahlen["kosten"]
        uebersicht = blaetter["uebersicht"]

        for wert in (
            kosten["gesamt_cent"],
            kosten["gesamt_ohne_wertverlust_cent"],
            kosten["je_monat"]["gesamt"],
            kosten["je_jahr"]["gesamt"],
        ):
            if wert is not None and not _zeile_mit(uebersicht, float(wert) / 100):
                fehler.append(f"{name}: Übersicht ohne {wert} Cent")
        je_km = kosten["je_km"]["gesamt"]
        if je_km is not None and not _zeile_mit(uebersicht, float(je_km)):
            fehler.append(f"{name}: Übersicht ohne {je_km} je 100 km")

        for art in belege:
            if belege[art] and art != "wert":
                zeilen = _datenzeilen(blaetter[art])
                if len(zeilen) != belege[art]:
                    fehler.append(f"{name} {art}: {len(zeilen)} statt {belege[art]}")
        for art, blatt in blaetter.items():
            if art in ("uebersicht", "jahre"):
                continue
            zeilen = _datenzeilen(blatt)
            for spalte in range(blatt.max_column):
                if all(z[spalte].value in (None, "") for z in zeilen):
                    fehler.append(f"{name} {art}: Spalte {spalte + 1} ohne Werte")

        beginn = await besitzbeginn(umgebung, fz)
        zeilen = _datenzeilen(blaetter["kosten"]) if belege["kosten"] else []
        datum = {
            id(z): next(c.value for c in z if isinstance(c.value, datetime))
            for z in zeilen
        }
        texte = {
            id(z): {c.value for c in z if isinstance(c.value, str)} for z in zeilen
        }
        vorher = [z for z in zeilen if datum[id(z)].date().isoformat() < beginn]
        nachher = [z for z in zeilen if z not in vorher]
        if vorher:
            vermerk = set.intersection(*(texte[id(z)] for z in vorher))
            vermerk -= set().union(*(texte[id(z)] for z in nachher))
            if not vermerk:
                fehler.append(f"{name}: kein Vermerk vor Übernahme")

        for kategorie in AUSGABEN:
            werte = kosten["kategorien"].get(kategorie)
            if not werte or not werte["gezahlt_cent"]:
                continue
            zeile = _zeile_mit(
                uebersicht,
                werte["gezahlt_cent"] / 100,
                werte["angerechnet_cent"] / 100,
            )
            if zeile is None:
                fehler.append(f"{name}: Übersicht ohne {kategorie}")
                continue
            label = next(c.value for c in zeile if isinstance(c.value, str))
            summe = sum(
                c.value
                for z in nachher
                if label in texte[id(z)]
                for c in z
                if isinstance(c.value, (int, float)) and "€" in c.number_format
            )
            if abs(summe - werte["gezahlt_cent"] / 100) >= 0.006:
                fehler.append(f"{name} {kategorie}: Summe der Kosten {summe}")
    assert not fehler, "\n".join(fehler)


async def test_p3_einheiten_und_antriebe(demo, hass_client):
    umgebung, fahrzeuge = demo
    client = await hass_client(umgebung.token["admin"])

    async def formate(name, blatt=None):
        mappe = _mappe(await _bericht(umgebung, client, fahrzeuge[name]))
        blaetter = _blaetter(mappe, await _belege(umgebung, fahrzeuge[name]))
        zellen = [c for z in _zeilen(blaetter[blatt or "uebersicht"]) for c in z]
        return blaetter, zellen

    blaetter, zellen = await formate("Erdgaskombi", "tankungen")
    assert any("kg" in c.number_format for c in zellen)
    for zeile in _datenzeilen(blaetter["kosten"]):
        # Beleg- und Zeitraumdaten: alle im eingebauten Datumsformat 14.
        formate_datum = {
            c.number_format for c in zeile if isinstance(c.value, datetime)
        }
        assert formate_datum == {"mm-dd-yy"}

    _, zellen = await formate("Pendlerlimousine")
    assert any("kWh" in c.number_format for c in zellen)
    assert any(
        "L" in c.number_format.replace("kWh", "").replace("General", "") for c in zellen
    )

    blaetter, _ = await formate("Stromer")
    kennzahlen = await umgebung.ok("kennzahlen", fahrzeug_id=fahrzeuge["Stromer"])
    assert kennzahlen["kosten"]["wertverlust"]["wertverlust_cent"] is None
    assert any(
        _enthaelt(zeile, 389.00)
        for blatt in blaetter.values()
        for zeile in _zeilen(blatt)
    )
    assert not any(
        c.value == "wertverlust"
        for zeile in _zeilen(blaetter["uebersicht"])
        for c in zeile
    )


async def test_p3_zeiten_in_der_zeitzone_von_home_assistant(umgebung, hass_client):
    await umgebung.hass.config.async_set_time_zone("Europe/Berlin")
    client = await hass_client(umgebung.token["admin"])
    fz = umgebung.ids["a"]
    werte = tankung(fz, "2025-12-31", 990_000, zeitpunkt="2025-12-31T23:30:00+00:00")
    await umgebung.db(anlegen, "tankung", werte, None)
    mappe = _mappe(await _bericht(umgebung, client, fz))
    assert any(
        c.value == datetime(2026, 1, 1, 0, 30)
        for blatt in mappe.worksheets
        for zeile in _zeilen(blatt)
        for c in zeile
    )


async def test_p3_fremde_texte_werden_nie_zu_formeln(umgebung, hass_client):
    client = await hass_client(umgebung.token["admin"])
    fz = umgebung.ids["a"]
    formeln = ["=1+1", "+1+1", "-1+1", "@SUM(A1)", "\t=2+2", "\x01=3+3"]

    def fuellen(v):
        v.execute(
            "UPDATE fahrzeug SET name=?, hersteller=?, modell=?, kennzeichen=?, "
            "fin=?, kraftstoffsorte_standard=?, notiz=? WHERE id=?",
            (*formeln, "=4+4", fz),
        )
        v.execute(
            "UPDATE tankung SET kraftstoffsorte=?, kommentar=?, tags=? "
            "WHERE fahrzeug_id=?",
            (formeln[0], formeln[5], json.dumps(formeln[:2]), fz),
        )
        positionen = [
            {"bezeichnung": f, "betrag_cent": 1, "material": f} for f in formeln
        ]
        v.execute(
            "UPDATE kostenposten SET bezeichnung=?, unterart=?, durchgefuehrt_von=?, "
            "material=?, bemerkung=?, positionen=? WHERE fahrzeug_id=?",
            (*formeln[:4], formeln[5], json.dumps(positionen), fz),
        )

    await umgebung.db(fuellen)
    texte = {
        k: v if k.startswith("blatt_") else "=9+9\x01" for k, v in excel_texte().items()
    }
    inhalt = await _bericht(umgebung, client, fz, texte=texte)
    mappe = _mappe(inhalt)
    zellen = [c for b in mappe.worksheets for z in _zeilen(b) for c in z]
    assert [c.coordinate for c in zellen if c.data_type == "f"] == []
    werte = {c.value for c in zellen}
    assert {"=1+1", "=9+9"} <= werte
    assert not any("\x01" in w for w in werte if isinstance(w, str))
    with zipfile.ZipFile(io.BytesIO(inhalt)) as archiv:
        for name in archiv.namelist():
            if name.startswith("xl/worksheets/"):
                xml = archiv.read(name)
                assert b"<f>" not in xml and b"<f " not in xml, name


# ------------------------------------------------------------------ Pflicht 4
async def test_p4_abruf_kopfzeilen_und_ablauf(
    umgebung, hass_client, hass_client_no_auth, freezer
):
    ohne_anmeldung = await hass_client_no_auth()
    finanz = await hass_client(umgebung.token["finanz"])
    fz = umgebung.ids["a"]
    url = await _vorbereiten(umgebung, fz, "finanz")
    teile = urlsplit(url)
    assert teile.scheme == teile.netloc == ""
    assert teile.path.startswith("/api/car_cost_pilot/bericht/")
    assert "authSig" in parse_qs(teile.query)
    for _ in range(2):
        antwort = await ohne_anmeldung.get(url)
        assert antwort.status == 200, antwort.status
        assert antwort.headers["Content-Type"] == XLSX
        assert antwort.headers["Cache-Control"] == "no-store"
        assert antwort.headers["Content-Disposition"].startswith("attachment;")
    assert (await ohne_anmeldung.get(teile.path)).status == 401
    freezer.tick(timedelta(seconds=61))
    assert (await ohne_anmeldung.get(url)).status in (401, 404)
    assert (await finanz.get(teile.path)).status == 404


async def test_p4_nur_der_anfordernde_und_nur_der_neueste(umgebung, hass_client):
    admin = await hass_client(umgebung.token["admin"])
    finanz = await hass_client(umgebung.token["finanz"])
    fz = umgebung.ids["a"]
    von_finanz = await _vorbereiten(umgebung, fz, "finanz")
    assert (await admin.get(urlsplit(von_finanz).path)).status == 404
    erster = await _vorbereiten(umgebung, fz)
    zweiter = await _vorbereiten(umgebung, fz)
    assert (await admin.get(erster)).status == 404
    assert (await admin.get(zweiter)).status == 200
    assert (await finanz.get(von_finanz)).status == 200


async def test_p4_integration_entladen(umgebung, hass_client):
    admin = await hass_client(umgebung.token["admin"])
    url = await _vorbereiten(umgebung, umgebung.ids["a"])
    (eintrag,) = umgebung.hass.config_entries.async_entries("car_cost_pilot")
    assert await umgebung.hass.config_entries.async_unload(eintrag.entry_id)
    assert (await admin.get(url)).status == 404


async def test_p4_falsche_texte_und_fahrzeug(umgebung):
    gut = excel_texte()
    blatt, zweites = [k for k in gut if k.startswith("blatt_")][:2]
    text = next(k for k in gut if not k.startswith("blatt_"))
    faelle = {
        "fehlt": {k: v for k, v in gut.items() if k != text},
        "zuviel": gut | {"unbekannt": "x"},
        "leer": gut | {text: ""},
        "61": gut | {text: "a" * 61},
        "zahl": gut | {text: 5},
        "blatt_32": gut | {blatt: "a" * 32},
        "blatt_apostroph_vorn": gut | {blatt: "'a"},
        "blatt_apostroph_hinten": gut | {blatt: "a'"},
        "blatt_doppelt": gut | {blatt: "Gleich", zweites: "GLEICH"},
    } | {f"blatt_{z}": gut | {blatt: f"a{z}b"} for z in "[]:*?/\\"}
    fehler = []
    for fall, texte in faelle.items():
        antwort = await umgebung.ws(
            "admin", "excel_vorbereiten", fahrzeug_id=umgebung.ids["a"], texte=texte
        )
        if antwort["success"] or antwort["error"]["code"] != "invalid_format":
            fehler.append(f"{fall}: {antwort}")
        elif "texte" not in antwort["error"]["message"]:
            fehler.append(f"{fall}: Feld nicht genannt")
    assert not fehler, "\n".join(fehler)
    await umgebung.erwarte(
        "not_found", "excel_vorbereiten", fahrzeug_id=FEHLENDE_ID, texte=gut
    )
    ohne_besitz = await umgebung.db(anlegen, "fahrzeug", FAHRZEUG, None)
    await umgebung.erwarte(
        "ungueltige_daten", "excel_vorbereiten", fahrzeug_id=ohne_besitz, texte=gut
    )


async def test_p4_dateiname_aus_dem_fahrzeugnamen(umgebung, hass_client):
    admin = await hass_client(umgebung.token["admin"])
    fz = umgebung.ids["a"]
    heute = dt_util.now().date().isoformat()
    fehler = []
    for name, soll in (
        ('Über "Öl"\nWagen', "Uber_Ol_Wagen"),
        ("Kombi-2 (blau) Ärger", "Kombi-2_blau_Arger"),
        ("!?/", "fahrzeug"),
    ):
        await umgebung.db(
            lambda v, name=name: v.execute(
                "UPDATE fahrzeug SET name=? WHERE id=?", (name, fz)
            )
        )
        antwort = await admin.get(await _vorbereiten(umgebung, fz))
        kopf = antwort.headers.get("Content-Disposition")
        if kopf != f'attachment; filename="{soll}_{heute}.xlsx"':
            fehler.append(f"{name!r}: {kopf}")
    assert not fehler, "\n".join(fehler)


async def test_p4_datei_entsteht_ausserhalb_von_schleife_und_datenbank(
    umgebung, monkeypatch
):
    threads = []
    speichern = Workbook.save

    def merken(self, ziel):
        threads.append(threading.current_thread())
        speichern(self, ziel)

    monkeypatch.setattr(Workbook, "save", merken)
    await _vorbereiten(umgebung, umgebung.ids["a"])
    datenbank = await umgebung.db(lambda v: threading.current_thread())
    assert len(threads) == 1
    assert threads[0] not in (threading.current_thread(), datenbank)


# ------------------------------------------------------------------ Spalte Hinweis
HINWEISE = ("vor_uebernahme", "noch_nicht")


async def _hybrid(umgebung, **besitz) -> str:
    werte = ELEKTRO | {"antrieb": "phev", "kraftstoffart": "benzin"}
    fz = (await umgebung.ok("fahrzeug_speichern", werte=werte))["id"]
    await umgebung.ok("besitz_speichern", werte=BESITZ | {"fahrzeug_id": fz} | besitz)
    return fz


def _hinweis_je_betrag(blatt, betraege) -> dict:
    """Betrag in Cent -> Hinweis seiner Zeile (None ohne Hinweis)."""
    ergebnis = {}
    for cent in betraege:
        (zeile,) = [z for z in _datenzeilen(blatt) if _enthaelt(z, cent / 100)]
        texte = [c.value for c in zeile if c.value in HINWEISE]
        ergebnis[cent] = texte[0] if texte else None
    return ergebnis


def _hat_spalte_hinweis(blatt) -> bool:
    return any(c.value == "hinweis" for z in _zeilen(blatt) for c in z)


async def test_p2_spalte_hinweis_vor_uebernahme_und_noch_nicht(umgebung, hass_client):
    await umgebung.hass.config.async_set_time_zone("Europe/Berlin")
    client = await hass_client(umgebung.token["admin"])
    heute = dt_util.now().date()
    beginn = heute - timedelta(days=100)
    davor = (beginn - timedelta(days=30)).isoformat()
    morgen = (heute + timedelta(days=1)).isoformat()
    beginn_s, heute_s = beginn.isoformat(), heute.isoformat()
    # 23:30 UTC am Vortag ist in Berlin bereits der Tag der Übernahme.
    nachts = f"{(beginn - timedelta(days=1)).isoformat()}T23:30:00+00:00"
    fz = await _hybrid(umgebung, beginn=beginn_s)
    soll = {
        "kosten": {
            1111: "vor_uebernahme",
            2222: None,
            4444: None,
            8888: "noch_nicht",
        },
        "tankungen": {
            1212: "vor_uebernahme",
            2424: None,
            4848: None,
            9696: "noch_nicht",
        },
        "ladungen": {1313: "vor_uebernahme", 2626: None, 5252: "noch_nicht"},
    }

    def fuellen(v):
        admin = umgebung.benutzer["admin"].id
        # Bewusst nicht in zeitlicher Reihenfolge angelegt.
        for tag, betrag in (
            (morgen, 8888),
            (davor, 1111),
            (heute_s, 4444),
            (beginn_s, 2222),
        ):
            werte = posten(fz, tag, betrag_cent=betrag)
            anlegen(v, "kostenposten", werte, admin)
        for tag, km, betrag, mehr in (
            (morgen, 103000, 9696, {}),
            (davor, 9000, 1212, {}),
            (heute_s, 102000, 4848, {}),
            (beginn_s, 10100, 2424, {"zeitpunkt": nachts}),
        ):
            werte = tankung(fz, tag, km, betrag_cent=betrag, **mehr)
            anlegen(v, "tankung", werte, admin)
        for tag, km, betrag in (
            (morgen, 103100, 5252),
            (davor, 9100, 1313),
            (heute_s, 102100, 2626),
        ):
            werte = ladung(fz, tag, km, betrag_cent=betrag, herkunft="manuell")
            anlegen(v, "ladung", werte, admin)

    await umgebung.db(fuellen)
    mappe = _mappe(await _bericht(umgebung, client, fz))
    blaetter = _blaetter(mappe, await _belege(umgebung, fz))
    kennzahlen = await umgebung.ok("kennzahlen", fahrzeug_id=fz)
    kategorien = kennzahlen["kosten"]["kategorien"]

    for name, kategorie in (
        ("kosten", "wartung"),
        ("tankungen", "tanken"),
        ("ladungen", "laden"),
    ):
        blatt = blaetter[name]
        assert _hat_spalte_hinweis(blatt), name
        ist = _hinweis_je_betrag(blatt, soll[name])
        assert ist == soll[name], name
        ohne = sum(cent for cent, hinweis in ist.items() if hinweis is None)
        assert ohne == kategorien[kategorie]["gezahlt_cent"], name
    for name in ("tankungen", "ladungen"):
        zeiten = [
            next(c.value for c in z if isinstance(c.value, datetime))
            for z in _datenzeilen(blaetter[name])
        ]
        assert zeiten == sorted(zeiten), name


async def test_p2_ohne_hinweise_keine_spalte(umgebung, hass_client):
    """Erstattung nach Ende des Besitzes ist weder vorher noch zukünftig."""
    client = await hass_client(umgebung.token["admin"])
    heute = dt_util.now().date()
    ende = heute - timedelta(days=50)
    fz = await _hybrid(
        umgebung,
        beginn=(heute - timedelta(days=200)).isoformat(),
        ende=ende.isoformat(),
    )

    def fuellen(v):
        admin = umgebung.benutzer["admin"].id
        tag = (ende - timedelta(days=10)).isoformat()
        anlegen(v, "kostenposten", posten(fz, tag), admin)
        erstattung = posten(
            fz,
            (heute - timedelta(days=10)).isoformat(),
            kategorie="einnahme",
            betrag_cent=3333,
        )
        anlegen(v, "kostenposten", erstattung, admin)
        anlegen(v, "tankung", tankung(fz, tag, 12000), admin)

    await umgebung.db(fuellen)
    mappe = _mappe(await _bericht(umgebung, client, fz))
    for blatt in mappe.worksheets:
        assert not _hat_spalte_hinweis(blatt), blatt.title
        assert not any(c.value in HINWEISE for z in _zeilen(blatt) for c in z)


def _nachbarn(mappe, text):
    """Werte rechts und unter jeder Zelle mit dem Text."""
    for blatt in mappe.worksheets:
        for zeile in blatt.iter_rows():
            for zelle in zeile:
                if zelle.value == text:
                    yield blatt.cell(zelle.row + 1, zelle.column).value
                    yield blatt.cell(zelle.row, zelle.column + 1).value


async def test_p1_bericht_mit_und_ohne_tuning(demo, hass_client):
    umgebung, ids = demo
    client = await hass_client(umgebung.token["admin"])
    fz = next(iter(ids.values()))
    # ohne Posten: Spalten ohne Werte fehlen in den Kalenderjahren
    mappe = _mappe(await _bericht(umgebung, client, fz))
    assert not any(c.value == "kat_tuning" for z in mappe.worksheets[1] for c in z)

    werte = posten(fz, "2026-07-02", kategorie="tuning", betrag_cent=12345)
    await umgebung.ok("kostenposten_speichern", werte=werte)
    mappe = _mappe(await _bericht(umgebung, client, fz))
    # Übersicht: Zeile nach Wartung; Kalenderjahre: Spalte nach Wartung
    uebersicht, jahre = (
        [[c.value for c in z] for z in blatt.iter_rows()]
        for blatt in mappe.worksheets[:2]
    )
    nr = next(i for i, z in enumerate(uebersicht) if "kat_wartung" in z)
    assert "kat_tuning" in uebersicht[nr + 1]
    assert _enthaelt(_zeilen(mappe.worksheets[0])[nr + 1], 123.45)
    kopf = next(z for z in jahre if "kat_wartung" in z)
    assert kopf[kopf.index("kat_wartung") + 1] == "kat_tuning"


# ------------------------------------------------- Kilometerstand am Ende (km_ende)
async def test_p16_km_ende_im_bericht(umgebung, hass_client):
    client = await hass_client(umgebung.token["admin"])
    fz = (await umgebung.ok("fahrzeug_speichern", werte=dict(FAHRZEUG)))["id"]
    ende = {"ende": "2025-06-30", "ende_geplant": False, "km_ende": 23_457}
    await umgebung.ok("besitz_speichern", werte=BESITZ | {"fahrzeug_id": fz} | ende)
    mappe = _mappe(await _bericht(umgebung, client, fz))
    # Wert neben oder unter seiner Beschriftung
    treffer = [
        (zelle.offset(0, 1).value, zelle.offset(1, 0).value)
        for blatt in mappe
        for zeile in _zeilen(blatt)
        for zelle in zeile
        if zelle.value == "km_ende"
    ]
    assert any(23_457 in paar for paar in treffer), treffer
