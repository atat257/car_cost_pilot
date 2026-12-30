"""Stromverbrauch (R6), Mischverbrauch (R8) und Bordcomputervergleich.

Ladungen kommen sortiert herein; die Energie `wh` ist die abgerechnete, sonst die
gemessene. Gerechnet wird exakt, gerundet erst am Ende.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import replace
from datetime import date
from fractions import Fraction
from itertools import groupby, pairwise

from . import verbrauch
from .typen import (
    Hinweis,
    Ladesegment,
    Ladung,
    Mischwerte,
    Segment,
    Stromwerte,
    Tankung,
)
from .zahlen import cent, satz

_AB_RESET = "reset"
_AB_LADEN = "laden"


def sortiert(ladungen: Iterable[Ladung]) -> list[Ladung]:
    """Nach Zeit und Kilometern, bei Gleichstand nach Ladestand (ohne Wert zuerst)."""
    return sorted(
        ladungen,
        key=lambda lv: (
            lv.zeitpunkt,
            lv.km,
            lv.soc_nach is not None,
            lv.soc_nach or 0,
            lv.id,
        ),
    )


def ladestopps(ladungen: Sequence[Ladung]) -> list[Ladung]:
    """Aufeinanderfolgende Ladungen mit gleichem km-Stand als eine Ladung.

    Sie trägt Kennung und Zeit der letzten, Summen von Energie und Betrag, den
    Ladestand vorher der ersten und nachher der letzten.
    """
    ergebnis = []
    for _, gruppe in groupby(ladungen, key=lambda lv: lv.km):
        teile = list(gruppe)
        anzeigen = [
            lv.anzeige_verbrauch for lv in teile if lv.anzeige_verbrauch is not None
        ]
        ergebnis.append(
            replace(
                teile[-1],
                wh=sum(lv.wh for lv in teile),
                betrag_cent=sum(lv.betrag_cent for lv in teile),
                soc_vor=teile[0].soc_vor,
                anzeige_ab_laden=teile[0].anzeige_ab_laden,
                anzeige_verbrauch=anzeigen[-1] if anzeigen else None,
            )
        )
    return ergebnis


def _ausgleich(a: Ladung, b: Ladung, akku_wh: int | None) -> Fraction | None:
    """Energie, die am Ende von `b` gegenüber `a` im Akku fehlt."""
    if a.soc_nach is None or b.soc_nach is None or akku_wh is None:
        return None
    return (Fraction(a.soc_nach) - Fraction(b.soc_nach)) * akku_wh / 100


def _energie(ladungen: Sequence[Ladung], a: int, b: int, akku_wh: int | None):
    """Verbrauchte Energie von Ladung `a` bis Ladung `b` und ob ausgeglichen wurde."""
    geladen = sum(lv.wh for lv in ladungen[a + 1 : b + 1])
    ausgleich = _ausgleich(ladungen[a], ladungen[b], akku_wh)
    return geladen + (ausgleich or 0), ausgleich is not None


def preis_je_kwh(ladungen: Sequence[Ladung]):
    wh = sum(lv.wh for lv in ladungen)
    return (
        satz(Fraction(sum(lv.betrag_cent for lv in ladungen) * 1000, wh))
        if wh
        else None
    )


def ab_laden_gueltig(vorher: Ladung, ladung: Ladung) -> bool:
    """Ein „ab Laden“-Wert, dem keine Ladung dazwischen fehlt."""
    if ladung.anzeige_ab_laden is None or ladung.km <= vorher.km:
        return False
    return (
        ladung.soc_vor is None
        or vorher.soc_nach is None
        or ladung.soc_vor <= vorher.soc_nach + 1
    )


def abweichung_ab_laden(vorher: Ladung, ladung: Ladung, akku_wh: int | None):
    """„ab Laden“ minus berechnetem Verbrauch des Stücks zwischen beiden."""
    if not ab_laden_gueltig(vorher, ladung):
        return None
    wh, _ = _energie((vorher, ladung), 0, 1, akku_wh)
    return satz(
        Fraction(ladung.anzeige_ab_laden) - wh / Fraction(10 * (ladung.km - vorher.km))
    )


def _teilstuecke(ladungen: Sequence[Ladung], akku_wh: int | None):
    """Teilstücke zwischen Ladungen mit Ladestand, mit exakter Energie."""
    punkte = [i for i, lv in enumerate(ladungen) if lv.soc_nach is not None]
    for a, b in pairwise(punkte):
        start, ende = ladungen[a], ladungen[b]
        km = ende.km - start.km
        wh, _ = _energie(ladungen, a, b, akku_wh)
        grund = None
        if km <= 0:
            grund = "km_nicht_positiv"
        elif wh <= 0:
            grund = "energie_nicht_positiv"
        yield start, ende, km, wh, grund


def verbrauch_im_zeitraum(
    ladungen: Sequence[Ladung], akku_wh: int | None, von: date, bis: date
):
    """kWh/100 km über die gültigen Teilstücke, die im Zeitraum enden."""
    stuecke = [
        (km, wh)
        for _, ende, km, wh, grund in _teilstuecke(ladestopps(ladungen), akku_wh)
        if grund is None and von <= ende.datum <= bis
    ]
    if not stuecke:
        return None
    return satz(
        sum(wh for _, wh in stuecke) / Fraction(10 * sum(k for k, _ in stuecke))
    )


def _segmente(
    ladungen: Sequence[Ladung], akku_wh: int | None
) -> tuple[list[Ladesegment], list[Hinweis]]:
    segmente, meldungen = [], []
    for start, ende, km, wh, grund in _teilstuecke(ladungen, akku_wh):
        if grund == "km_nicht_positiv":
            meldungen.append(Hinweis("ladung_km_ungueltig", ende.id))
        segmente.append(
            Ladesegment(
                start_id=start.id,
                ende_id=ende.id,
                km=km,
                wh=cent(wh),
                kwh_100km=None if grund else satz(wh / Fraction(10 * km)),
                ausgeschlossen=grund,
            )
        )
    return segmente, meldungen


def _resets(ladungen: Sequence[Ladung]) -> list[int]:
    return [lv.anzeige_reset_km for lv in ladungen if lv.anzeige_reset_km is not None]


def _zaehlerbeginn(resets: list[int], km: int, km_beginn: int) -> int:
    return max((reset for reset in resets if reset < km), default=km_beginn)


def abweichungen_ab_reset(
    ladungen: Sequence[Ladung], akku_wh: int | None, min_strecke: int, km_beginn: int
) -> dict[str, object]:
    """„ab Reset“ minus berechnetem Verbrauch ab dem Zählerbeginn, je Ladung."""
    stopps = ladestopps(ladungen)
    resets = _resets(ladungen)
    ergebnis = {}
    for i, lv in enumerate(stopps):
        if lv.anzeige_verbrauch is None:
            continue
        beginn = _zaehlerbeginn(resets, lv.km, km_beginn)
        erste = next((j for j, s in enumerate(stopps[:i]) if s.km >= beginn), None)
        if erste is None:
            continue
        km = lv.km - stopps[erste].km
        wh, ausgeglichen = _energie(stopps, erste, i, akku_wh)
        if ausgeglichen and km >= max(min_strecke, 1) and wh > 0:
            ergebnis[lv.id] = satz(
                Fraction(lv.anzeige_verbrauch) - wh / Fraction(10 * km)
            )
    return ergebnis


def _abdeckung(
    ladungen: Sequence[Ladung], resets: list[int], km_beginn: int
) -> dict[int, tuple[str, Fraction]]:
    """Je Stück (Index der Ladung am Ende) Herkunft und Wert des Bordcomputers."""
    # Je Zählerbeginn gilt nur der späteste „ab Reset“-Wert.
    je_beginn = {}
    for i, lv in enumerate(ladungen):
        if lv.anzeige_verbrauch is not None:
            je_beginn[_zaehlerbeginn(resets, lv.km, km_beginn)] = i

    abdeckung = {}
    for beginn, ende in je_beginn.items():
        erste = next(i for i, lv in enumerate(ladungen) if lv.km >= beginn or i == ende)
        for j in range(erste + 1, ende + 1):
            abdeckung[j] = (_AB_RESET, Fraction(ladungen[ende].anzeige_verbrauch))
    for j in range(1, len(ladungen)):
        if j not in abdeckung and ab_laden_gueltig(ladungen[j - 1], ladungen[j]):
            abdeckung[j] = (_AB_LADEN, Fraction(ladungen[j].anzeige_ab_laden))
    return abdeckung


def _stuecke(abdeckung: dict) -> list[list[int]]:
    """Zusammenhängend abgedeckte Stücke."""
    stuecke: list[list[int]] = []
    for j in sorted(abdeckung):
        if stuecke and stuecke[-1][-1] == j - 1:
            stuecke[-1].append(j)
        else:
            stuecke.append([j])
    return stuecke


def _vergleich(
    ladungen: Sequence[Ladung],
    resets: list[int],
    akku_wh: int | None,
    km_beginn: int,
) -> dict[str, object]:
    """Bordcomputer gegen den berechneten Verbrauch derselben Stücke."""
    abdeckung = _abdeckung(ladungen, resets, km_beginn)
    strecke = 0
    anzeige = wh = Fraction(0)
    naeherung = False
    for stueck in _stuecke(abdeckung):
        # Ohne Ladestand am Rand entfallen dort die „ab Laden“-Werte.
        while (
            stueck
            and ladungen[stueck[0] - 1].soc_nach is None
            and abdeckung[stueck[0]][0] == _AB_LADEN
        ):
            del stueck[0]
        while (
            stueck
            and ladungen[stueck[-1]].soc_nach is None
            and abdeckung[stueck[-1]][0] == _AB_LADEN
        ):
            del stueck[-1]
        if not stueck:
            continue
        energie, ausgeglichen = _energie(ladungen, stueck[0] - 1, stueck[-1], akku_wh)
        wh += energie
        naeherung = naeherung or not ausgeglichen
        for j in stueck:
            km = ladungen[j].km - ladungen[j - 1].km
            strecke += km
            anzeige += abdeckung[j][1] * km

    if strecke <= 0:
        return {}
    mittel = anzeige / strecke
    berechnet = wh / Fraction(10 * strecke)
    abweichung = mittel - berechnet
    return {
        "anzeige_kwh_100km": satz(mittel),
        "anzeige_km": strecke,
        "vergleich_real_kwh_100km": satz(berechnet),
        "abweichung_kwh_100km": satz(abweichung),
        "abweichung_prozent": satz(abweichung / berechnet * 100) if berechnet else None,
        "vergleich_naeherung": naeherung,
    }


def stromwerte(
    ladungen: Sequence[Ladung],
    akku_wh: int | None,
    min_strecke: int,
    km_beginn: int,
) -> tuple[Stromwerte, list[Hinweis]]:
    """Verbrauch eines Elektrofahrzeugs; der erste Ladestopp ist die Referenz."""
    stopps = ladestopps(ladungen)
    segmente, meldungen = _segmente(stopps, akku_wh)
    gueltig = [s for s in segmente if s.ausgeschlossen is None and s.km >= min_strecke]
    real = None
    naeherung = False
    if len(stopps) >= 2:
        km = stopps[-1].km - stopps[0].km
        wh, ausgeglichen = _energie(stopps, 0, len(stopps) - 1, akku_wh)
        naeherung = not ausgeglichen
        if km > 0 and wh > 0:
            real = satz(wh / Fraction(10 * km))
    werte = Stromwerte(
        segmente=segmente,
        real_kwh_100km=real,
        naeherung=naeherung,
        min_segment=min(gueltig, key=lambda s: s.kwh_100km, default=None),
        max_segment=max(gueltig, key=lambda s: s.kwh_100km, default=None),
        preis_je_kwh_cent=preis_je_kwh(ladungen),
        anzeige_vorhanden=any(
            lv.anzeige_verbrauch is not None or lv.anzeige_ab_laden is not None
            for lv in ladungen
        ),
    )
    vergleich = _vergleich(stopps, _resets(ladungen), akku_wh, km_beginn)
    return replace(werte, **vergleich), meldungen


def mischwerte(
    ladungen: Sequence[Ladung],
    tankungen: Sequence[Tankung],
    segmente: Sequence[Segment],
    akku_wh: int | None,
) -> Mischwerte | None:
    """Kraftstoff und Strom eines Plug-in-Hybrids über die Volltank-Segmente."""
    if not segmente:
        return None
    zeit = {t.id: t.zeitpunkt for t in tankungen}
    von, bis = zeit[segmente[0].start_id], zeit[segmente[-1].ende_id]
    km = sum(s.km for s in segmente)
    wh = Fraction(sum(lv.wh for lv in ladungen if von < lv.zeitpunkt <= bis))

    davor = [lv for lv in ladungen if lv.zeitpunkt <= von]
    bis_ende = [lv for lv in ladungen if lv.zeitpunkt <= bis]
    ausgleich = _ausgleich(davor[-1], bis_ende[-1], akku_wh) if davor else None
    # Ein negatives Ergebnis kann nur vom Ausgleich kommen.
    if ausgleich is not None and wh + ausgleich < 0:
        ausgleich = None
    wh += ausgleich or 0
    return Mischwerte(
        km=km,
        menge_ml=sum(s.menge_ml for s in segmente),
        wh=cent(wh),
        l_100km=satz(verbrauch.real(segmente)),
        kwh_100km=satz(wh / Fraction(10 * km)),
        ladestand_beruecksichtigt=ausgleich is not None,
    )
