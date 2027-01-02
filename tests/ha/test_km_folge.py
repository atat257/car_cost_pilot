"""AP8c A1: Kilometerfolge in den Schreibbefehlen und Befehl `km_rahmen`.

Alle Werte sind erfunden.
"""

from __future__ import annotations

import pytest

from custom_components.car_cost_pilot.kern.daten import papierkorb

from .hilfen_ap05 import datei, fahrzeugzeile, hochladen, kennung
from .hilfen_ha import kontext
from .hilfen_ws import (
    BESITZ,
    ELEKTRO,
    FAHRZEUG,
    FEHLENDE_ID,
    Abweichungen,
    Umgebung,
    anlegen,
    ergebnis,
    ladung,
    posten,
    tankung,
    umgebung_fixture,  # noqa: F401  (Fixture `umgebung`)
)

WAGEN = ELEKTRO | {"antrieb": "phev", "kraftstoffart": "diesel"}
ABGELEHNT = ("invalid_format", "ungueltige_daten")


async def _wagen(umgebung, *staende: tuple[str, int]) -> str:
    """Fahrzeug mit Übernahme (10.01.2025, 10.000 km) und Tankungen."""
    fz = (await umgebung.ok("fahrzeug_speichern", werte=dict(WAGEN)))["id"]
    await umgebung.ok("besitz_speichern", werte=BESITZ | {"fahrzeug_id": fz})
    for tag, km in staende:
        await umgebung.ok("tankung_speichern", werte=tankung(fz, tag, km))
    return fz


def _neu(befehl: str, fz: str, tag: str, km: int) -> dict:
    if befehl == "adblue_speichern":
        return {
            "fahrzeug_id": fz,
            "zeitpunkt": f"{tag}T12:00:00+01:00",
            "km": km,
            "menge_ml": 10_000,
            "betrag_cent": 1_500,
        }
    if befehl == "tankung_speichern":
        return {"werte": tankung(fz, tag, km)}
    if befehl == "ladung_speichern":
        return {"werte": ladung(fz, tag, km)}
    return {"werte": posten(fz, tag, km=km)}


async def _abgelehnt(umgebung, a, name, befehl, profil="admin", **daten):
    """Abgelehnt mit `km_folge`, ohne jede Änderung an der Datenbank."""
    vorher = await umgebung.dump()
    antwort = await umgebung.ws(profil, befehl, **daten)
    a.pruefe(name, profil, "ungueltige_daten", ergebnis(antwort))
    if not antwort["success"]:
        a.pruefe(name, profil, True, "km_folge" in antwort["error"]["message"])
    a.pruefe(f"{name}: unverändert", profil, True, await umgebung.dump() == vorher)


async def _angenommen(umgebung, a, name, befehl, profil="admin", **daten):
    a.pruefe(name, profil, "ok", ergebnis(await umgebung.ws(profil, befehl, **daten)))


async def test_p2_je_befehl_angenommen_und_abgelehnt(umgebung):
    a = Abweichungen()
    fz = await _wagen(umgebung, ("2025-03-01", 12_000), ("2025-05-01", 14_000))
    for befehl, tag in (
        ("tankung_speichern", "2025-04-01"),
        ("ladung_speichern", "2025-04-05"),
        ("kostenposten_speichern", "2025-04-10"),
        ("adblue_speichern", "2025-04-15"),
    ):
        for km in (11_999, 14_001):
            daten = _neu(befehl, fz, tag, km)
            await _abgelehnt(umgebung, a, f"{befehl} {km}", befehl, **daten)
        daten = _neu(befehl, fz, tag, 12_000)
        await _angenommen(umgebung, a, f"{befehl} 12000", befehl, **daten)
    daten = _neu("tankung_speichern", fz, "2025-04-20", 14_000)
    await _angenommen(umgebung, a, "obere Grenze", "tankung_speichern", **daten)
    a.melden()


ARTEN = (
    ("tankung", "tankung_speichern", tankung, "kommentar"),
    ("ladung", "ladung_speichern", ladung, "kommentar"),
    ("kostenposten", "kostenposten_speichern", None, "bemerkung"),
)


async def test_p2_aendern_prueft_nur_geaenderten_stand_tag_und_fahrzeug(umgebung):
    a = Abweichungen()
    admin = umgebung.benutzer["admin"].id
    staende = (("2025-03-01", 12_000), ("2025-05-01", 14_000))
    for tabelle, befehl, bauen, text in ARTEN:
        # Alter, unpassender Eintrag (Tippfehler), an der Prüfung vorbei angelegt
        fz = await _wagen(umgebung, *staende)
        werte = (
            bauen(fz, "2025-04-01", 90_000)
            if bauen
            else posten(fz, "2025-04-01", km=90_000)
        )
        if tabelle == "ladung":
            werte["herkunft"] = "manuell"
        alt = await umgebung.db(anlegen, tabelle, werte, admin)
        spaeter = tankung(fz, "2025-06-01", 14_500)
        await _abgelehnt(
            umgebung,
            a,
            f"{tabelle}: Tippfehler sperrt",
            "tankung_speichern",
            werte=spaeter,
        )
        for name, neu in (
            ("nur Text", {text: "Nachtrag"}),
            ("Stand unverändert gesendet", {text: "Zweiter", "km": 90_000}),
        ):
            await _angenommen(
                umgebung,
                a,
                f"{tabelle}: {name}",
                befehl,
                eintrag_id=alt,
                werte=neu,
            )
        await _abgelehnt(
            umgebung,
            a,
            f"{tabelle}: weiter falsch",
            befehl,
            eintrag_id=alt,
            werte={"km": 91_000},
        )
        await _angenommen(
            umgebung,
            a,
            f"{tabelle}: Korrektur",
            befehl,
            eintrag_id=alt,
            werte={"km": 13_000},
        )
        await _angenommen(
            umgebung,
            a,
            f"{tabelle}: danach frei",
            "tankung_speichern",
            werte=spaeter,
        )
        # Verschieben auf einen Tag, zu dem der Stand nicht passt
        spalte = {"tankung": "zeitpunkt", "ladung": "start"}.get(tabelle, "datum")
        neuer_tag = "2025-07-01" if spalte == "datum" else "2025-07-01T12:00:00+02:00"
        await _abgelehnt(
            umgebung,
            a,
            f"{tabelle}: Datum geändert",
            befehl,
            eintrag_id=alt,
            werte={spalte: neuer_tag},
        )
        # Umhängen auf ein Fahrzeug mit anderer Folge
        anderes = await _wagen(umgebung, ("2025-03-01", 20_000))
        await _abgelehnt(
            umgebung,
            a,
            f"{tabelle}: Fahrzeug geändert",
            befehl,
            eintrag_id=alt,
            werte={"fahrzeug_id": anderes},
        )

    # Ohne Kilometerstand keine Prüfung
    fz = await _wagen(umgebung, *staende)
    await _angenommen(
        umgebung,
        a,
        "Posten ohne Stand",
        "kostenposten_speichern",
        werte=posten(fz, "2025-04-01"),
    )
    # 31.03. 23:30 UTC ist in der Zeitzone von Home Assistant der 01.04.
    await _angenommen(
        umgebung,
        a,
        "Tankung nachts",
        "tankung_speichern",
        werte=tankung(fz, "2025-04-01", 13_000, zeitpunkt="2025-03-31T23:30:00+00:00"),
    )
    await _angenommen(
        umgebung,
        a,
        "Posten am selben Ortstag",
        "kostenposten_speichern",
        werte=posten(fz, "2025-04-01", km=12_500),
    )
    a.melden()


async def test_p2_wiederherstellen_und_besitz_pruefen_nicht(umgebung):
    fz = await _wagen(umgebung, ("2025-03-01", 12_000))
    alt = await umgebung.ok(
        "tankung_speichern", werte=tankung(fz, "2025-04-01", 13_000)
    )
    await umgebung.db(papierkorb.loeschen, "tankung", alt["id"], kontext())
    await umgebung.ok("tankung_speichern", werte=tankung(fz, "2025-04-10", 12_500))
    await umgebung.ok(
        "papierkorb_wiederherstellen", tabelle="tankung", eintrag_id=alt["id"]
    )
    assert (await umgebung.lesen("tankung", alt["id"]))["geloescht_am"] is None

    # Die Übernahme liegt danach über den vorhandenen Belegen
    fahrzeug = (await umgebung.ok("fahrzeug_speichern", werte=dict(WAGEN)))["id"]
    besitz = await umgebung.ok(
        "besitz_speichern", werte=BESITZ | {"fahrzeug_id": fahrzeug}
    )
    await umgebung.ok(
        "tankung_speichern", werte=tankung(fahrzeug, "2025-03-01", 12_000)
    )
    await umgebung.ok(
        "besitz_speichern", eintrag_id=besitz["id"], werte={"km_beginn": 13_000}
    )
    assert (await umgebung.lesen("besitz", besitz["id"]))["km_beginn"] == 13_000


@pytest.fixture(name="leer")
async def leer_fixture(hass, hass_ws_client, hass_client):
    umgebung = await Umgebung(hass, hass_ws_client).aufbauen(daten=False)
    client = await hass_client(umgebung.token["admin"])
    yield umgebung, client
    await umgebung.schliessen()


async def test_p2_import_prueft_nicht(leer):
    umgebung, client = leer
    fz = fahrzeugzeile(1)
    inhalt = datei(
        {
            "fahrzeug": [fz],
            "tankung": [
                {"id": kennung(2)} | tankung(fz["id"], "2025-03-01", 30_000),
                {"id": kennung(3)} | tankung(fz["id"], "2025-04-01", 20_000),
            ],
        }
    )
    status, koerper = await hochladen(client, inhalt)
    assert status == 200, koerper
    await umgebung.ok("import_ausfuehren", import_id=koerper["import_id"])
    assert len((await umgebung.dump())["tankung"]) == 2


async def test_p2_fremde_kostenposten_bleiben_verborgen(umgebung):
    a = Abweichungen()
    fz = await _wagen(umgebung, ("2025-03-01", 12_000))
    await umgebung.ok(
        "kostenposten_speichern", werte=posten(fz, "2025-03-15", km=20_000)
    )
    tanken = {"werte": tankung(fz, "2025-04-01", 13_000)}
    fremd = {"km": 20_000, "datum": "2025-03-15", "art": "kostenposten"}
    eigen_tankung = {"km": 12_000, "datum": "2025-03-01", "art": "tankung"}
    # warnung_ab: mehr als das Fünffache der bisherigen Fahrleistung
    # (10.000 km in 65 Tagen) seit dem sichtbaren unteren Stand
    for profil, unten, warnung_ab in (
        ("admin", fremd, 33_077),
        ("finanz", fremd, 33_077),
        ("beide", fremd, 33_077),
        ("erfassen", eigen_tankung, 35_847),
    ):
        antwort = await umgebung.ok(
            "km_rahmen", profil, fahrzeug_id=fz, zeit="2025-04-01"
        )
        erwartet = {"unten": unten, "oben": None, "warnung_ab": warnung_ab}
        a.pruefe("km_rahmen", profil, erwartet, antwort)
    for profil in ("admin", "beide"):
        await _abgelehnt(
            umgebung, a, "unter fremdem Posten", "tankung_speichern", profil, **tanken
        )
    await _angenommen(
        umgebung,
        a,
        "unter fremdem Posten",
        "tankung_speichern",
        "erfassen",
        **tanken,
    )
    # Ein eigener Posten zählt auch ohne Finanzdetails
    await _angenommen(
        umgebung,
        a,
        "eigener Posten",
        "kostenposten_speichern",
        "erfassen",
        werte=posten(fz, "2025-04-10", km=30_000),
    )
    antwort = await umgebung.ok(
        "km_rahmen", "erfassen", fahrzeug_id=fz, zeit="2025-04-15"
    )
    eigen = {"km": 30_000, "datum": "2025-04-10", "art": "kostenposten"}
    a.pruefe("km_rahmen eigener Posten", "erfassen", eigen, antwort["unten"])
    await _abgelehnt(
        umgebung,
        a,
        "unter eigenem Posten",
        "tankung_speichern",
        "erfassen",
        werte=tankung(fz, "2025-04-15", 29_000),
    )
    a.melden()


async def test_p2_km_rahmen_antwort_und_ablehnungen(umgebung):
    a = Abweichungen()
    fz = await _wagen(umgebung, ("2025-03-01", 12_000))
    (tanke,) = (await umgebung.ok("tankungen", fahrzeug_id=fz))["eintraege"]
    await umgebung.ok("ladung_speichern", werte=ladung(fz, "2025-05-01", 15_000))
    uebernahme = {"km": 10_000, "datum": "2025-01-10", "art": "uebernahme"}
    getankt = {"km": 12_000, "datum": "2025-03-01", "art": "tankung"}
    geladen = {"km": 15_000, "datum": "2025-05-01", "art": "ladung"}
    # Letzte Spalte warnung_ab: kleinster Stand mit mehr als 1.500 km Sprung und
    # mehr als dem Fünffachen der Fahrleistung (5.000 km in 112 Tagen)
    faelle = (
        ("Datum", {"zeit": "2025-02-01"}, uebernahme, getankt, 14_911),
        ("vor der Übernahme", {"zeit": "2024-12-01"}, None, uebernahme, None),
        (
            "Zeitpunkt davor",
            {"zeit": "2025-03-01T11:00:00+01:00"},
            uebernahme,
            getankt,
            21_161,
        ),
        (
            "Zeitpunkt danach",
            {"zeit": "2025-03-01T13:00:00+01:00"},
            getankt,
            geladen,
            13_501,
        ),
        ("nach allen", {"zeit": "2025-06-01"}, geladen, None, 21_920),
        (
            "eigener Eintrag",
            {"zeit": "2025-04-01", "tabelle": "tankung", "eintrag_id": tanke["id"]},
            uebernahme,
            geladen,
            28_081,
        ),
    )
    for name, daten, unten, oben, warnung_ab in faelle:
        antwort = await umgebung.ws("admin", "km_rahmen", fahrzeug_id=fz, **daten)
        a.pruefe(name, "admin", "ok", ergebnis(antwort))
        if antwort["success"]:
            erwartet = {"unten": unten, "oben": oben, "warnung_ab": warnung_ab}
            a.pruefe(name, "admin", erwartet, antwort["result"])

    for name, profil, daten, codes in (
        ("ohne Recht", "ohne", {"fahrzeug_id": fz}, ("unauthorized",)),
        ("unbekannt", "admin", {"fahrzeug_id": FEHLENDE_ID}, ("not_found",)),
        (
            "nur eintrag_id",
            "admin",
            {"fahrzeug_id": fz, "eintrag_id": tanke["id"]},
            ABGELEHNT,
        ),
        ("nur tabelle", "admin", {"fahrzeug_id": fz, "tabelle": "tankung"}, ABGELEHNT),
        (
            "fremde Tabelle",
            "admin",
            {"fahrzeug_id": fz, "tabelle": "fahrzeug", "eintrag_id": fz},
            ABGELEHNT,
        ),
    ):
        antwort = await umgebung.ws(profil, "km_rahmen", zeit="2025-04-01", **daten)
        a.pruefe(name, profil, True, ergebnis(antwort) in codes)
    a.melden()


async def test_p14_warnung_ab_an_beiden_grenzen(umgebung):
    """Sprung über 1.500 km und über das Fünffache der Fahrleistung."""
    a = Abweichungen()

    async def pruefe(name, fz, zeit, erwartet):
        antwort = await umgebung.ok("km_rahmen", fahrzeug_id=fz, zeit=zeit)
        a.pruefe(name, "admin", erwartet, antwort["warnung_ab"])

    # 1.000 km in 100 Tagen ab Übernahme: 10 km je Tag.
    fz = await _wagen(umgebung, ("2025-04-19", 11000))
    await pruefe("derselbe Tag", fz, "2025-04-19T18:00:00+02:00", 12501)
    await pruefe("feste Grenze überwiegt", fz, "2025-04-29", 12501)
    await pruefe("lange Pause", fz, "2025-07-28", 16001)

    # 100.000 km in 100 Tagen: derselbe Tag zählt als ein Tag.
    viel = await _wagen(umgebung, ("2025-04-19", 110000))
    await pruefe("mindestens ein Tag", viel, "2025-04-19T18:00:00+02:00", 115001)

    # Unter 28 Tagen Besitz gelten 100 km je Tag (gemessen wären es 9).
    kurz = (await umgebung.ok("fahrzeug_speichern", werte=dict(FAHRZEUG)))["id"]
    await umgebung.ok(
        "besitz_speichern",
        werte=BESITZ | {"fahrzeug_id": kurz, "ende": "2025-01-30"},
    )
    await umgebung.ok("tankung_speichern", werte=tankung(kurz, "2025-01-20", 10100))
    await pruefe("unter 28 Tagen", kurz, "2025-01-30", 15101)

    leer = await _wagen(umgebung)
    await pruefe("keine Messung", leer, "2025-01-20", 15001)

    alt = await _wagen(umgebung, ("2025-04-19", 11000))
    admin = umgebung.benutzer["admin"].id
    await umgebung.db(
        lambda v: anlegen(v, "tankung", tankung(alt, "2024-12-01", 5000), admin)
    )
    await pruefe("Vorbesitzer", alt, "2024-12-11", 6501)
    a.melden()


# ------------------------------------------------- Kilometerstand am Ende (km_ende)
ENDTAG = "2025-06-30"
MIT_ENDE = BESITZ | {"ende": ENDTAG, "ende_geplant": False}


async def _besessen(umgebung, *staende: tuple[str, int]) -> tuple[str, str]:
    fz = await _wagen(umgebung, *staende)
    besitz_id = await umgebung.db(
        lambda v: v.execute(
            "SELECT id FROM besitz WHERE fahrzeug_id = ?", (fz,)
        ).fetchone()[0]
    )
    return fz, besitz_id


async def _gespeichert(umgebung, besitz_id):
    return await umgebung.db(
        lambda v: v.execute(
            "SELECT km_ende FROM besitz WHERE id = ?", (besitz_id,)
        ).fetchone()[0]
    )


async def test_p16_besitz_speichern_prueft_km_ende(umgebung):
    a = Abweichungen()
    fz, besitz_id = await _besessen(
        umgebung, ("2025-03-01", 12_000), (ENDTAG, 14_000), ("2025-08-01", 15_000)
    )

    async def speichern(km):
        return await umgebung.ws(
            "admin",
            "besitz_speichern",
            eintrag_id=besitz_id,
            werte=MIT_ENDE | {"fahrzeug_id": fz, "km_ende": km},
        )

    # unter dem Beginn, unter dem Stand bis zum Endtag, negativ
    for km in (9_999, 11_999, 13_999, -1):
        vorher = await umgebung.dump()
        antwort = await speichern(km)
        a.pruefe(f"{km} abgelehnt", "admin", True, ergebnis(antwort) in ABGELEHNT)
        if not antwort["success"]:
            meldung = antwort["error"]["message"]
            a.pruefe(f"{km} am Feld", "admin", True, "km_ende" in meldung)
        a.pruefe(f"{km} unverändert", "admin", True, await umgebung.dump() == vorher)
    # gleich, höher (der spätere Beleg darf darüber liegen), leer
    for km in (14_000, 16_000, 14_500, None):
        antwort = await speichern(km)
        a.pruefe(f"{km} angenommen", "admin", "ok", ergebnis(antwort))
        if antwort["success"]:
            stand = await _gespeichert(umgebung, besitz_id)
            a.pruefe(f"{km} gespeichert", "admin", km, stand)
    a.melden()


async def test_p16_km_ende_begrenzt_belege_bis_zum_ende(umgebung):
    a = Abweichungen()
    fz, besitz_id = await _besessen(umgebung, ("2025-03-01", 12_000))
    await umgebung.ok(
        "besitz_speichern",
        eintrag_id=besitz_id,
        werte=MIT_ENDE | {"fahrzeug_id": fz, "km_ende": 14_500},
    )
    rahmen = await umgebung.ok(
        "km_rahmen", fahrzeug_id=fz, zeit="2025-05-01T12:00:00+02:00"
    )
    a.pruefe("Rahmen oben", "admin", 14_500, (rahmen["oben"] or {}).get("km"))
    for tag in ("2025-05-01", ENDTAG):
        daten = _neu("tankung_speichern", fz, tag, 14_501)
        await _abgelehnt(umgebung, a, f"{tag} 14501", "tankung_speichern", **daten)
    for tag, km in ((ENDTAG, 14_500), ("2025-08-01", 16_000)):
        daten = _neu("tankung_speichern", fz, tag, km)
        await _angenommen(umgebung, a, f"{tag} {km}", "tankung_speichern", **daten)

    geplant, geplant_id = await _besessen(umgebung, ("2025-03-01", 12_000))
    await umgebung.ok(
        "besitz_speichern",
        eintrag_id=geplant_id,
        werte=MIT_ENDE
        | {"fahrzeug_id": geplant, "ende_geplant": True, "km_ende": 20_000},
    )
    a.pruefe("geplant leert", "admin", None, await _gespeichert(umgebung, geplant_id))
    daten = _neu("tankung_speichern", geplant, "2025-05-01", 30_000)
    await _angenommen(umgebung, a, "geplantes Ende", "tankung_speichern", **daten)

    # wird das Ende entfernt, verschwindet auch der Stand dazu
    await umgebung.ok("besitz_speichern", eintrag_id=besitz_id, werte={"ende": None})
    a.pruefe("ohne Ende leer", "admin", None, await _gespeichert(umgebung, besitz_id))
    a.melden()


async def test_p16_km_ende_ohne_ende_begrenzt_nichts(umgebung):
    # N1: ein Stand am Ende ohne Ende (Bestand aus einem Import) stört nicht
    a = Abweichungen()
    fz, besitz_id = await _besessen(umgebung, ("2025-03-01", 12_000))

    def setzen(v):
        v.execute(
            "UPDATE besitz SET km_ende = 13000, ende = NULL, ende_geplant = 0"
            " WHERE id = ?",
            (besitz_id,),
        )
        v.commit()

    await umgebung.db(setzen)
    antwort = await umgebung.ws(
        "admin", "km_rahmen", fahrzeug_id=fz, zeit="2025-05-01T12:00:00+02:00"
    )
    a.pruefe("Rahmen", "admin", "ok", ergebnis(antwort))
    if antwort["success"]:
        a.pruefe("Rahmen oben", "admin", None, antwort["result"]["oben"])
    daten = _neu("tankung_speichern", fz, "2025-05-01", 20_000)
    await _angenommen(umgebung, a, "Beleg mit Stand", "tankung_speichern", **daten)
    a.melden()
