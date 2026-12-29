"""AP8c A1: Kilometerfolge eines Fahrzeugs (K118 bis K121)."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from custom_components.car_cost_pilot.kern.rechnen.kilometerfolge import Stand, rahmen

BERLIN = ZoneInfo("Europe/Berlin")
# Aufwärts suchen: In der Arbeitskopie der Mutationstests liegen die Demodaten eine Ebene höher.
DEMO = next(
    p / "demodaten" / "demodaten.json"
    for p in Path(__file__).resolve().parents
    if (p / "demodaten").is_dir()
)


def _berlin(jahr, monat, tag, stunde, minute=0):
    return datetime(jahr, monat, tag, stunde, minute, tzinfo=BERLIN)


U = Stand("uebernahme", date(2030, 1, 10), None, 10_000)
K1 = Stand("kostenposten", date(2029, 6, 1), None, 8_000)
K2 = Stand("kostenposten", date(2030, 3, 1), None, 13_000)
T1 = Stand("tankung", date(2030, 2, 1), _berlin(2030, 2, 1, 12), 12_000)
T2 = Stand("tankung", date(2030, 4, 1), _berlin(2030, 4, 1, 8), 14_000)
ZU_NIEDRIG = Stand("tankung", date(2030, 5, 1), _berlin(2030, 5, 1, 8), 1_500)
ZU_HOCH = Stand("tankung", date(2030, 7, 1), _berlin(2030, 7, 1, 8), 160_000)


def _fall(name, tag, zeit, unten, oben, extra=(), besitz=U):
    return pytest.param(tag, zeit, unten, oben, extra, besitz, id=name)


FAELLE = [
    _fall("nach_allen", date(2030, 5, 1), _berlin(2030, 5, 1, 8), T2, None),
    _fall("dazwischen", date(2030, 2, 15), _berlin(2030, 2, 15, 8), T1, K2),
    _fall("minute_davor", date(2030, 2, 1), _berlin(2030, 2, 1, 11, 59), U, T1),
    _fall("gleicher_zeitpunkt", date(2030, 2, 1), _berlin(2030, 2, 1, 12), U, K2),
    _fall(
        "utc_vortag",
        date(2030, 2, 1),
        datetime(2030, 1, 31, 23, 30, tzinfo=UTC),
        U,
        T1,
    ),
    _fall("tag_des_postens", date(2030, 3, 1), _berlin(2030, 3, 1, 8), T1, T2),
    _fall("nur_datum_tankungstag", date(2030, 4, 1), None, K2, None),
    _fall("tag_der_uebernahme", date(2030, 1, 10), None, U, T1),
    _fall("vorbesitzer", date(2029, 12, 1), None, K1, U),
    _fall("aeltester", date(2029, 5, 1), None, None, K1),
    _fall("ohne_besitz", date(2029, 12, 1), None, K1, T1, besitz=None),
    _fall(
        "gemeldeter_zu_niedrig",
        date(2030, 6, 1),
        None,
        T2,
        None,
        extra=(ZU_NIEDRIG,),
    ),
    _fall("vor_zu_hoch", date(2030, 6, 15), None, T2, ZU_HOCH, extra=(ZU_HOCH,)),
    _fall("nach_zu_hoch", date(2030, 8, 1), None, ZU_HOCH, None, extra=(ZU_HOCH,)),
]


@pytest.mark.parametrize(("tag", "zeit", "unten", "oben", "extra", "besitz"), FAELLE)
def test_p1_grenzen(tag, zeit, unten, oben, extra, besitz):
    staende = [K1, T1, K2, T2, *extra]
    assert rahmen(staende, besitz, tag, zeit) == (unten, oben)


def _tag(text: str) -> tuple[date, datetime]:
    zeit = datetime.fromisoformat(text)
    return zeit.astimezone(BERLIN).date(), zeit


def test_p1_alle_demobelege_bestehen_die_pruefung():
    tabellen = json.loads(DEMO.read_text(encoding="utf-8"))["tabellen"]
    besitz = {
        z["fahrzeug_id"]: Stand(
            "uebernahme", date.fromisoformat(z["beginn"]), None, z["km_beginn"]
        )
        for z in tabellen["besitz"]
    }
    je_fahrzeug: dict[str, list[Stand]] = {}
    for tabelle, spalte in (("tankung", "zeitpunkt"), ("ladung", "start")):
        for zeile in tabellen[tabelle]:
            if zeile["km"] is not None:
                tag, zeit = _tag(zeile[spalte])
                je_fahrzeug.setdefault(zeile["fahrzeug_id"], []).append(
                    Stand(tabelle, tag, zeit, zeile["km"])
                )
    for zeile in tabellen["kostenposten"]:
        if zeile["km"] is not None:
            je_fahrzeug.setdefault(zeile["fahrzeug_id"], []).append(
                Stand(
                    "kostenposten",
                    date.fromisoformat(zeile["datum"]),
                    None,
                    zeile["km"],
                )
            )
    geprueft = 0
    fehler = []
    for fahrzeug, staende in je_fahrzeug.items():
        for i, neu in enumerate(staende):
            andere = staende[:i] + staende[i + 1 :]
            unten, oben = rahmen(andere, besitz.get(fahrzeug), neu.tag, neu.zeit)
            geprueft += 1
            if (unten and neu.km < unten.km) or (oben and neu.km > oben.km):
                fehler.append((fahrzeug, neu, unten, oben))
    assert fehler == []
    assert geprueft == 368
