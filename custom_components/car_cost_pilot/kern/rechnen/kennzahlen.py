"""Übersicht und alle daraus abgeleiteten Ansichten (G1, G2).

Alle Ansichten rechnen mit derselben Auswertung eines Besitzes zu einem Stichtag.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal
from fractions import Fraction
from math import floor
from typing import NamedTuple

from . import kosten, strom, verbrauch
from .km import Kilometerverlauf, km_monotonie
from .typen import (
    Besitz,
    Fahrzeugdaten,
    Haushaltssumme,
    Haushaltswerte,
    Hinweis,
    Jahreswerte,
    Kategoriewert,
    Kennzahlen,
    Kilometerpunkt,
    Kostenposten,
    Ladung,
    Ladungszeile,
    Messpunkt,
    Mischwerte,
    Segment,
    Stromwerte,
    Tankung,
    Tankungszeile,
    UngueltigeEingabe,
    Verlaufspunkt,
    Wertverlustwerte,
    Zeitraumkilometer,
    Zeitraumstrom,
    Zeitraumverbrauch,
    Zeitraumwerte,
    Zeitwerte,
)
from .wertverlust import Restwertkurve
from .zahlen import satz
from .zeit import TAGE_JE_JAHR, TAGE_JE_MONAT, besitzmonate, besitztage, tag_im_monat

# Darunter gibt es im Zeitraum keine hochgerechneten Werte.
_MINDEST_TAGE = 28

# Warnung bei auffälligem km-Sprung: Mindestsprung, Vielfaches der Fahrleistung und
# Annahme, solange der Besitz zu kurz ist oder keine Messung vorliegt.
_WARNUNG_SPRUNG_KM = 1500
_WARNUNG_FAKTOR = 5
_WARNUNG_KM_JE_TAG = 100
_WARNUNG_BESITZTAGE = 28


class _Abschnitt(NamedTuple):
    """Werte zwischen zwei Tagen, beide eingeschlossen."""

    kategorien: dict[str, Kategoriewert]
    wertverlust_cent: int | None
    km: int
    real_l_100km: Fraction | None
    real_kwh_100km: Decimal | None
    mix: Mischwerte | None


def beendet(besitz: Besitz, stichtag: date) -> bool:
    """Das Ende ist eingetreten und nicht nur geplant."""
    return (
        besitz.ende is not None and not besitz.ende_geplant and besitz.ende <= stichtag
    )


class _Auswertung:
    """Die einem Besitz zugeordneten Belege, einmal sortiert."""

    def __init__(self, daten: Fahrzeugdaten, besitz: Besitz, heute: date) -> None:
        self.fahrzeug = daten.fahrzeug
        self.besitz = besitz
        naechster = min(
            (b.beginn for b in daten.besitze if b.beginn > besitz.beginn), default=None
        )

        def zugeordnet(datum: date) -> bool:
            return datum >= besitz.beginn and (naechster is None or datum < naechster)

        self.tankungen = verbrauch.sortiert(
            [t for t in daten.tankungen if zugeordnet(t.datum)]
        )
        self.posten = sorted(
            (p for p in daten.kostenposten if zugeordnet(p.datum)),
            key=lambda p: (p.datum, p.id),
        )
        self.ladungen = strom.sortiert(
            [lv for lv in daten.ladungen if zugeordnet(lv.datum)]
        )
        self.kilometer = Kilometerverlauf(
            besitz.beginn,
            besitz.km_beginn,
            [Messpunkt(t.datum, t.km, t.id) for t in self.tankungen]
            + [Messpunkt(lv.datum, lv.km, lv.id) for lv in self.ladungen]
            + [Messpunkt(p.datum, p.km, p.id) for p in self.posten if p.km is not None],
        )
        if besitz.km_ende is not None and beendet(besitz, heute):
            self.kilometer.messpunkte.append(
                Messpunkt(besitz.ende, besitz.km_ende, besitz.id, ende=True)
            )
        self.kurve = None
        if besitz.art == "kauf":
            self.kurve = Restwertkurve(
                besitz, daten.restwerte, beendet(besitz, heute), naechster
            )

    def zaehlende_tankungen(self, stichtag: date) -> list[Tankung]:
        """Bei beendetem Besitz zählen alle zugeordneten Belege."""
        if beendet(self.besitz, stichtag):
            return self.tankungen
        return [t for t in self.tankungen if t.datum <= stichtag]

    def zaehlende_ladungen(self, stichtag: date) -> list[Ladung]:
        if beendet(self.besitz, stichtag):
            return self.ladungen
        return [lv for lv in self.ladungen if lv.datum <= stichtag]

    def gebuchte_posten(self, stichtag: date) -> list[Kostenposten]:
        alle = beendet(self.besitz, stichtag)
        return [
            p
            for p in self.posten
            if p.status == "gebucht" and (alle or p.datum <= stichtag)
        ]

    def kategorien(self, stichtag: date) -> dict[str, Kategoriewert]:
        return kosten.kategorien(
            self.gebuchte_posten(stichtag),
            self.zaehlende_tankungen(stichtag),
            stichtag,
            beendet(self.besitz, stichtag),
            self.zaehlende_ladungen(stichtag),
        )

    def unterarten(self, tag: date) -> dict[str, dict[str, Kategoriewert]]:
        """Aufteilung der Posten am Ende eines Tages."""
        if tag < self.besitz.beginn:
            return {}
        return kosten.unterarten(
            self.gebuchte_posten(tag),
            tag,
            beendet(self.besitz, tag),
            self.kategorien(tag),
        )

    def wertverlust(self, stichtag: date) -> Wertverlustwerte:
        if self.kurve is None:
            return Wertverlustwerte(None, None, None)
        return self.kurve.werte_am(stichtag, beendet(self.besitz, stichtag))

    def verbrauch(self, stichtag: date):
        return verbrauch.verbrauchswerte(
            [t for t in self.tankungen if t.datum <= stichtag],
            self.fahrzeug.tankvolumen_ml,
        )

    def strom(
        self, stichtag: date, segmente: Sequence[Segment]
    ) -> tuple[Stromwerte | None, Mischwerte | None, list[Hinweis]]:
        """Stromwerte, Mischwerte und Meldungen aus den Ladungen."""
        fahrzeug = self.fahrzeug
        if fahrzeug.antrieb not in ("elektro", "phev"):
            return None, None, []
        ladungen = [lv for lv in self.ladungen if lv.datum <= stichtag]
        meldungen = [] if ladungen else [Hinweis("ladungen_fehlen")]
        if fahrzeug.antrieb == "elektro":
            werte, weitere = strom.stromwerte(
                ladungen,
                fahrzeug.akku_netto_wh,
                fahrzeug.min_strecke_extremwerte_km,
                self.besitz.km_beginn,
            )
            return werte, None, meldungen + weitere
        preis = strom.preis_je_kwh(ladungen)
        mix = strom.mischwerte(
            ladungen, self.tankungen, segmente, fahrzeug.akku_netto_wh
        )
        return Stromwerte([], None, False, None, None, preis), mix, meldungen

    def stand(
        self, tag: date, stichtag: date
    ) -> tuple[dict[str, Kategoriewert], int | None, int]:
        """Kategorien, Wertverlust und Kilometerstand am Ende eines Tages."""
        if tag < self.besitz.beginn:
            leer = dict.fromkeys(kosten.KATEGORIEN, Kategoriewert(0, 0))
            verlust = None if self.kurve is None else 0
            return leer, verlust, self.besitz.km_beginn
        return (
            self.kategorien(tag),
            self.wertverlust(tag).wertverlust_cent,
            self.kilometer.km_am(tag, stichtag),
        )

    def abschnitt(
        self, von: date, bis: date, stichtag: date, segmente: Sequence[Segment]
    ) -> _Abschnitt:
        """Differenz der Stände und die Verbräuche, die im Abschnitt enden."""
        alt, verlust_alt, km_alt = self.stand(von - timedelta(days=1), stichtag)
        neu, verlust_neu, km_neu = self.stand(bis, stichtag)
        werte = {
            name: Kategoriewert(
                neu[name].gezahlt_cent - alt[name].gezahlt_cent,
                neu[name].angerechnet_cent - alt[name].angerechnet_cent,
            )
            for name in kosten.KATEGORIEN
        }
        datum_je_tankung = {t.id: t.datum for t in self.tankungen}
        darin = [s for s in segmente if von <= datum_je_tankung[s.ende_id] <= bis]
        fahrzeug = self.fahrzeug
        ladungen = [lv for lv in self.ladungen if lv.datum <= stichtag]
        return _Abschnitt(
            kategorien=werte,
            wertverlust_cent=None if verlust_neu is None else verlust_neu - verlust_alt,
            km=km_neu - km_alt,
            real_l_100km=verbrauch.real(darin),
            real_kwh_100km=strom.verbrauch_im_zeitraum(
                ladungen, fahrzeug.akku_netto_wh, von, bis
            )
            if fahrzeug.antrieb == "elektro"
            else None,
            mix=strom.mischwerte(
                ladungen, self.tankungen, darin, fahrzeug.akku_netto_wh
            )
            if fahrzeug.antrieb == "phev"
            else None,
        )

    def fahrleistung_jahr(
        self, von: date, bis: date, stichtag: date, km: int
    ) -> Decimal | None:
        """Kilometer je Tage bis zur letzten Messung, höchstens bis `bis`."""
        punkte = self.kilometer.gueltige(stichtag)
        ende = min(bis, punkte[-1].datum)
        # Außer dem Beginn muss eine Messung vorliegen.
        if len(punkte) == 1 or ende < von:
            return None
        return satz(Fraction(km, besitztage(von, ende)) * TAGE_JE_JAHR)

    def kennzahlen(self, stichtag: date) -> Kennzahlen:
        besitz = self.besitz
        ist_beendet = beendet(besitz, stichtag)
        offenes_ende = (
            besitz.ende if besitz.ende is not None and besitz.ende > stichtag else None
        )
        km = self.kilometer.werte(stichtag, offenes_ende)
        tage = besitztage(besitz.beginn, stichtag)
        verbrauchswerte, meldungen = self.verbrauch(stichtag)

        meldungen += km_monotonie(self.kilometer.bis(stichtag))
        meldungen += kosten.hinweise(
            self.gebuchte_posten(stichtag),
            [
                *self.zaehlende_tankungen(stichtag),
                *self.zaehlende_ladungen(stichtag),
            ],
        )
        if self.kurve is not None:
            meldungen += self.kurve.hinweise(stichtag, ist_beendet)
        if besitz.art == "leasing_miete" and besitz.km_modell is not None:
            meldungen.append(Hinweis("nachzahlung_nicht_berechnet"))
        stromwerte, mix, weitere = self.strom(stichtag, verbrauchswerte.segmente)
        meldungen += weitere

        return Kennzahlen(
            fahrzeug_id=self.fahrzeug.id,
            besitz_id=besitz.id,
            stichtag=stichtag,
            beendet=ist_beendet,
            zeit=Zeitwerte(tage, besitzmonate(besitz.beginn, stichtag)),
            km=km,
            kosten=kosten.kostenwerte(
                self.kategorien(stichtag),
                self.wertverlust(stichtag),
                [p for p in self.posten if p.status == "offen"],
                tage,
                km.gefahren,
            ),
            verbrauch=verbrauchswerte,
            strom=stromwerte,
            mix=mix,
            hinweise=sorted(set(meldungen), key=lambda h: (h.code, h.bezug_id or "")),
        )


def _massgeblich(
    daten: Fahrzeugdaten, heute: date, stichtag: date | None = None
) -> tuple[_Auswertung, date]:
    """Besitz mit dem spätesten Beginn und der für ihn geltende Stichtag."""
    if stichtag is not None and stichtag > heute:
        raise UngueltigeEingabe("Der Stichtag liegt in der Zukunft.")
    bis = heute if stichtag is None else stichtag
    begonnen = [b for b in daten.besitze if b.beginn <= bis]
    if not begonnen:
        raise UngueltigeEingabe("Zu diesem Tag gibt es keinen Besitz.")
    besitz = max(begonnen, key=lambda b: (b.beginn, b.id))
    if beendet(besitz, bis):
        bis = besitz.ende
    return _Auswertung(daten, besitz, heute), bis


def kennzahlen(
    daten: Fahrzeugdaten, heute: date, stichtag: date | None = None
) -> Kennzahlen:
    """Alle Kennzahlen eines Fahrzeugs zum Stichtag."""
    auswertung, bis = _massgeblich(daten, heute, stichtag)
    werte = auswertung.kennzahlen(bis)
    # Nur hier: `verlauf` rechnet je Punkt und braucht keine Aufteilung.
    kosten_werte = replace(werte.kosten, unterarten=auswertung.unterarten(bis))
    return replace(werte, kosten=kosten_werte)


def warnung_ab(daten: Fahrzeugdaten, heute: date, unten_km: int, tage: int) -> int:
    """Kleinster km-Stand, dessen Sprung nach `tage` Tagen auffällt."""
    je_tag = None
    if any(b.beginn <= heute for b in daten.besitze):
        auswertung, stichtag = _massgeblich(daten, heute)
        if besitztage(auswertung.besitz.beginn, stichtag) >= _WARNUNG_BESITZTAGE:
            je_tag = auswertung.kilometer.werte(stichtag, None).fahrleistung_tag
    if je_tag is None:
        je_tag = _WARNUNG_KM_JE_TAG
    grenze = max(_WARNUNG_SPRUNG_KM, _WARNUNG_FAKTOR * Fraction(je_tag) * max(tage, 1))
    return unten_km + floor(grenze) + 1


def tankungsliste(daten: Fahrzeugdaten, heute: date) -> list[Tankungszeile]:
    """Tankungen des maßgeblichen Besitzes mit Werten je Zeile."""
    auswertung, stichtag = _massgeblich(daten, heute)
    werte, _ = auswertung.verbrauch(stichtag)
    je_ende = {s.ende_id: s for s in werte.segmente}
    stuecke = {z.ende_id: z for z in werte.zwischenstuecke}

    zeilen = []
    vorher = auswertung.besitz.km_beginn
    tankungen = [t for t in auswertung.tankungen if t.datum <= stichtag]
    for nummer, t in enumerate(tankungen, start=1):
        segment = je_ende.get(t.id)
        stueck = stuecke.get(t.id) if segment is None else None
        abweichung = None
        if segment is not None and segment.anzeige is not None:
            abweichung = satz(
                Fraction(segment.anzeige) - Fraction(segment.menge_ml, 10 * segment.km)
            )
        zeilen.append(
            Tankungszeile(
                nummer=nummer,
                tankung_id=t.id,
                gefahren=t.km - vorher,
                cent_je_liter=satz(Fraction(t.betrag_cent * 1000, t.menge_ml)),
                l_100km=(
                    segment.l_100km
                    if segment is not None
                    else None
                    if stueck is None
                    else stueck.l_100km
                ),
                abweichung=abweichung,
                aus_fuellstand=stueck is not None and stueck.aus_fuellstand,
                ausgeschlossen=None if stueck is None else stueck.ausgeschlossen,
                gemerkt=segment is not None and segment.gemerkt,
            )
        )
        vorher = t.km
    return zeilen


def ladungsliste(daten: Fahrzeugdaten, heute: date) -> list[Ladungszeile]:
    """Ladungen des maßgeblichen Besitzes mit Werten je Zeile."""
    auswertung, stichtag = _massgeblich(daten, heute)
    werte, _, _ = auswertung.strom(stichtag, [])
    je_ende = {} if werte is None else {s.ende_id: s for s in werte.segmente}

    zeilen = []
    vorher = auswertung.besitz.km_beginn
    ladungen = [lv for lv in auswertung.ladungen if lv.datum <= stichtag]
    akku_wh = auswertung.fahrzeug.akku_netto_wh
    # Die Werte eines Ladestopps stehen an seiner letzten Ladung.
    stopps = strom.ladestopps(ladungen)
    stopp_je_ende = {s.id: (i, s) for i, s in enumerate(stopps)}
    ab_reset = strom.abweichungen_ab_reset(
        ladungen,
        akku_wh,
        auswertung.fahrzeug.min_strecke_extremwerte_km,
        auswertung.besitz.km_beginn,
    )
    for nummer, lv in enumerate(ladungen, start=1):
        segment = je_ende.get(lv.id)
        abweichung = None
        ausgeschlossen = None if segment is None else segment.ausgeschlossen
        if lv.id not in stopp_je_ende:
            ausgeschlossen = "ladestopp"
        elif segment is not None and segment.kwh_100km is not None:
            i, stopp = stopp_je_ende[lv.id]
            if segment.start_id == stopps[i - 1].id:
                abweichung = strom.abweichung_ab_laden(stopps[i - 1], stopp, akku_wh)
        zeilen.append(
            Ladungszeile(
                nummer=nummer,
                ladung_id=lv.id,
                gefahren=lv.km - vorher,
                wh=lv.wh,
                cent_je_kwh=strom.preis_je_kwh([lv]),
                kwh_100km=None if segment is None else segment.kwh_100km,
                abweichung=abweichung,
                ausgeschlossen=ausgeschlossen,
                abweichung_ab_reset=ab_reset.get(lv.id),
            )
        )
        vorher = lv.km
    return zeilen


def _monatsletzte(von: date, vor: date) -> list[date]:
    """Alle Monatsletzten ab `von` und vor `vor`."""
    ergebnis = []
    jahr, monat = von.year, von.month
    while (letzter := tag_im_monat(jahr, monat, 31)) < vor:
        ergebnis.append(letzter)
        jahr, monat = (jahr + 1, 1) if monat == 12 else (jahr, monat + 1)
    return ergebnis


def verlauf(daten: Fahrzeugdaten, heute: date) -> list[Verlaufspunkt]:
    """Punkte an den Monatsletzten und am Stichtag ab der Mindeststrecke."""
    auswertung, stichtag = _massgeblich(daten, heute)
    punkte = []
    for tag in [*_monatsletzte(auswertung.besitz.beginn, stichtag), stichtag]:
        werte = auswertung.kennzahlen(tag)
        if werte.km.gefahren < auswertung.fahrzeug.mindest_km_verlauf:
            continue
        punkte.append(
            Verlaufspunkt(
                datum=tag,
                gefahren=werte.km.gefahren,
                gesamt_cent=werte.kosten.gesamt_cent,
                gesamt_ohne_wertverlust_cent=werte.kosten.gesamt_ohne_wertverlust_cent,
                je_km=werte.kosten.je_km["gesamt"],
                je_km_ohne_wertverlust=werte.kosten.je_km["gesamt_ohne_wertverlust"],
            )
        )
    return punkte


def km_verlauf(daten: Fahrzeugdaten, heute: date) -> list[Kilometerpunkt]:
    """Höchster zählender km-Stand je Tag ab der Übernahme."""
    auswertung, stichtag = _massgeblich(daten, heute)
    je_tag = {p.datum: p.km for p in auswertung.kilometer.gueltige(stichtag)}
    return [Kilometerpunkt(datum, km) for datum, km in je_tag.items()]


def kalenderjahre(daten: Fahrzeugdaten, heute: date) -> list[Jahreswerte]:
    """Je Jahr die Differenz der Stände am Anfang und am Ende."""
    auswertung, stichtag = _massgeblich(daten, heute)
    beginn = auswertung.besitz.beginn
    abschnitte = [
        (jahr, max(date(jahr, 1, 1), beginn), min(date(jahr, 12, 31), stichtag))
        for jahr in range(beginn.year, stichtag.year + 1)
    ]
    return _jahreswerte(auswertung, stichtag, abschnitte)


def besitzjahre(daten: Fahrzeugdaten, heute: date) -> list[Jahreswerte]:
    """Wie `kalenderjahre`, aber ab der Übernahme gezählt; `jahr` läuft ab 1."""
    auswertung, stichtag = _massgeblich(daten, heute)
    beginn = auswertung.besitz.beginn
    abschnitte = []
    nummer, von = 1, beginn
    while von <= stichtag:
        naechster = tag_im_monat(beginn.year + nummer, beginn.month, beginn.day)
        abschnitte.append((nummer, von, min(naechster - timedelta(days=1), stichtag)))
        nummer, von = nummer + 1, naechster
    return _jahreswerte(auswertung, stichtag, abschnitte)


def _jahreswerte(
    auswertung: _Auswertung, stichtag: date, abschnitte: list[tuple[int, date, date]]
) -> list[Jahreswerte]:
    segmente = auswertung.verbrauch(stichtag)[0].segmente
    jahre = []
    for jahr, von, bis in abschnitte:
        teil = auswertung.abschnitt(von, bis, stichtag, segmente)
        summen = kosten.bloecke(teil.kategorien, teil.wertverlust_cent)
        tage = (bis - von).days + 1
        km = teil.km
        real = teil.real_l_100km
        gesamt, ohne = summen["gesamt"], summen["gesamt_ohne_wertverlust"]
        jahre.append(
            Jahreswerte(
                jahr=jahr,
                von=von,
                bis=bis,
                tage=tage,
                km=km,
                kategorien=teil.kategorien,
                wertverlust_cent=teil.wertverlust_cent,
                unterhalt_cent=summen["unterhalt"],
                unterhalt_ohne_wertverlust_cent=summen["unterhalt_ohne_wertverlust"],
                energie_cent=summen["energie"],
                gesamt_cent=gesamt,
                gesamt_ohne_wertverlust_cent=ohne,
                je_km=satz(Fraction(gesamt, km)) if km else None,
                je_km_ohne_wertverlust=satz(Fraction(ohne, km)) if km else None,
                je_monat=satz(Fraction(gesamt, tage) * TAGE_JE_MONAT),
                je_monat_ohne_wertverlust=satz(Fraction(ohne, tage) * TAGE_JE_MONAT),
                liter_ml=sum(
                    t.menge_ml for t in auswertung.tankungen if von <= t.datum <= bis
                ),
                real_l_100km=None if real is None else satz(real),
                geladen_wh=sum(
                    lv.wh for lv in auswertung.ladungen if von <= lv.datum <= bis
                ),
                real_kwh_100km=teil.real_kwh_100km,
                mix=teil.mix,
            )
        )
    return jahre


def zeitraum(
    daten: Fahrzeugdaten, heute: date, von: date | None, bis: date | None
) -> Zeitraumwerte | None:
    """Werte zwischen zwei Tagen, auf den Besitz begrenzt; sonst `None`."""
    if not any(b.beginn <= heute for b in daten.besitze):
        return None
    auswertung, stichtag = _massgeblich(daten, heute)
    beginn = auswertung.besitz.beginn
    von = beginn if von is None else max(von, beginn)
    bis = stichtag if bis is None else min(bis, stichtag)
    if von > bis:
        return None

    segmente = auswertung.verbrauch(stichtag)[0].segmente
    teil = auswertung.abschnitt(von, bis, stichtag, segmente)
    tage = besitztage(von, bis)
    werte = kosten.kostenwerte(
        teil.kategorien,
        replace(auswertung.wertverlust(bis), wertverlust_cent=teil.wertverlust_cent),
        [],
        tage,
        teil.km,
    )
    werte = replace(
        werte,
        unterarten=kosten.unterarten_differenz(
            auswertung.unterarten(bis),
            auswertung.unterarten(von - timedelta(days=1)),
        ),
    )
    fahrleistung = None
    if tage >= _MINDEST_TAGE:
        fahrleistung = auswertung.fahrleistung_jahr(von, bis, stichtag, teil.km)
    else:
        leer = dict.fromkeys(werte.je_tag)
        werte = replace(werte, je_tag=leer, je_monat=leer, je_jahr=leer)

    fahrzeug = auswertung.fahrzeug
    real = teil.real_l_100km
    return Zeitraumwerte(
        fahrzeug_id=fahrzeug.id,
        aktiv=not beendet(auswertung.besitz, heute),
        von=von,
        bis=bis,
        zeit=Zeitwerte(tage, besitzmonate(von, bis)),
        km=Zeitraumkilometer(teil.km, fahrleistung),
        kosten=werte,
        verbrauch=Zeitraumverbrauch(None if real is None else satz(real)),
        strom=Zeitraumstrom(teil.real_kwh_100km, fahrzeug.akku_netto_wh is None)
        if fahrzeug.antrieb == "elektro"
        else None,
        mix=teil.mix,
    )


def vergleich(liste: Sequence[Fahrzeugdaten], heute: date) -> list[Kennzahlen]:
    """Kennzahlen mehrerer Fahrzeuge in der übergebenen Reihenfolge."""
    return [kennzahlen(daten, heute) for daten in liste]


def _haushaltssumme(werte: Sequence[Zeitraumwerte], bis: date) -> Haushaltssumme | None:
    if not werte:
        return None
    von = min(z.von for z in werte)
    gesamt = sum(z.kosten.gesamt_cent for z in werte)
    ohne = sum(z.kosten.gesamt_ohne_wertverlust_cent for z in werte)
    tage = besitztage(von, bis)

    def je_monat(cent: int) -> Decimal | None:
        if tage < _MINDEST_TAGE:
            return None
        return satz(Fraction(cent, tage) * TAGE_JE_MONAT)

    return Haushaltssumme(
        von=von,
        bis=bis,
        fahrzeuge=len(werte),
        gesamt_cent=gesamt,
        gesamt_ohne_wertverlust_cent=ohne,
        energie_cent=sum(z.kosten.energie_cent for z in werte),
        gefahren=sum(z.km.gefahren for z in werte),
        je_monat=je_monat(gesamt),
        je_monat_ohne_wertverlust=je_monat(ohne),
    )


def haushalt(
    liste: Sequence[Fahrzeugdaten], heute: date, von: date | None, bis: date | None
) -> Haushaltswerte:
    """Summen des Zeitraums über die aktiven und über alle Fahrzeuge."""
    ende = heute if bis is None else min(bis, heute)
    werte = [
        z for daten in liste if (z := zeitraum(daten, heute, von, bis)) is not None
    ]
    return Haushaltswerte(
        aktive=_haushaltssumme([z for z in werte if z.aktiv], ende),
        alle=_haushaltssumme(werte, ende),
    )
