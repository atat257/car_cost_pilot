"""Kosten je Kategorie mit Periodisierung (R3, E1)."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from decimal import Decimal
from fractions import Fraction

from .typen import (
    Hinweis,
    Kategoriewert,
    Kostenposten,
    Kostenwerte,
    Ladung,
    Tankung,
    Wertverlustwerte,
)
from .zahlen import cent, eur_cent, satz
from .zeit import TAGE_JE_JAHR, TAGE_JE_MONAT

UNTERHALT = (
    "behoerde",
    "versicherung",
    "leasing_miete",
    "pflege",
    "wartung",
    "tuning",
    "sonstiges",
    "dienstwagen",
    "einnahme",
)
EINNAHMEN = ("einnahme", "einnahme_energie")
KATEGORIEN = (*UNTERHALT, "einnahme_energie", "tanken", "laden")


def angerechnet(posten: Kostenposten, stichtag: date, beendet: bool) -> int | Fraction:
    """Bis zum Stichtag verbrauchter Anteil; bei beendetem Besitz alles."""
    von, bis = posten.leistung_von, posten.leistung_bis
    if beendet or von is None or bis is None:
        return posten.betrag_cent
    verbraucht = max((min(bis, stichtag) - von).days + 1, 0)
    return Fraction(posten.betrag_cent * verbraucht, (bis - von).days + 1)


def kategorien(
    posten: Iterable[Kostenposten],
    tankungen: Iterable[Tankung],
    stichtag: date,
    beendet: bool,
    ladungen: Iterable[Ladung] = (),
) -> dict[str, Kategoriewert]:
    """Gezahlte und angerechnete Summen der zählenden Belege."""
    gezahlt = dict.fromkeys(KATEGORIEN, 0)
    anteile: dict[str, int | Fraction] = dict.fromkeys(KATEGORIEN, 0)
    for p in posten:
        gezahlt[p.kategorie] += p.betrag_cent
        anteile[p.kategorie] += angerechnet(p, stichtag, beendet)
    for t in tankungen:
        gezahlt["tanken"] += t.betrag_cent
        anteile["tanken"] += t.betrag_cent
    for lv in ladungen:
        gezahlt["laden"] += lv.betrag_cent
        anteile["laden"] += lv.betrag_cent
    return {
        name: Kategoriewert(gezahlt[name], cent(anteile[name])) for name in KATEGORIEN
    }


def unterarten(
    posten: Iterable[Kostenposten],
    stichtag: date,
    beendet: bool,
    werte: dict[str, Kategoriewert],
) -> dict[str, dict[str, Kategoriewert]]:
    """Je Kategorie die Summen der Unterarten; zusammen ergeben sie die Kategorie."""
    summen: dict[str, dict[str, tuple[int, int | Fraction]]] = {}
    for p in posten:
        je = summen.setdefault(p.kategorie, {})
        gezahlt, anteil = je.get(p.unterart or "", (0, 0))
        je[p.unterart or ""] = (
            gezahlt + p.betrag_cent,
            anteil + angerechnet(p, stichtag, beendet),
        )
    ergebnis = {}
    for kategorie, je in summen.items():
        gerundet = {name: cent(je[name][1]) for name in sorted(je)}
        # Rundungsrest zum größten Betrag, bei Gleichstand zum ersten Namen.
        groesste = max(gerundet, key=lambda name: abs(gerundet[name]))
        gerundet[groesste] += werte[kategorie].angerechnet_cent - sum(gerundet.values())
        teile = {
            name: Kategoriewert(je[name][0], anteil)
            for name, anteil in gerundet.items()
            if je[name][0] or anteil
        }
        if teile:
            ergebnis[kategorie] = teile
    return ergebnis


def unterarten_differenz(
    neu: dict[str, dict[str, Kategoriewert]],
    alt: dict[str, dict[str, Kategoriewert]],
) -> dict[str, dict[str, Kategoriewert]]:
    """Unterschied zweier Stände je Unterart, ohne leere Einträge."""
    null = Kategoriewert(0, 0)
    ergebnis = {}
    # Auch nur im alten Stand: später gegengebuchte Einträge entfallen im neuen.
    for kategorie in sorted(neu.keys() | alt.keys()):
        jetzt, frueher = neu.get(kategorie, {}), alt.get(kategorie, {})
        teile = {}
        for name in sorted(jetzt.keys() | frueher.keys()):
            wert, vorher = jetzt.get(name, null), frueher.get(name, null)
            unterschied = Kategoriewert(
                wert.gezahlt_cent - vorher.gezahlt_cent,
                wert.angerechnet_cent - vorher.angerechnet_cent,
            )
            if unterschied != null:
                teile[name] = unterschied
        if teile:
            ergebnis[kategorie] = teile
    return ergebnis


def bloecke(werte: dict[str, Kategoriewert], wertverlust: int | None) -> dict[str, int]:
    """Blocksummen aus den gerundeten Kategoriewerten."""
    ohne = sum(werte[name].angerechnet_cent for name in UNTERHALT)
    energie = sum(
        werte[name].angerechnet_cent for name in ("tanken", "laden", "einnahme_energie")
    )
    unterhalt = ohne + (wertverlust or 0)
    return {
        "gesamt": unterhalt + energie,
        "gesamt_ohne_wertverlust": ohne + energie,
        "unterhalt": unterhalt,
        "unterhalt_ohne_wertverlust": ohne,
        "energie": energie,
    }


def kostenwerte(
    werte: dict[str, Kategoriewert],
    wertverlust: Wertverlustwerte,
    offene: Iterable[Kostenposten],
    tage: int,
    gefahren: int,
) -> Kostenwerte:
    """Blöcke, offene Posten und Sätze je Zeit und Kilometer."""
    summen = bloecke(werte, wertverlust.wertverlust_cent)
    offene = list(offene)

    def je(faktor: int | Fraction) -> dict[str, Decimal]:
        return {
            name: satz(Fraction(summe, tage) * faktor) for name, summe in summen.items()
        }

    return Kostenwerte(
        kategorien=werte,
        wertverlust=wertverlust,
        unterhalt_cent=summen["unterhalt"],
        unterhalt_ohne_wertverlust_cent=summen["unterhalt_ohne_wertverlust"],
        energie_cent=summen["energie"],
        gesamt_cent=summen["gesamt"],
        gesamt_ohne_wertverlust_cent=summen["gesamt_ohne_wertverlust"],
        offen_anzahl=len(offene),
        offen_summe_cent=sum(p.betrag_cent for p in offene),
        je_tag=je(1),
        je_monat=je(TAGE_JE_MONAT),
        je_jahr=je(TAGE_JE_JAHR),
        je_km={
            name: satz(Fraction(summe, gefahren)) if gefahren else None
            for name, summe in summen.items()
        },
    )


def hinweise(
    posten: Iterable[Kostenposten], belege: Iterable[Tankung | Ladung]
) -> list[Hinweis]:
    """Positive Einnahmen und abweichende Fremdwährungsbeträge melden."""
    meldungen = [
        Hinweis("einnahme_positiv", p.id)
        for p in posten
        if p.kategorie in EINNAHMEN and p.betrag_cent > 0
    ]
    meldungen += [
        Hinweis("fremdwaehrung_abweichung", t.id)
        for t in belege
        if t.original_betrag_cent is not None
        and t.kurs_eur is not None
        and abs(t.betrag_cent - eur_cent(t.original_betrag_cent, t.kurs_eur)) > 1
    ]
    return meldungen
