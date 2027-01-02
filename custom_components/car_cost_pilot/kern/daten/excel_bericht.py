"""Excel-Bericht je Fahrzeug: nur Werte, keine Formeln.

Reine Aufbereitung ohne Datenbank und ohne Home Assistant. `erzeugen` bekommt
bereits gefilterte Daten in JSON-Form und läuft außerhalb des Event-Loops.
Überschriften liefert die Oberfläche in ihrer Sprache; die Schlüssel sind fest.
"""

from __future__ import annotations

import io
import re
from collections.abc import Callable, Iterable, Mapping
from datetime import date, datetime, tzinfo
from decimal import Decimal
from typing import Any

BLAETTER = (
    "blatt_uebersicht",
    "blatt_jahre",
    "blatt_kosten",
    "blatt_positionen",
    "blatt_tankungen",
    "blatt_ladungen",
    "blatt_werte",
)
KATEGORIEN = (
    "tanken laden versicherung behoerde wartung tuning pflege leasing_miete"
    " dienstwagen sonstiges einnahme einnahme_energie"
).split()
_AUFZAEHLUNGEN = {
    "kat": KATEGORIEN,
    "antrieb": ("verbrenner", "hev", "phev", "elektro"),
    "kraftstoff": ("benzin", "diesel", "lpg", "cng", "strom"),
    "ladeart": ("ac", "dc"),
    "quelle": ("schaetzung", "dat_schwacke", "haendlerangebot"),
}
TEXTE = frozenset(
    BLAETTER
    + tuple(f"{art}_{wert}" for art, werte in _AUFZAEHLUNGEN.items() for wert in werte)
    + tuple(
        (
            "abschnitt_fahrzeug abschnitt_kosten abschnitt_nutzung angerechnet"
            " anzeige anzeige_laden baujahr beginn betrag bezeichnung"
            " datum durchgefuehrt_von ende fahrleistung fin"
            " fuellstand gefahren gesamt gesamt_ohne gezahlt hersteller hinweis"
            " ja jahr je_100km je_jahr je_monat kategorie kaufpreis kennzeichen"
            " km km_beginn km_ende kommentar kraftstoffart kurs land leistung_bis"
            " leistung_von material menge modell nummer original position"
            " preis rate soc_nach soc_vor sorte stand tags uhrzeit unterart"
            " verbrauch verbrauch_strom verkaufspreis voll vor_uebernahme noch_nicht"
            " waehrung wert wertverlust wertquelle antriebsart ladeart"
        ).split()
    )
)
MAX_TEXT = 60

_EURO = '#,##0.00 "€"'
_JE_100 = '#,##0.00 "€/100 km"'
_KM = '#,##0 "km"'
# Eingebautes Format 14: Excel zeigt es in der Schreibweise des eigenen Landes.
_DATUM = "mm-dd-yy"
_ZEIT = "hh:mm"
_PROZENT = '0 "%"'
_GANZ = "0"
_KURS = "0.000000"
# Steuerzeichen, die das Dateiformat nicht zulässt
_VERBOTEN = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]")


def _cent(wert: Any) -> Decimal | None:
    return None if wert is None else Decimal(wert) / 100


def _tausendstel(wert: Any) -> Decimal | None:
    return None if wert is None else Decimal(wert) / 1000


def _zahl(wert: Any) -> Decimal | None:
    return None if wert is None else Decimal(wert)


def _tag(wert: str | None) -> date | None:
    return None if wert is None else date.fromisoformat(wert)


Spalte = tuple[str, int, str | None, Callable[[Mapping[str, Any]], Any]]


class _Mappe:
    """Dünne Hülle um openpyxl; einzige Stelle, die Zellen schreibt."""

    def __init__(self, texte: Mapping[str, str]) -> None:
        # Erst hier geladen: Der Bericht ist selten, das Paket belegt Speicher.
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Font, PatternFill

        self.texte = texte
        self.mappe = Workbook()
        self.mappe.remove(self.mappe.active)
        self.fett = Font(name="Calibri", size=11, bold=True)
        self.gross = Font(name="Calibri", size=14, bold=True)
        self.kopf = PatternFill("solid", fgColor="E8EEF2")
        self.umbruch = Alignment(wrap_text=True, vertical="top")
        self.zahlkopf = Alignment(wrap_text=True, vertical="top", horizontal="right")
        self.rechts = Alignment(horizontal="right")

    def blatt(self, schluessel: str, breiten: Iterable[int]) -> Any:
        blatt = self.mappe.create_sheet(self.texte[schluessel])
        for nummer, breite in enumerate(breiten):
            blatt.column_dimensions[chr(65 + nummer)].width = breite
        blatt.page_setup.orientation = "landscape"
        blatt.page_setup.fitToWidth = 1
        blatt.page_setup.fitToHeight = 0
        blatt.sheet_properties.pageSetUpPr.fitToPage = True
        return blatt

    def zelle(
        self, blatt: Any, zeile: int, spalte: int, wert: Any, form: str | None = None
    ) -> Any:
        zelle = blatt.cell(zeile, spalte)
        if wert is None:
            return zelle
        if isinstance(wert, str):
            zelle.value = _VERBOTEN.sub("", wert)
            # Text bleibt Text, auch mit führendem =, +, - oder @.
            zelle.data_type = "s"
            zelle.quotePrefix = True
            return zelle
        zelle.value = wert
        zelle.number_format = form or "General"
        return zelle

    def tabelle(
        self, schluessel: str, spalten: list[Spalte], zeilen: list[Mapping[str, Any]]
    ) -> None:
        """Blatt mit Kopfzeile, Filter und fixiertem Kopf; leer entfällt es."""
        if not zeilen:
            return
        # Spalten ohne einen einzigen Wert fehlen.
        werte = [[hole(zeile) for *_, hole in spalten] for zeile in zeilen]
        belegt = [
            i
            for i in range(len(spalten))
            if any(zeile[i] not in (None, "") for zeile in werte)
        ]
        blatt = self.blatt(schluessel, (spalten[i][1] for i in belegt))
        for nummer, i in enumerate(belegt, start=1):
            kopf = self.zelle(blatt, 1, nummer, self.texte[spalten[i][0]])
            kopf.font, kopf.fill = self.fett, self.kopf
            kopf.alignment = self.zahlkopf if spalten[i][2] else self.umbruch
        for reihe, zeile in enumerate(werte, start=2):
            for nummer, i in enumerate(belegt, start=1):
                self.zelle(blatt, reihe, nummer, zeile[i], spalten[i][2])
        blatt.freeze_panes = "A2"
        blatt.auto_filter.ref = blatt.dimensions
        blatt.print_title_rows = "1:1"

    def daten(self) -> bytes:
        puffer = io.BytesIO()
        self.mappe.save(puffer)
        return puffer.getvalue()


def _liste(werte: Iterable[str] | None) -> str | None:
    return ", ".join(werte or ()) or None


def _uebersicht(m: _Mappe, d: Mapping[str, Any], einheit: str) -> None:
    t = m.texte
    f, b, k = d["fahrzeug"], d["besitz"], d["kennzahlen"]
    kosten, km = k["kosten"], k["km"]
    blatt = m.blatt("blatt_uebersicht", (34, 22, 18, 20))
    zeile = 1

    def titel(text: str, *spalten: str) -> None:
        nonlocal zeile
        zeile += 1
        for nummer, inhalt in enumerate((text, *spalten), start=1):
            kopf = m.zelle(blatt, zeile, nummer, t[inhalt])
            kopf.font, kopf.fill = m.fett, m.kopf
            if nummer > 1:
                kopf.alignment = m.rechts
        zeile += 1

    def paar(schluessel: str, *werte: tuple[Any, str | None]) -> None:
        nonlocal zeile
        if all(wert is None for wert, _ in werte):
            return
        m.zelle(blatt, zeile, 1, t[schluessel])
        for nummer, (wert, form) in enumerate(werte, start=2):
            m.zelle(blatt, zeile, nummer, wert, form).alignment = m.rechts
        zeile += 1

    blatt.page_setup.orientation = "portrait"
    m.zelle(blatt, 1, 1, f["name"]).font = m.gross

    titel("abschnitt_fahrzeug")
    paar("stand", (_tag(k["stichtag"]), _DATUM))
    for feld in ("hersteller", "modell", "kennzeichen", "fin"):
        paar(feld, (f.get(feld), None))
    paar("baujahr", (f.get("baujahr"), _GANZ))
    paar("antriebsart", (t[f"antrieb_{f['antrieb']}"], None))
    paar("kraftstoffart", (t[f"kraftstoff_{f['kraftstoffart']}"], None))
    paar("beginn", (_tag(b["beginn"]), _DATUM))
    paar("ende", (_tag(b.get("ende")), _DATUM))
    paar("km_beginn", (b["km_beginn"], _KM))
    paar("km_ende", (b["km_ende"], _KM))
    paar("kaufpreis", (_cent(b.get("kaufpreis_cent")), _EURO))
    paar("verkaufspreis", (_cent(b.get("verkaufspreis_cent")), _EURO))
    paar("rate", (_cent(b.get("rate_cent")), _EURO))

    titel("abschnitt_kosten", "gezahlt", "angerechnet", "je_100km")
    gefahren = km["gefahren"]

    def kostenzeile(schluessel: str, gezahlt: Any, angerechnet: Any) -> None:
        je = Decimal(angerechnet) / gefahren if gefahren else None
        paar(
            schluessel,
            (_cent(gezahlt), _EURO),
            (_cent(angerechnet), _EURO),
            (je, _JE_100),
        )

    for name in KATEGORIEN:
        wert = kosten["kategorien"].get(name)
        if wert is not None and (wert["gezahlt_cent"] or wert["angerechnet_cent"]):
            kostenzeile(f"kat_{name}", wert["gezahlt_cent"], wert["angerechnet_cent"])
    if kosten["wertverlust"]["wertverlust_cent"] is not None:
        kostenzeile("wertverlust", None, kosten["wertverlust"]["wertverlust_cent"])
    kostenzeile("gesamt", None, kosten["gesamt_cent"])
    for nummer in range(1, 5):
        blatt.cell(zeile - 1, nummer).font = m.fett
    kostenzeile("gesamt_ohne", None, kosten["gesamt_ohne_wertverlust_cent"])
    paar("je_monat", (None, None), (_cent(kosten["je_monat"]["gesamt"]), _EURO))
    paar("je_jahr", (None, None), (_cent(kosten["je_jahr"]["gesamt"]), _EURO))

    titel("abschnitt_nutzung")
    paar("km", (km["km_aktuell"], _KM))
    paar("gefahren", (gefahren, _KM))
    paar("fahrleistung", (_zahl(km["fahrleistung_jahr"]), _KM))
    je100 = f'0.00 "{einheit}/100 km"'
    mix, strom = k["mix"], k["strom"]
    kraftstoff = mix["l_100km"] if mix else k["verbrauch"]["real_l_100km"]
    paar("verbrauch", (_zahl(kraftstoff), je100))
    kwh = mix["kwh_100km"] if mix else strom and strom["real_kwh_100km"]
    paar("verbrauch_strom", (_zahl(kwh), '0.0 "kWh/100 km"'))


def _jahre(m: _Mappe, d: Mapping[str, Any], einheit: str) -> None:
    def kategorie(name: str) -> Callable[[Mapping[str, Any]], Any]:
        def hole(jahr: Mapping[str, Any]) -> Decimal | None:
            wert = jahr["kategorien"].get(name)
            return _cent(wert["angerechnet_cent"]) if wert else None

        return hole

    def strom(jahr: Mapping[str, Any]) -> Any:
        mix = jahr["mix"]
        return _zahl(mix["kwh_100km"] if mix else jahr["real_kwh_100km"])

    def kraftstoff(jahr: Mapping[str, Any]) -> Any:
        mix = jahr["mix"]
        return _zahl(mix["l_100km"] if mix else jahr["real_l_100km"])

    belegt = {
        name
        for jahr in d["kalenderjahre"]
        for name, wert in jahr["kategorien"].items()
        if wert["angerechnet_cent"]
    }
    spalten: list[Spalte] = [
        ("jahr", 8, _GANZ, lambda j: j["jahr"]),
        ("leistung_von", 12, _DATUM, lambda j: _tag(j["von"])),
        ("leistung_bis", 12, _DATUM, lambda j: _tag(j["bis"])),
        ("gefahren", 12, _KM, lambda j: j["km"]),
        ("verbrauch", 16, f'0.00 "{einheit}/100 km"', kraftstoff),
        ("verbrauch_strom", 18, '0.0 "kWh/100 km"', strom),
        *(
            (f"kat_{name}", 15, _EURO, kategorie(name))
            for name in KATEGORIEN
            if name in belegt
        ),
        ("wertverlust", 15, _EURO, lambda j: _cent(j["wertverlust_cent"])),
        ("gesamt", 15, _EURO, lambda j: _cent(j["gesamt_cent"])),
        ("je_100km", 18, _JE_100, lambda j: _zahl(j["je_km"])),
        ("je_monat", 15, _EURO, lambda j: _cent(j["je_monat"])),
    ]
    m.tabelle("blatt_jahre", spalten, d["kalenderjahre"])


def _hinweis(m: _Mappe, d: Mapping[str, Any], tag: str) -> str | None:
    """Warum die Zeile nicht in den Kennzahlen zählt."""
    if tag < d["besitz"]["beginn"]:
        return m.texte["vor_uebernahme"]
    kennzahlen = d["kennzahlen"]
    if not kennzahlen["beendet"] and tag > kennzahlen["stichtag"]:
        return m.texte["noch_nicht"]
    return None


def _kosten(m: _Mappe, d: Mapping[str, Any]) -> None:
    t = m.texte
    posten = sorted(d["kostenposten"], key=lambda p: (p["datum"], p["id"]))
    m.tabelle(
        "blatt_kosten",
        [
            ("datum", 12, _DATUM, lambda p: _tag(p["datum"])),
            ("km", 16, _KM, lambda p: p["km"]),
            ("kategorie", 20, None, lambda p: t[f"kat_{p['kategorie']}"]),
            ("unterart", 16, None, lambda p: p["unterart"]),
            ("bezeichnung", 30, None, lambda p: p["bezeichnung"]),
            ("betrag", 13, _EURO, lambda p: _cent(p["betrag_cent"])),
            ("leistung_von", 12, _DATUM, lambda p: _tag(p["leistung_von"])),
            ("leistung_bis", 12, _DATUM, lambda p: _tag(p["leistung_bis"])),
            ("durchgefuehrt_von", 22, None, lambda p: p["durchgefuehrt_von"]),
            ("material", 22, None, lambda p: p["material"]),
            ("kommentar", 40, None, lambda p: p["bemerkung"]),
            ("tags", 16, None, lambda p: _liste(p["tags"])),
            ("hinweis", 16, None, lambda p: _hinweis(m, d, p["datum"])),
        ],
        posten,
    )
    m.tabelle(
        "blatt_positionen",
        [
            ("datum", 12, _DATUM, lambda p: _tag(p["datum"])),
            ("bezeichnung", 30, None, lambda p: p["beleg"]),
            ("position", 30, None, lambda p: p["bezeichnung"]),
            ("material", 22, None, lambda p: p.get("material")),
            ("betrag", 13, _EURO, lambda p: _cent(p["betrag_cent"])),
        ],
        [
            position | {"datum": p["datum"], "beleg": p["bezeichnung"]}
            for p in posten
            for position in p["positionen"] or ()
        ],
    )


def _belege(m: _Mappe, d: Mapping[str, Any], einheit: str, zone: tzinfo) -> None:
    t = m.texte

    def zeit(feld: str) -> Callable[[Mapping[str, Any]], datetime]:
        # Excel kennt keine Zeitzonen: Ortszeit von Home Assistant.
        return lambda z: (
            datetime.fromisoformat(z[feld]).astimezone(zone).replace(tzinfo=None)
        )

    def hinweis(feld: str) -> Spalte:
        return (
            "hinweis",
            16,
            None,
            lambda z: _hinweis(m, d, zeit(feld)(z).date().isoformat()),
        )

    def gemeinsam(feld: str, je: str) -> list[Spalte]:
        return [
            ("nummer", 6, _GANZ, lambda z: z.get("nummer")),
            # Voller Zeitpunkt, gezeigt wird nur das Datum.
            ("datum", 12, _DATUM, zeit(feld)),
            ("uhrzeit", 9, _ZEIT, lambda z: zeit(feld)(z).time()),
            ("km", 16, _KM, lambda z: z["km"]),
            ("gefahren", 12, _KM, lambda z: z.get("gefahren")),
            ("menge", 14, f'#,##0.000 "{je}"', lambda z: _tausendstel(z["menge"])),
            ("betrag", 13, _EURO, lambda z: _cent(z["betrag_cent"])),
            ("preis", 14, f'0.000 "€/{je}"', lambda z: _cent(z.get("je"))),
        ]

    ende: list[Spalte] = [
        ("land", 7, None, lambda z: z["land"]),
        ("waehrung", 10, None, lambda z: z["waehrung"]),
        ("original", 14, "#,##0.00", lambda z: _cent(z["original_betrag_cent"])),
        ("kurs", 11, _KURS, lambda z: _zahl(z["kurs_eur"])),
        ("tags", 16, None, lambda z: _liste(z["tags"])),
        ("kommentar", 40, None, lambda z: z["kommentar"]),
    ]
    je100 = f'0.00 "{einheit}/100 km"'
    m.tabelle(
        "blatt_tankungen",
        [
            *gemeinsam("zeitpunkt", einheit),
            ("voll", 11, None, lambda z: t["ja"] if z["voll"] else None),
            ("fuellstand", 11, _PROZENT, lambda z: z["fuellstand_prozent"]),
            ("verbrauch", 16, je100, lambda z: _zahl(z.get("l_100km"))),
            ("anzeige", 16, je100, lambda z: _zahl(z["anzeige_verbrauch"])),
            ("sorte", 14, None, lambda z: z["kraftstoffsorte"]),
            *ende,
            hinweis("zeitpunkt"),
        ],
        [
            z | {"menge": z["menge_ml"], "je": z.get("cent_je_liter")}
            for z in _verbunden(
                d["tankungen"], d["tankungsliste"], "tankung_id", "zeitpunkt"
            )
        ],
    )
    m.tabelle(
        "blatt_ladungen",
        [
            *gemeinsam("start", "kWh"),
            (
                "ladeart",
                10,
                None,
                lambda z: t[f"ladeart_{z['ladeart']}"] if z["ladeart"] else None,
            ),
            ("soc_vor", 11, _PROZENT, lambda z: z["soc_vor"]),
            ("soc_nach", 11, _PROZENT, lambda z: z["soc_nach"]),
            (
                "verbrauch_strom",
                18,
                '0.0 "kWh/100 km"',
                lambda z: _zahl(z.get("kwh_100km")),
            ),
            (
                "anzeige",
                18,
                '0.0 "kWh/100 km"',
                lambda z: _zahl(z["anzeige_verbrauch"]),
            ),
            (
                "anzeige_laden",
                18,
                '0.0 "kWh/100 km"',
                lambda z: _zahl(z["anzeige_ab_laden"]),
            ),
            *ende,
            hinweis("start"),
        ],
        [
            z | {"menge": z.get("wh", z["wh_gemessen"]), "je": z.get("cent_je_kwh")}
            for z in _verbunden(d["ladungen"], d["ladungsliste"], "ladung_id", "start")
        ],
    )


def _verbunden(
    belege: list[dict], zeilen: list[dict], schluessel: str, zeit: str
) -> list[Mapping[str, Any]]:
    """Beleg und errechnete Werte, nach Zeitpunkt und Kilometerstand."""
    werte = {zeile[schluessel]: zeile for zeile in zeilen}
    verbunden = [beleg | werte.get(beleg["id"], {}) for beleg in belege]
    return sorted(
        verbunden, key=lambda z: (datetime.fromisoformat(z[zeit]), z["km"] or 0)
    )


def erzeugen(daten: Mapping[str, Any], texte: Mapping[str, str], zone: tzinfo) -> bytes:
    """Arbeitsmappe als Bytes. `texte` enthält genau die Schlüssel aus `TEXTE`."""
    m = _Mappe(texte)
    einheit = "kg" if daten["fahrzeug"]["kraftstoffart"] == "cng" else "L"
    _uebersicht(m, daten, einheit)
    _jahre(m, daten, einheit)
    _kosten(m, daten)
    _belege(m, daten, einheit, zone)
    m.tabelle(
        "blatt_werte",
        [
            ("datum", 12, _DATUM, lambda w: _tag(w["datum"])),
            ("wert", 14, _EURO, lambda w: _cent(w["wert_cent"])),
            (
                "wertquelle",
                22,
                None,
                lambda w: (
                    texte[f"quelle_{w['quelle_art']}"]
                    if f"quelle_{w['quelle_art']}" in texte
                    else None
                ),
            ),
        ],
        sorted(daten["restwerte"], key=lambda w: w["datum"]),
    )
    return m.daten()
