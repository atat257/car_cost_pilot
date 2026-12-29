"""Passt ein Kilometerstand zu den übrigen Belegen desselben Fahrzeugs? (R2)"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime

from .km import zaehlende
from .typen import Messpunkt


@dataclass(frozen=True, slots=True)
class Stand:
    """Kilometerstand eines Belegs; `zeit` fehlt bei Kostenposten und Übernahme."""

    art: str
    tag: date
    zeit: datetime | None
    km: int


def _davor(a: Stand, tag: date, zeit: datetime | None) -> bool:
    """Mit Uhrzeit auf beiden Seiten entscheidet der Zeitpunkt, sonst der Tag."""
    if a.zeit is not None and zeit is not None:
        return a.zeit < zeit
    return a.tag < tag


def _danach(a: Stand, tag: date, zeit: datetime | None) -> bool:
    if a.zeit is not None and zeit is not None:
        return a.zeit > zeit
    return a.tag > tag


def rahmen(
    staende: Iterable[Stand],
    uebernahme: Stand | None,
    tag: date,
    zeit: datetime | None = None,
) -> tuple[Stand | None, Stand | None]:
    """Höchster Stand davor und niedrigster danach; zu niedrige zählen nicht (R2)."""
    reihe = list(staende)
    if uebernahme is not None:
        # Belege vor der Übernahme (Vorbesitzer) bilden eine eigene Reihe.
        beginn = uebernahme.tag
        reihe = [s for s in reihe if (s.tag < beginn) == (tag < beginn)]
    punkte = [Messpunkt(s.tag, s.km, str(i)) for i, s in enumerate(reihe)]
    gueltig = [reihe[int(p.id)] for p in zaehlende(punkte)]
    unten = [s for s in gueltig if _davor(s, tag, zeit)]
    oben = [s for s in gueltig if _danach(s, tag, zeit)]
    if uebernahme is not None:
        # Die Übernahme steht an ihrem Tag vor allen Belegen.
        (unten if uebernahme.tag <= tag else oben).append(uebernahme)
    return (
        max(unten, key=lambda s: s.km, default=None),
        min(oben, key=lambda s: s.km, default=None),
    )
