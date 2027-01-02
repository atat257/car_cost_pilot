"""Kilometerstände, Fahrleistung und Prognose (R2)."""

from __future__ import annotations

from bisect import bisect_right
from collections.abc import Iterable
from datetime import date
from fractions import Fraction

from .typen import Hinweis, Kilometerwerte, Messpunkt, UngueltigeEingabe
from .zahlen import cent, satz
from .zeit import TAGE_JE_JAHR, TAGE_JE_MONAT, besitztage


def _teile(
    messpunkte: Iterable[Messpunkt],
) -> tuple[list[Messpunkt], list[Messpunkt]]:
    """Messpunkte nach Datum und Stand in zählende und zu niedrige teilen.

    Der Beginn (ohne Kennung) steht an seinem Tag vor allen Belegen, das Ende danach.
    """
    zaehlende: list[Messpunkt] = []
    zu_niedrige: list[Messpunkt] = []
    for punkt in sorted(
        messpunkte, key=lambda p: (p.datum, p.ende, p.id is not None, p.km)
    ):
        if zaehlende and punkt.km < zaehlende[-1].km:
            zu_niedrige.append(punkt)
        else:
            zaehlende.append(punkt)
    return zaehlende, zu_niedrige


def km_monotonie(messpunkte: Iterable[Messpunkt]) -> list[Hinweis]:
    """Messpunkte melden, die unter einem früheren Stand liegen."""
    return [Hinweis("km_nicht_monoton", p.id) for p in _teile(messpunkte)[1]]


def zaehlende(messpunkte: Iterable[Messpunkt]) -> list[Messpunkt]:
    """Messpunkte ohne die, die unter einem früheren Stand liegen."""
    return _teile(messpunkte)[0]


class Kilometerverlauf:
    """Messpunkte eines Besitzes ab seinem Beginn."""

    def __init__(
        self, beginn: date, km_beginn: int, messpunkte: Iterable[Messpunkt]
    ) -> None:
        self.beginn = beginn
        self.km_beginn = km_beginn
        self.messpunkte = [Messpunkt(beginn, km_beginn), *messpunkte]

    def bis(self, stichtag: date) -> list[Messpunkt]:
        """Messpunkte bis zum Stichtag."""
        return [p for p in self.messpunkte if p.datum <= stichtag]

    def gueltige(self, stichtag: date) -> list[Messpunkt]:
        """Zählende Messpunkte bis zum Stichtag, nach Datum und Stand sortiert."""
        return _teile(self.bis(stichtag))[0]

    def km_am(self, datum: date, stichtag: date) -> int:
        """Stand an einem Datum, linear zwischen den Messungen bis zum Stichtag."""
        if datum < self.beginn:
            raise UngueltigeEingabe("Das Datum liegt vor dem Beginn.")
        # Je Datum der letzte und damit höchste Stand.
        je_datum = {p.datum: p.km for p in self.gueltige(stichtag)}
        daten, staende = list(je_datum), list(je_datum.values())
        nach = bisect_right(daten, datum)
        if nach == len(daten):
            return staende[-1]
        anteil = Fraction(
            (datum - daten[nach - 1]).days, (daten[nach] - daten[nach - 1]).days
        )
        return cent(staende[nach - 1] + (staende[nach] - staende[nach - 1]) * anteil)

    def werte(self, stichtag: date, ende: date | None) -> Kilometerwerte:
        """Kennzahlen zum Stichtag; `ende` ist das noch nicht erreichte Ende."""
        punkte = self.gueltige(stichtag)
        aktuell = punkte[-1].km
        werte = (None, None, None)
        prognose = None
        # Außer dem Beginn muss eine Messung vorliegen.
        if len(punkte) > 1:
            letzte = punkte[-1]
            je_tag = Fraction(
                letzte.km - self.km_beginn, besitztage(self.beginn, letzte.datum)
            )
            werte = (
                satz(je_tag),
                satz(je_tag * TAGE_JE_MONAT),
                satz(je_tag * TAGE_JE_JAHR),
            )
            if ende is not None:
                prognose = cent(letzte.km + je_tag * (ende - letzte.datum).days)
        return Kilometerwerte(
            self.km_beginn, aktuell, aktuell - self.km_beginn, *werte, prognose
        )
