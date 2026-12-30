"""AP9 Teil A: Checkheft-Befehl am Demodatensatz (Pflicht 2).

Rechte und Sicherungspause laufen über die Sammelprüfungen (`hilfen_ws.BEFEHLE`),
Feldfilter und Auswahlregel prüfen die Tests unter `tests/kern/`.
"""

from __future__ import annotations

from custom_components.car_cost_pilot.kern.daten import papierkorb

from .hilfen_demo import besitzbeginn, demo_fixture  # noqa: F401  (Fixture `demo`)
from .hilfen_ha import kontext
from .hilfen_ws import (
    FEHLENDE_ID,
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
