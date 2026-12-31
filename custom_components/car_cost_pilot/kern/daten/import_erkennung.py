"""Vorhandene Fahrzeuge und Belege beim Import wiedererkennen.

Vergeben wird nur für Zeilen, deren ID es noch nicht gibt. Läuft im Datenbank-Thread
und schreibt nichts.
"""

from __future__ import annotations

import re
import sqlite3
from collections import Counter
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, tzinfo
from decimal import Decimal
from typing import Any

from . import zugriff
from .fehler import NichtGefunden, UngueltigeDaten

_ID = re.compile(r"[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
NEU = "neu"
_BELEGE = ("besitz", "regel", "restwert", "tankung", "kostenposten", "ladung")
_DATUMSFELD = {
    "besitz": "beginn",
    "regel": "start",
    "restwert": "datum",
    "tankung": "zeitpunkt",
    "kostenposten": "datum",
    "ladung": "start",
}
# Nur der Tag zählt; die Uhrzeit darf abweichen.
_ZEITPUNKTE = frozenset({"zeitpunkt", "start_ladung", "ende_ladung"})
_FREITEXTE = frozenset(
    {
        "name",
        "hersteller",
        "modell",
        "bezeichnung",
        "kommentar",
        "bemerkung",
        "durchgefuehrt_von",
        "material",
        "ort_name",
        "tags",
        "merker",
        "notiz",
    }
)
# Verweise und vom Server geführte Werte
_OHNE_VERGLEICH = frozenset({"fahrzeug_id", "regel_id", "staffel_id", "erzeugt_bis"})
_DEZIMAL = frozenset(
    {
        "anzeige_verbrauch",
        "anzeige_ab_laden",
        "kurs_eur",
        "zinssatz",
        "satz_mehr_eur_km",
        "satz_minder_eur_km",
    }
)
_ENERGIE = ("wh_abgerechnet", "wh_gemessen", "wh_soc")
_UNZULAESSIG = "Die Zielfahrzeuge sind nicht zulässig."


def kennung(zeile: Any) -> str | None:
    """Nur eine wohlgeformte ID erscheint in einer Meldung."""
    wert = zeile.get("id") if isinstance(zeile, dict) else None
    return wert if isinstance(wert, str) and _ID.fullmatch(wert) else None


@dataclass(slots=True)
class Treffer:
    """Zeile, die nicht angelegt wird: erkannt oder abweichend."""

    ergebnis: str
    angaben: dict = field(default_factory=dict)


@dataclass(slots=True)
class Plan:
    zeilen: dict[str, list]
    treffer: dict[tuple[str, int], Treffer] = field(default_factory=dict)
    fahrzeuge: list[dict] = field(default_factory=list)
    hinweise: list[dict] = field(default_factory=list)
    # Fahrzeugzeilen ohne eindeutiges Ziel
    unklar: list[tuple[int, str]] = field(default_factory=list)


# ---------------------------------------------------------------------- Vergleich
def _leer(wert: Any) -> bool:
    return wert is None or wert in ("", [], {})


def _text(wert: Any) -> Any:
    return wert.strip().casefold() if isinstance(wert, str) else wert


def _kennzeichen(wert: Any) -> str:
    return re.sub(r"[\s-]", "", wert).casefold() if isinstance(wert, str) else ""


def _tag(wert: Any, zone: tzinfo) -> Any:
    try:
        return datetime.fromisoformat(wert).astimezone(zone).date().isoformat()
    except (TypeError, ValueError, OverflowError):
        return wert


def _gleiche_zahl(a: Any, b: Any) -> bool:
    """Dezimaltexte mit demselben Wert; Unlesbares wird nie umgewandelt."""
    return all(
        isinstance(w, str) and re.fullmatch(r"[0-9]+(\.[0-9]+)?", w) for w in (a, b)
    ) and Decimal(a) == Decimal(b)


def _vergleichswert(tabelle: str, spalte: str, wert: Any, zone: tzinfo) -> Any:
    if spalte == "zeitpunkt" or (tabelle == "ladung" and spalte in ("start", "ende")):
        return _tag(wert, zone)
    if spalte == "kennzeichen":
        return _kennzeichen(wert)
    if spalte == "fin":
        return _text(wert)
    if spalte == "positionen" and isinstance(wert, list):
        return [
            {k: w for k, w in p.items() if k not in _FREITEXTE}
            if isinstance(p, dict)
            else p
            for p in wert
        ]
    return wert


def _abweichungen(
    tabelle: str, alt: Mapping[str, Any], neu: Mapping[str, Any], zone: tzinfo
) -> tuple[list[dict], bool]:
    """Widersprüche je Feld und ob Freitexte oder die Uhrzeit abweichen."""
    abweichungen, hinweis = [], False
    for spalte in zugriff.TABELLEN[tabelle].spalten:
        a, b = alt[spalte], neu.get(spalte)
        if spalte in _OHNE_VERGLEICH or _leer(a) or _leer(b) or a == b:
            continue
        if spalte in _DEZIMAL and _gleiche_zahl(a, b):
            continue
        if spalte in _FREITEXTE:
            hinweis = True
            continue
        x = _vergleichswert(tabelle, spalte, a, zone)
        y = _vergleichswert(tabelle, spalte, b, zone)
        if x == y:
            hinweis = True
            continue
        if spalte in ("zeitpunkt", "start", "ende"):
            a, b = x, y
        abweichungen.append({"feld": spalte, "vorhanden": a, "datei": b})
    return abweichungen, hinweis


# ----------------------------------------------------------------------- Fahrzeug
def _passend(zeile: Mapping[str, Any], wagen: Mapping[str, Any]) -> bool:
    return all(zeile.get(k) == wagen[k] for k in ("antrieb", "kraftstoffart"))


def _erkannt(
    zeile: Mapping[str, Any], bestand: Mapping[str, dict]
) -> tuple[list[str], str]:
    """Vorhandene Fahrzeuge nach FIN, Kennzeichen oder Name."""
    fin, schild = _text(zeile.get("fin")), _kennzeichen(zeile.get("kennzeichen"))
    offen = {
        i: w
        for i, w in bestand.items()
        if not (fin and w["fin"] and fin != _text(w["fin"]))
        and not (
            schild and w["kennzeichen"] and schild != _kennzeichen(w["kennzeichen"])
        )
    }

    def gleicher_name(w: Mapping[str, Any]) -> bool:
        ohne = (not fin and not schild) or (not w["fin"] and not w["kennzeichen"])
        return ohne and all(
            _text(zeile.get(k)) == _text(w[k]) for k in ("name", "hersteller", "modell")
        )

    stufen: tuple[tuple[str, Callable[[dict], bool]], ...] = (
        ("fin", lambda w: bool(fin) and _text(w["fin"]) == fin),
        (
            "kennzeichen",
            lambda w: bool(schild) and _kennzeichen(w["kennzeichen"]) == schild,
        ),
        ("name", gleicher_name),
    )
    for grund, gleich in stufen:
        treffer = [i for i, w in offen.items() if gleich(w)]
        if treffer:
            return treffer, grund
    return [], ""


def ohne_fahrzeug(tabellen: Mapping[str, list]) -> dict[tuple[str, int], str | None]:
    """Belege, deren Fahrzeug nicht in der Datei steht: ID je Tabelle und Zeile."""
    bekannt = {kennung(zeile) for zeile in tabellen.get("fahrzeug", ())}
    return {
        (tabelle, nummer): kennung(zeile)
        for tabelle in (*_BELEGE, "bordcomputer")
        for nummer, zeile in enumerate(tabellen.get(tabelle, ()), start=1)
        if isinstance(zeile, dict)
        and isinstance(zeile.get("fahrzeug_id"), str)
        and zeile["fahrzeug_id"] not in bekannt
    }


def _gruppen(tabellen: Mapping[str, list]) -> dict[tuple[str, str], list]:
    """Belege mit ID je Tabelle und Fahrzeug, mit ihrer Zeilennummer."""
    gruppen: dict[tuple[str, str], list] = {}
    for tabelle in (*_BELEGE, "bordcomputer"):
        for nummer, zeile in enumerate(tabellen.get(tabelle, ()), start=1):
            if kennung(zeile) and isinstance(zeile.get("fahrzeug_id"), str):
                schluessel = (tabelle, zeile["fahrzeug_id"])
                gruppen.setdefault(schluessel, []).append((nummer, zeile))
    return gruppen


def _zuordnung_ueber_kennung(
    v: sqlite3.Connection, gruppen: Mapping[tuple[str, str], list], datei_id: str
) -> set[str]:
    """Vorhandene Fahrzeuge, denen Belege der Datei schon über ihre ID gehören."""
    ziele = set()
    for tabelle in (*_BELEGE, "bordcomputer"):
        for _, zeile in gruppen.get((tabelle, datei_id), ()):
            vorhanden = _lesen(v, tabelle, zeile["id"])
            if vorhanden is not None:
                ziele.add(vorhanden["fahrzeug_id"])
    return ziele


def _lesen(v: sqlite3.Connection, tabelle: str, eintrag_id: str) -> dict | None:
    try:
        return zugriff.lesen(v, tabelle, eintrag_id, mit_geloeschten=True)
    except NichtGefunden:
        return None


def _fahrzeuge(
    v: sqlite3.Connection,
    plan: Plan,
    wahl: Mapping[str, str],
) -> tuple[dict[str, dict], list[tuple[int, dict, dict]]]:
    """Ziel je Fahrzeug der Datei festlegen.

    Liefert den Bestand und die Zeilen, die einem anderen Fahrzeug zugeordnet werden.
    """
    bestand = {w["id"]: w for w in zugriff.auflisten(v, "fahrzeug")}
    nummern: list[tuple[int, dict, dict]] = []
    gruppen = _gruppen(plan.zeilen)
    # Je Fahrzeug-ID nur einmal lesen, auch wenn sie auf mehreren Zeilen steht.
    ueber_kennung = {
        i: _zuordnung_ueber_kennung(v, gruppen, i)
        for i in {kennung(z) for z in plan.zeilen.get("fahrzeug", ())} - {None}
    }
    for nummer, zeile in enumerate(plan.zeilen.get("fahrzeug", ()), start=1):
        datei_id = kennung(zeile)
        if datei_id is None:
            continue
        ziel, grund, fest = NEU, "", False
        if _lesen(v, "fahrzeug", datei_id) is not None:
            ziel, grund, fest = datei_id, "id", True
        else:
            # Fahrzeuge im Papierkorb sind kein Ziel.
            ueber = ueber_kennung[datei_id] & bestand.keys()
            if ueber:
                ziel = ueber.pop() if len(ueber) == 1 else ""
                grund, fest = "belege" if ziel else "", bool(ziel)
            else:
                treffer, art = _erkannt(zeile, bestand)
                if treffer:
                    einer = len(treffer) == 1 and _passend(zeile, bestand[treffer[0]])
                    ziel, grund = (treffer[0], art) if einer else ("", "")
        moeglich = [
            i
            for i, w in bestand.items()
            if zeile.get("typ") in (None, w["typ"]) and _passend(zeile, w)
        ]
        gewaehlt = wahl.get(datei_id)
        if gewaehlt is not None and gewaehlt != ziel:
            if fest or gewaehlt not in (NEU, *moeglich):
                raise UngueltigeDaten(_UNZULAESSIG)
            ziel, grund = gewaehlt, "auswahl"
        eintrag = {
            "id": datei_id,
            "name": zeile.get("name"),
            "ziel": ziel,
            "ziel_name": bestand[ziel]["name"] if ziel in bestand else None,
            "grund": grund,
            "moeglich": [{"id": i, "name": bestand[i]["name"]} for i in moeglich],
            "fest": fest,
        }
        plan.fahrzeuge.append(eintrag)
        nummern.append((nummer, zeile, eintrag))

    if not wahl.keys() <= {e["id"] for e in plan.fahrzeuge}:
        raise UngueltigeDaten(_UNZULAESSIG)
    ziele = Counter(e["ziel"] for e in plan.fahrzeuge if e["ziel"] not in ("", NEU))
    doppelt = {ziel for ziel, anzahl in ziele.items() if anzahl > 1}
    if doppelt & set(wahl.values()):
        raise UngueltigeDaten(_UNZULAESSIG)
    for eintrag in plan.fahrzeuge:
        if eintrag["ziel"] in doppelt:
            eintrag.update(ziel="", ziel_name=None, grund="")
    plan.unklar = [(n, e["id"]) for n, _, e in nummern if not e["ziel"]]
    andere = [x for x in nummern if x[2]["ziel"] not in ("", NEU, x[2]["id"])]
    return bestand, andere


# ------------------------------------------------------------------------- Belege
def _gleiche_energie(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    for feld in _ENERGIE:
        if a.get(feld) is not None and b.get(feld) is not None:
            return a[feld] == b[feld]
    erste = [
        next((w[f] for f in _ENERGIE if w.get(f) is not None), None) for w in (a, b)
    ]
    return erste[0] == erste[1]


def _beide_gleich(a: Any, b: Any) -> bool:
    return a is None or b is None or a == b


def _genau(tabelle: str, alt: Mapping, neu: Mapping, zone: tzinfo) -> bool:
    def gleich(*felder: str) -> bool:
        return all(_text(alt[f]) == _text(neu.get(f)) for f in felder)

    if tabelle == "tankung":
        tag = _tag(alt["zeitpunkt"], zone) == _tag(neu.get("zeitpunkt"), zone)
        return tag and gleich("km", "betrag_cent")
    if tabelle == "ladung":
        tag = _tag(alt["start"], zone) == _tag(neu.get("start"), zone)
        return tag and gleich("km", "betrag_cent") and _gleiche_energie(alt, neu)
    if tabelle == "kostenposten":
        stand = _beide_gleich(alt["km"], neu.get("km"))
        return stand and gleich("datum", "kategorie", "betrag_cent")
    if tabelle == "besitz":
        return gleich("beginn", "km_beginn", "kaufpreis_cent", "rate_cent")
    if tabelle == "restwert":
        return gleich("datum", "wert_cent")
    return gleich("kategorie", "bezeichnung", "start", "intervall_monate")


def _aehnlich(tabelle: str, alt: Mapping, neu: Mapping, zone: tzinfo) -> bool:
    """Vermutlich derselbe Vorgang, aber mit abweichenden Angaben."""
    if tabelle == "tankung":
        return alt["km"] is not None and alt["km"] == neu.get("km")
    if tabelle == "ladung":
        if alt["km"] is None or alt["km"] != neu.get("km"):
            return False
        if _gleiche_energie(alt, neu):
            return True
        betrag = alt["betrag_cent"]
        return (
            _tag(alt["start"], zone) == _tag(neu.get("start"), zone)
            and betrag == neu.get("betrag_cent")
            and (betrag or 0) > 0
        )
    if tabelle == "kostenposten":
        return alt["datum"] == neu.get("datum") and all(
            _text(alt[f]) == _text(neu.get(f)) for f in ("kategorie", "bezeichnung")
        )
    if tabelle == "besitz":
        return True
    return tabelle == "restwert" and alt["datum"] == neu.get("datum")


def _konflikt(
    tabelle: str,
    zeile: Mapping,
    alt: Mapping,
    abweichungen: list[dict],
    zone: tzinfo,
) -> Treffer:
    feld = _DATUMSFELD.get(tabelle)
    angaben = {
        "id": kennung(zeile),
        "datum": None if feld is None else alt[feld],
        "km": alt.get("km", alt.get("km_beginn")),
        "abweichungen": abweichungen,
    }
    if feld in ("zeitpunkt", "start") and tabelle in ("tankung", "ladung"):
        angaben["datum"] = _tag(alt[feld], zone)
    return Treffer("konflikt", angaben)


def _vergeben(
    v: sqlite3.Connection,
    plan: Plan,
    tabelle: str,
    zeilen: list[tuple[int, dict]],
    fahrzeug_id: str,
    zone: tzinfo,
    regeln: dict[str, str],
) -> None:
    """Zeilen eines Fahrzeugs eins zu eins den vorhandenen Belegen zuordnen."""
    offen, belegt = [], set()
    spalten = {"id", *zugriff.TABELLEN[tabelle].spalten}
    for nummer, zeile in zeilen:
        if _lesen(v, tabelle, zeile["id"]) is not None:
            belegt.add(zeile["id"])
        elif zeile.keys() <= spalten:
            offen.append((nummer, zeile))
    if not offen:
        return
    frei = [
        a
        for a in zugriff.auflisten(v, tabelle, fahrzeug_id=fahrzeug_id)
        if a["id"] not in belegt
    ]
    vorhanden = list(frei)

    def nimm(nummer: int, zeile: Mapping, alt: dict, abweichungen, hinweis) -> None:
        frei.remove(alt)
        if tabelle == "regel":
            regeln[zeile["id"]] = alt["id"]
        if abweichungen:
            treffer = _konflikt(tabelle, zeile, alt, abweichungen, zone)
        else:
            treffer = Treffer("erkannt")
            if hinweis:
                _hinweis(plan, tabelle, nummer, "freitext")
        plan.treffer[(tabelle, nummer)] = treffer

    # Genaue Treffer zuerst, unter ihnen die ohne Widerspruch
    for ohne_widerspruch in (True, False):
        for nummer, zeile in offen:
            if (tabelle, nummer) in plan.treffer:
                continue
            for alt in frei:
                if not _genau(tabelle, alt, zeile, zone):
                    continue
                abweichungen, hinweis = _abweichungen(tabelle, alt, zeile, zone)
                if ohne_widerspruch and abweichungen:
                    continue
                nimm(nummer, zeile, alt, abweichungen, hinweis)
                break
    for nummer, zeile in offen:
        if (tabelle, nummer) in plan.treffer:
            continue
        alt = next((a for a in frei if _aehnlich(tabelle, a, zeile, zone)), None)
        if alt is not None:
            abweichungen, _ = _abweichungen(tabelle, alt, zeile, zone)
            # Jeder andere Besitz ist ein Konflikt, auch wenn nur eine Seite
            # Kaufpreis oder Rate nennt
            if tabelle == "besitz" and not abweichungen:
                abweichungen = [
                    {"feld": f, "vorhanden": alt[f], "datei": zeile.get(f)}
                    for f in ("beginn", "km_beginn", "kaufpreis_cent", "rate_cent")
                    if _text(alt[f]) != _text(zeile.get(f))
                ]
            if abweichungen:
                nimm(nummer, zeile, alt, abweichungen, False)
                continue
        if tabelle == "ladung" and any(a["km"] == zeile.get("km") for a in vorhanden):
            _hinweis(plan, tabelle, nummer, "gleicher_stand")


def _hinweis(plan: Plan, tabelle: str, nummer: int, grund: str) -> None:
    plan.hinweise.append({"tabelle": tabelle, "zeile": nummer, "grund": grund})


def planen(
    v: sqlite3.Connection,
    tabellen: Mapping[str, list],
    zone: tzinfo,
    wahl: Mapping[str, str],
) -> Plan:
    """Zielfahrzeuge bestimmen, Zeilen umhängen und Vorhandenes wiedererkennen."""
    plan = Plan({tabelle: list(zeilen) for tabelle, zeilen in tabellen.items()})
    bestand, andere = _fahrzeuge(v, plan, wahl)
    ziele = {e["id"]: e["ziel"] for _, _, e in andere}
    for tabelle in (*_BELEGE, "bordcomputer"):
        plan.zeilen[tabelle] = [
            zeile | {"fahrzeug_id": ziele[zeile["fahrzeug_id"]]}
            if isinstance(zeile, dict) and str(zeile.get("fahrzeug_id")) in ziele
            else zeile
            for zeile in plan.zeilen.get(tabelle, ())
        ]
    for nummer, zeile, eintrag in andere:
        alt = bestand[eintrag["ziel"]]
        werte = {k: w for k, w in zeile.items() if k != "fahrzeugbild"}
        abweichungen, hinweis = _abweichungen("fahrzeug", alt, werte, zone)
        if abweichungen:
            treffer = _konflikt("fahrzeug", zeile, alt, abweichungen, zone)
        else:
            treffer = Treffer("erkannt")
            if hinweis:
                _hinweis(plan, "fahrzeug", nummer, "freitext")
        plan.treffer[("fahrzeug", nummer)] = treffer

    # Auch ein Fahrzeug mit gleicher ID kann neue Belege mitbringen.
    vorhandene = [e["ziel"] for e in plan.fahrzeuge if e["ziel"] in bestand]
    regeln: dict[str, str] = {}
    gruppen = _gruppen(plan.zeilen)
    for fahrzeug_id in vorhandene:
        for tabelle in _BELEGE:
            zeilen = gruppen.get((tabelle, fahrzeug_id), [])
            _vergeben(v, plan, tabelle, zeilen, fahrzeug_id, zone, regeln)
    plan.zeilen["kostenposten"] = [
        zeile | {"regel_id": regeln[zeile["regel_id"]]}
        if isinstance(zeile, dict) and str(zeile.get("regel_id")) in regeln
        else zeile
        for zeile in plan.zeilen["kostenposten"]
    ]
    return plan
