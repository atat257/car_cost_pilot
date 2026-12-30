"""AP9 Teil A: Checkheft-Befehl am Demodatensatz (Pflicht 2).

Rechte und Sicherungspause laufen über die Sammelprüfungen (`hilfen_ws.BEFEHLE`),
Feldfilter und Auswahlregel prüfen die Tests unter `tests/kern/`.
"""

from __future__ import annotations

import pytest

from custom_components.car_cost_pilot.kern.daten import papierkorb

from .hilfen_demo import besitzbeginn, demo_fixture  # noqa: F401  (Fixture `demo`)
from .hilfen_ha import kontext
from .hilfen_ws import (
    FEHLENDE_ID,
    VORGABE_CHECKHEFT,
    posten,
    umgebung_fixture,  # noqa: F401  (Fixture `umgebung`)
)

FELDER = {
    "id",
    "datum",
    "km",
    "unterart",
    "bezeichnung",
    "durchgefuehrt_von",
    "material",
    "bemerkung",
    "positionen",
}


async def test_p2_musterkombi_mit_vorauswahl(demo):
    umgebung, fahrzeuge = demo
    fz = fahrzeuge["Musterkombi"]
    antwort = await umgebung.ok("checkheft", fahrzeug_id=fz)
    assert set(antwort) == {"eintraege"}
    eintraege = antwort["eintraege"]
    assert len(eintraege) == 9
    for eintrag in eintraege:
        assert set(eintrag) == FELDER | {"betrag_cent"}
        assert isinstance(eintrag["positionen"], list)
        assert eintrag["unterart"] not in ("Kfz-Steuer", "AdBlue")
    assert [(e["datum"], e["unterart"]) for e in eintraege].count(
        ("2025-09-23", "Hauptuntersuchung")
    ) == 1
    assert [e["datum"] for e in eintraege] == sorted(e["datum"] for e in eintraege)
    beginn = await besitzbeginn(umgebung, fz)
    assert any(e["datum"] < beginn for e in eintraege)
    assert sum(e["betrag_cent"] for e in eintraege if e["datum"] >= beginn) == 122_500


async def test_p2_ohne_finanzdetails_ohne_betraege(demo):
    umgebung, fahrzeuge = demo
    antwort = await umgebung.ok(
        "checkheft", "erfassen", fahrzeug_id=fahrzeuge["Musterkombi"]
    )
    assert len(antwort["eintraege"]) == 9
    for eintrag in antwort["eintraege"]:
        assert set(eintrag) == FELDER
        for position in eintrag["positionen"]:
            assert set(position) == {"bezeichnung", "material"}


async def test_p2_fehlendes_oder_geloeschtes_fahrzeug(umgebung):
    await umgebung.erwarte("not_found", "checkheft", fahrzeug_id=FEHLENDE_ID)
    fz = umgebung.ids["a"]
    await umgebung.db(
        lambda v: papierkorb.loeschen(v, "fahrzeug", fz, kontext()),
    )
    await umgebung.erwarte("not_found", "checkheft", fahrzeug_id=fz)


@pytest.mark.parametrize("gespeichert", [False, True], ids=["vorgabe", "gespeichert"])
async def test_p1_ausnahme_gilt_nur_fuer_vorhandene_unterart(umgebung, gespeichert):
    fz = umgebung.ids["a"]
    for kategorie, unterart in (
        ("wartung", "AdBlue"),
        ("wartung", "Inspektion"),
        ("behoerde", "Hauptuntersuchung"),
    ):
        werte = posten(fz, "2025-02-01", kategorie=kategorie, unterart=unterart)
        await umgebung.ok("kostenposten_speichern", werte=werte)
    if gespeichert:
        await umgebung.ok(
            "auswahlliste_speichern", liste="checkheft", werte=VORGABE_CHECKHEFT
        )

    async def stand() -> tuple[set, list, list]:
        antwort = await umgebung.ok("checkheft", fahrzeug_id=fz)
        listen = (await umgebung.ok("auswahllisten"))["checkheft"]
        return (
            {e["unterart"] for e in antwort["eintraege"]}
            & {"AdBlue", "Hauptuntersuchung"},
            listen["wartung"]["ausnahmen"],
            listen["behoerde"]["ausnahmen"],
        )

    async def unterarten(wartung, behoerde):
        await umgebung.ok(
            "auswahlliste_speichern",
            liste="unterarten",
            werte={"wartung": wartung, "behoerde": behoerde},
        )

    vorher = ({"Hauptuntersuchung"}, ["AdBlue"], ["Hauptuntersuchung"])
    assert await stand() == vorher
    await unterarten(["Inspektion"], ["Gebühr"])
    assert await stand() == ({"AdBlue"}, [], [])
    await unterarten(["Inspektion", "AdBlue"], ["Gebühr", "Hauptuntersuchung"])
    assert await stand() == vorher
