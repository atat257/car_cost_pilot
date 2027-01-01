// Vergleich im Zeitraum (Prüfungen 7 und 8). Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alleElemente, aufraeumen, aufschiebbar, RECHTE, ruhe, setzeRoute, suche, text, wirfFehler } from "./hilfen.js";
import { benziner, feld, knopf, setze, uhr, uhrZurueck } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";
import { haushaltAntwort, kennzahlen, vergleich } from "./hilfen-fahrzeuge.js";

beforeEach(() => {
  vorbereiten();
  window.history.pushState({}, "", "/car_cost_pilot");
  uhr("2026-12-25T10:00:00Z");
});
afterEach(() => {
  aufraeumen();
  uhrZurueck();
});

const auto = (nr, name, beginn, besitz = {}) => benziner(nr, { name }, { beginn, ...besitz });
const ALPHA = auto(1, "Alpha", "2024-12-15");
const BRAVO = auto(2, "Bravo", "2025-02-01");
const CHARLIE = auto(3, "Charlie", "2026-01-10");
const ALT = auto(4, "Altwagen", "2023-03-01", { ende: "2024-12-14" });
/** Ohne Zeile in `vergleich`: geplant bzw. noch nicht berechenbar, mit früherem Beginn. */
const PLAN = auto(5, "Planwagen", "2027-03-01");
const OFFEN = auto(6, "Foxtrot", "2020-05-04");
const NAMEN = ["Alpha", "Bravo", "Charlie", "Altwagen", "Foxtrot", "Planwagen"];

/** Werte je Fahrzeug: Cent je km, Cent je Monat, km, Verbrauch. */
function eintrag(id, [jeKm, monat, gefahren, l], besitzmonate = [12, 0]) {
  const basis = kennzahlen(id);
  return {
    ...basis,
    zeit: { besitztage: 365, besitzmonate },
    km: { ...basis.km, gefahren, fahrleistung_jahr: gefahren },
    kosten: {
      ...basis.kosten,
      je_monat: { gesamt: monat, gesamt_ohne_wertverlust: monat / 2 },
      je_jahr: { gesamt: monat * 12, gesamt_ohne_wertverlust: monat * 6 },
      je_km: { gesamt: jeKm, gesamt_ohne_wertverlust: jeKm / 2, energie: jeKm / 4 },
    },
    verbrauch: { real_l_100km: l },
  };
}
const GESAMT = {
  f1: eintrag("f1", [40.2, 40000, 10000, 6.6]),
  f2: eintrag("f2", [30.3, 30000, 20000, 5.1]),
  f3: eintrag("f3", [50.4, 50000, 12000, 8.8]),
  f4: eintrag("f4", [60.6, 60000, 15000, 9.9]),
};
// Im Zeitraum fehlt Charlie.
const IM_ZEITRAUM = [eintrag("f1", [44.4, 45000, 9000, 7.0]), eintrag("f2", [33.3, 33000, 18000, 5.5])];
const HH_ZEITRAUM = haushaltAntwort({ von: "2025-01-01", bis: "2025-12-31", fahrzeuge: 2, gesamt_cent: 1564712 }, { fahrzeuge: 2 });

async function auf({ fahrzeuge = [ALPHA, BRAVO, CHARLIE], pfad = "vergleich", antworten = {}, ...rest } = {}) {
  const r = await rahmen({
    route: adr(pfad),
    fahrzeuge,
    antworten: {
      vergleich: vergleich(fahrzeuge.map((f) => GESAMT[f.id]).filter(Boolean)),
      haushalt: (msg) => (msg.von || msg.bis ? HH_ZEITRAUM : haushaltAntwort()),
      zeitraum: { eintraege: IM_ZEITRAUM },
      ...antworten,
    },
    ...rest,
  });
  await ruhe(6);
  const sicht = () => suche(r.el, "ccp-vergleich")[0];
  return { ...r, sicht, t: () => text(sicht()) };
}

const gesendet = (aufrufe, name) =>
  aufrufe.filter((a) => a.type === `car_cost_pilot/${name}`).map(({ type: _type, ...rest }) => rest);
async function tag(sicht, name, wert) {
  setze(sicht(), name, wert);
  await ruhe(6);
}
async function jahr2025(sicht) {
  await tag(sicht, "Von", "2025-01-01");
  await tag(sicht, "Bis", "2025-12-31");
}
async function klick(ziel) {
  ziel.click();
  await ruhe(6);
}
const leeren = (sicht) => suche(sicht(), '[aria-label="Gesamter Zeitraum"]')[0];
const datumsfelder = (sicht) => suche(sicht(), 'input[type="date"]');
const reihenfolge = (t) => NAMEN.filter((n) => t.includes(n)).sort((a, b) => t.indexOf(a) - t.indexOf(b));
const zeile = (sicht, name) => suche(sicht(), "tr").find((tr) => text(tr).includes(name));
const haken = (sicht, name) => suche(zeile(sicht, name), 'input[type="checkbox"]')[0];
const nebeneinander = (sicht) => suche(sicht(), "button").find((b) => text(b).includes("Nebeneinander"));

/** Stellen der gesuchten Elemente in der Reihenfolge des Dokuments. */
function stellen(sicht) {
  const alle = alleElemente(sicht());
  const mit = (selektor, inhalt) => alle.findIndex((e) => e.matches(selektor) && text(e).includes(inhalt));
  return {
    von: alle.indexOf(feld(sicht(), "Von")),
    bis: alle.indexOf(feld(sicht(), "Bis")),
    schalter: alle.indexOf(knopf(sicht(), "Mit Wertverlust")),
    haushalt: mit("h2", "Haushalt"),
    werte: mit("dt", "Kosten im Zeitraum"),
    tabelle: alle.findIndex((e) => e.localName === "table"),
  };
}

describe("Vergleich mit Zeitraum: Lage und wählbarer Bereich", () => {
  it.each([
    ["Übersicht", "vergleich"],
    ["Nebeneinander", "vergleich/f1/f2"],
  ])("test_p07 %s am PC: Felder genau einmal in der Kopfzeile vor dem Schalter", async (_n, pfad) => {
    const { sicht } = await auf({ pfad });
    expect(datumsfelder(sicht)).toHaveLength(2);
    const s = stellen(sicht);
    expect(s.von).toBeGreaterThan(-1);
    expect(s.von).toBeLessThan(s.bis);
    expect(s.bis).toBeLessThan(s.schalter);
    if (s.haushalt > -1) expect(s.bis).toBeLessThan(s.haushalt);
  });

  it("test_p07 am Handy genau einmal unter der Überschrift „Haushalt“", async () => {
    const { sicht } = await auf({ narrow: true });
    expect(datumsfelder(sicht)).toHaveLength(2);
    const s = stellen(sicht);
    expect(s.schalter).toBeLessThan(s.haushalt);
    expect(s.haushalt).toBeLessThan(s.von);
    expect(s.bis).toBeLessThan(s.werte);
  });

  it.each([
    ["Übersicht ohne Finanzdetails", "vergleich", RECHTE.erfassen],
    ["Nebeneinander", "vergleich/f1/f2", RECHTE.admin],
  ])("test_p07 am Handy, %s: genau einmal über der Tabelle", async (_n, pfad, rechte) => {
    const { sicht, aufrufe } = await auf({ narrow: true, pfad, rechte });
    expect(datumsfelder(sicht)).toHaveLength(2);
    const s = stellen(sicht);
    expect(s.von).toBeGreaterThan(-1);
    const daten = s.tabelle > -1 ? s.tabelle : alleElemente(sicht()).findIndex((e) => e.localName === "li");
    expect(s.bis).toBeLessThan(daten);
    await tag(sicht, "Von", "2025-01-01");
    expect(gesendet(aufrufe, "zeitraum")).toEqual([{ von: "2025-01-01" }]);
  });

  it.each([
    ["mit Finanzdetails", RECHTE.admin],
    ["ohne Finanzdetails", RECHTE.erfassen],
  ])("test_p07 %s: „min“ ist die früheste Übernahme aller Fahrzeuge mit Werten, „max“ heute", async (_n, rechte) => {
    const { sicht } = await auf({ rechte, fahrzeuge: [ALPHA, BRAVO, ALT, PLAN, OFFEN] });
    const grenzen = () => datumsfelder(sicht).map((f) => [f.min, f.max]);
    const erwartet = [["2023-03-01", "2026-12-25"], ["2023-03-01", "2026-12-25"]];
    expect(grenzen()).toEqual(erwartet);
    await klick(feld(sicht(), "Inaktive Fahrzeuge anzeigen") ?? knopf(sicht(), "Inaktive Fahrzeuge anzeigen"));
    expect(text(sicht())).toContain("Altwagen");
    expect(grenzen()).toEqual(erwartet);
  });

  it("test_p07 hat kein Fahrzeug Werte, gibt es keine frühere Grenze", async () => {
    const { sicht } = await auf({ fahrzeuge: [PLAN, OFFEN] });
    expect(datumsfelder(sicht).map((f) => [f.getAttribute("min"), f.max])).toEqual([
      [null, "2026-12-25"],
      [null, "2026-12-25"],
    ]);
  });

  it("test_p07 ein eingetippter früherer Tag gilt, die Fußzeile nennt den Beginn aus der Antwort", async () => {
    const antwort = haushaltAntwort({ von: "2024-12-15" });
    const { sicht, t, aufrufe } = await auf({ antworten: { haushalt: antwort } });
    await tag(sicht, "Von", "2020-01-01");
    expect(gesendet(aufrufe, "zeitraum")).toEqual([{ von: "2020-01-01" }]);
    expect(gesendet(aufrufe, "haushalt").at(-1)).toEqual({ von: "2020-01-01" });
    expect(t()).toContain("15.12.2024 bis");
  });
});

describe("Vergleich mit Zeitraum: Laden und Eingaben", () => {
  it.each([
    ["nur „Von“", { Von: "2025-01-01" }, { von: "2025-01-01" }],
    ["nur „Bis“", { Bis: "2025-12-31" }, { bis: "2025-12-31" }],
    ["beide", { Von: "2025-01-01", Bis: "2025-12-31" }, { von: "2025-01-01", bis: "2025-12-31" }],
  ])("test_p07 %s: beide Befehle mit diesen Tagen, Haushalt und Tabelle wechseln", async (_n, eingaben, erwartet) => {
    const { sicht, t, aufrufe } = await auf();
    expect(gesendet(aufrufe, "zeitraum")).toEqual([]);
    expect(leeren(sicht)).toBeUndefined();
    for (const [name, wert] of Object.entries(eingaben)) await tag(sicht, name, wert);
    expect(gesendet(aufrufe, "zeitraum").at(-1)).toEqual(erwartet);
    expect(gesendet(aufrufe, "haushalt").at(-1)).toEqual(erwartet);
    for (const teil of ["15.647,12", "44,40", "33,30"]) expect(t()).toContain(teil);
    for (const teil of ["39.461,95", "40,20"]) expect(t()).not.toContain(teil);
    expect(leeren(sicht)).toBeTruthy();
  });

  it("test_p07 „×“ leert beide Felder und zeigt wieder die Werte seit Übernahme", async () => {
    const { sicht, t, aufrufe } = await auf();
    await jahr2025(sicht);
    const vorher = gesendet(aufrufe, "zeitraum").length;
    await klick(leeren(sicht));
    expect(datumsfelder(sicht).map((f) => f.value)).toEqual(["", ""]);
    for (const teil of ["39.461,95", "40,20", "30,30", "50,40"]) expect(t()).toContain(teil);
    for (const teil of ["15.647,12", "keine Daten im Zeitraum"]) expect(t()).not.toContain(teil);
    expect(gesendet(aufrufe, "zeitraum")).toHaveLength(vorher);
    expect(leeren(sicht)).toBeUndefined();
  });

  it("test_p07 alte Werte bleiben bis zur Antwort; eine überholte Antwort zählt nicht", async () => {
    const erste = aufschiebbar();
    const zweite = aufschiebbar();
    const zeitraum = (msg) => (msg.bis ? zweite.versprechen : erste.versprechen);
    const { sicht, t } = await auf({ antworten: { zeitraum } });
    await tag(sicht, "Von", "2025-01-01");
    for (const teil of ["39.461,95", "40,20"]) expect(t()).toContain(teil);
    expect(t()).not.toContain("15.647,12");
    await tag(sicht, "Bis", "2025-12-31");
    zweite.aufloesen({ eintraege: IM_ZEITRAUM });
    await ruhe(8);
    erste.aufloesen({ eintraege: [eintrag("f1", [77.7, 70000, 100, 7])] });
    await ruhe(8);
    expect(t()).toContain("44,40");
    expect(t()).not.toContain("77,70");
  });

  it("test_p07 eine überholte, gescheiterte Anfrage zeigt keine Meldung", async () => {
    const erste = aufschiebbar();
    const zeitraum = (msg) => (msg.bis ? { eintraege: IM_ZEITRAUM } : erste.versprechen);
    const { sicht, t } = await auf({ antworten: { zeitraum } });
    await jahr2025(sicht);
    erste.ablehnen(new Error("Servertext"));
    await ruhe(8);
    expect(suche(sicht(), '[role="alert"]')).toEqual([]);
    expect(t()).toContain("44,40");
  });

  it.each([
    ["Jahr vor 1900 in „Von“", "Von", "0202-01-01"],
    ["Jahr vor 1900 in „Bis“", "Bis", "0020-12-31"],
  ])("test_p07 unvollständige Eingabe (%s) löst keinen Befehl aus", async (_n, name, wert) => {
    const { sicht, t, aufrufe } = await auf();
    const vorher = aufrufe.length;
    await tag(sicht, name, wert);
    expect(aufrufe).toHaveLength(vorher);
    expect(t()).not.toContain("liegt nach");
    expect(t()).toContain("39.461,95");
  });

  it.each([
    ["am PC", false],
    ["am Handy", true],
  ])("test_p07 „Von“ nach „Bis“ %s: Meldung, kein Befehl, alte Werte bleiben", async (_n, narrow) => {
    const { sicht, t, aufrufe } = await auf({ narrow });
    await tag(sicht, "Bis", "2025-12-31");
    const vorher = aufrufe.length;
    await tag(sicht, "Von", "2026-02-01");
    expect(t().split("„Von“ liegt nach „Bis“.")).toHaveLength(2);
    expect(aufrufe).toHaveLength(vorher);
    for (const teil of ["15.647,12", "44,40"]) expect(t()).toContain(teil);
    await tag(sicht, "Von", "2025-01-01");
    expect(t()).not.toContain("liegt nach");
  });

  it("test_p07 fällt „zeitraum“ aus, erscheint eine feste Meldung und die Werte bleiben", async () => {
    const { sicht, t } = await auf({ antworten: { zeitraum: wirfFehler("unbekannt", "Servertext") } });
    await tag(sicht, "Von", "2025-01-01");
    expect(suche(sicht(), '[role="alert"]')).toHaveLength(1);
    expect(t()).toContain("40,20");
    expect(t()).not.toContain("Servertext");
  });

  it("test_p07 fällt nur „haushalt“ aus, wechselt die Tabelle und die Karte meldet den Fehler", async () => {
    const haushalt = (msg) => (msg.von ? wirfFehler("unbekannt", "Servertext") : haushaltAntwort());
    const { sicht, t } = await auf({ antworten: { haushalt } });
    await tag(sicht, "Von", "2025-01-01");
    expect(t()).toContain("44,40");
    expect(t()).not.toContain("39.461,95");
    expect(suche(sicht(), '[role="alert"]')).toHaveLength(1);
  });

  it("test_p07 ohne Finanzdetails: nur „zeitraum“, Fahrleistung und Verbrauch, kein Betrag", async () => {
    const ohne = IM_ZEITRAUM.map(({ kosten: _kosten, ...rest }) => rest);
    const { sicht, t, aufrufe } = await auf({ rechte: RECHTE.erfassen, antworten: { zeitraum: { eintraege: ohne } } });
    await jahr2025(sicht);
    for (const teil of ["9.000", "18.000", "7,0", "5,5"]) expect(t()).toContain(teil);
    expect(t()).not.toContain("€");
    expect(gesendet(aufrufe, "haushalt")).toEqual([]);
  });
});

describe("Vergleich mit Zeitraum: Fahrzeuge ohne Werte", () => {
  it.each([
    ["Tabelle", false, "tr"],
    ["Handy", true, "li"],
  ])("test_p07 %s: ohne Daten am Ende und nicht wählbar, „noch nicht berechenbar“ bleibt", async (_n, narrow, element) => {
    const { sicht, t } = await auf({ fahrzeuge: [CHARLIE, ALPHA, BRAVO, OFFEN], narrow });
    await jahr2025(sicht);
    const reihe = (name) => suche(sicht(), element).find((e) => text(e).includes(name));
    expect(reihenfolge(t()).slice(0, 2)).toEqual(["Bravo", "Alpha"]);
    expect(text(reihe("Charlie"))).toContain("keine Daten im Zeitraum");
    expect(suche(reihe("Charlie"), "input[type=checkbox]")).toEqual([]);
    expect(text(reihe("Foxtrot"))).toContain("noch nicht berechenbar");
    expect(suche(reihe("Alpha"), "input[type=checkbox]")).toHaveLength(1);
  });

  it("test_p07 Sortieren mit Zeitraum: nach dessen Werten, ohne Daten immer am Ende", async () => {
    const { sicht, t } = await auf({ fahrzeuge: [CHARLIE, ALPHA, BRAVO] });
    await jahr2025(sicht);
    const koepfe = () => suche(sicht(), "th");
    const jeKm = () => koepfe()[koepfe().findIndex((th) => text(th).includes("Fahrzeug")) + 1];
    const sortiere = () => klick(suche(jeKm(), "button")[0]);
    expect(reihenfolge(t())).toEqual(["Bravo", "Alpha", "Charlie"]);
    await sortiere();
    expect(reihenfolge(t())).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("test_p07 die Auswahl verliert ein Fahrzeug ohne Daten", async () => {
    const { sicht } = await auf();
    await klick(haken(sicht, "Alpha"));
    await klick(haken(sicht, "Charlie"));
    expect(text(nebeneinander(sicht))).toContain("(2)");
    await jahr2025(sicht);
    expect(text(nebeneinander(sicht))).toContain("(1)");
    await klick(leeren(sicht));
    expect(haken(sicht, "Charlie").checked).toBe(false);
  });
});

describe("Vergleich mit Zeitraum: Nebeneinander", () => {
  const abschnitt = (t, von, bis) => {
    expect(t, von).toContain(von);
    const ab = t.indexOf(von) + von.length;
    expect(t.slice(ab), bis).toContain(bis);
    return t.slice(ab, t.indexOf(bis, ab));
  };
  async function neben(el, pfad) {
    setzeRoute(el, adr(pfad));
    await ruhe(8);
  }

  it("test_p08 Zeitraum bleibt beim Wechsel, Zeilen heißen nach dem Zeitraum", async () => {
    const { el, sicht, t, aufrufe } = await auf();
    await jahr2025(sicht);
    await neben(el, "vergleich/f1/f2");
    expect(datumsfelder(sicht).map((f) => f.value)).toEqual(["2025-01-01", "2025-12-31"]);
    for (const teil of ["Im Zeitraum in Besitz", "km im Zeitraum", "44,40", "33,30"]) expect(t()).toContain(teil);
    for (const teil of ["km seit Übernahme", "40,20", "keine Daten"]) expect(t()).not.toContain(teil);
    expect(abschnitt(t(), "km im Zeitraum", "Fahrleistung")).toMatch(/9\.000\D+18\.000/);
    expect(t()).toContain("★");
    await neben(el, "vergleich");
    expect(datumsfelder(sicht).map((f) => f.value)).toEqual(["2025-01-01", "2025-12-31"]);
    expect(t()).toContain("15.647,12");
    expect(gesendet(aufrufe, "zeitraum").at(-1)).toEqual({ von: "2025-01-01", bis: "2025-12-31" });
  });

  it("test_p08 im Nebeneinander gewählt: ohne Zeitraum heißen die Zeilen wie bisher", async () => {
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f2" });
    for (const teil of ["In Besitz", "km seit Übernahme", "40,20"]) expect(t()).toContain(teil);
    expect(t()).not.toContain("km im Zeitraum");
    await tag(sicht, "Von", "2025-01-01");
    for (const teil of ["Im Zeitraum in Besitz", "km im Zeitraum", "44,40"]) expect(t()).toContain(teil);
  });

  it.each([
    ["am PC", false],
    ["am Handy", true],
  ])("test_p08 %s: Spalte ohne Daten bleibt, mit Strichen und ohne Stern", async (_n, narrow) => {
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f3", narrow });
    await jahr2025(sicht);
    expect(t()).toMatch(/Charlie.{0,20}keine Daten im Zeitraum/);
    expect(t().split("keine Daten im Zeitraum")).toHaveLength(2);
    for (const [von, bis] of [
      ["Kosten pro Monat", "Kosten pro Jahr"],
      ["Verbrauch", "Kosten pro 100 km"],
      ["Kosten pro 100 km", "nach Kategorie"],
      ["km im Zeitraum", "Fahrleistung"],
    ]) {
      expect(abschnitt(t(), von, bis), von).toContain("–");
    }
    expect(abschnitt(t(), "Kosten pro 100 km", "nach Kategorie")).toContain("44,40");
    expect(t().replace(/★ niedrigster Wert der Zeile/g, "")).not.toContain("★");
  });

  it("test_p08 nach Verlassen des Vergleichs ist der Zeitraum leer", async () => {
    const { el, sicht, t, aufrufe } = await auf();
    await jahr2025(sicht);
    await neben(el, "fahrzeuge");
    const vorher = gesendet(aufrufe, "zeitraum").length;
    await neben(el, "vergleich");
    expect(datumsfelder(sicht).map((f) => f.value)).toEqual(["", ""]);
    expect(t()).toContain("40,20");
    expect(gesendet(aufrufe, "zeitraum")).toHaveLength(vorher);
  });
});

describe("Vergleich mit Zeitraum: Verbrauch und Auswahl", () => {
  it("test_k1_6 der Verbrauch unter den Energiekosten kommt mit Zeitraum aus „zeitraum“", async () => {
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f2" });
    await jahr2025(sicht);
    const alles = t();
    const reihe = alles.slice(alles.indexOf("Verbrauch"), alles.indexOf("nach Kategorie"));
    expect(reihe).toMatch(/7,00? L.*5,50? L/);
    expect(reihe).not.toMatch(/6,60? L|5,10? L/);
  });

  it("test_k1_3 die Auswahl geht mit dem Zeitraum an „haushalt“; ohne Daten zählt ein Fahrzeug nicht mehr", async () => {
    const { sicht, aufrufe } = await auf();
    await klick(haken(sicht, "Alpha"));
    await klick(haken(sicht, "Charlie"));
    await jahr2025(sicht);
    expect(gesendet(aufrufe, "haushalt").at(-1)).toEqual({ von: "2025-01-01", bis: "2025-12-31", fahrzeuge: ["f1"] });
    expect(gesendet(aufrufe, "zeitraum").at(-1)).toEqual({ von: "2025-01-01", bis: "2025-12-31" });
  });

  it("test_k1_3 fällt „haushalt“ nach dem Ankreuzen aus, meldet nur die Karte den Fehler", async () => {
    const haushalt = (msg) => (msg.fahrzeuge ? wirfFehler("unbekannt", "Servertext") : haushaltAntwort());
    const { sicht, t, aufrufe } = await auf({ antworten: { haushalt } });
    await klick(haken(sicht, "Alpha"));
    expect(gesendet(aufrufe, "haushalt").at(-1)).toEqual({ fahrzeuge: ["f1"] });
    expect(suche(sicht(), '[role="alert"]')).toHaveLength(1);
    expect(t()).toContain("40,20");
    expect(t()).not.toContain("39.461,95");
    expect(t()).not.toContain("Servertext");
  });
});

// ------------------------------------------------------------------ Kategorien je Monat und Jahr im Zeitraum (AP12a P6)
describe("Vergleich mit Zeitraum: Kategorien je Monat und Jahr", () => {
  const posten = { gezahlt_cent: 28000, angerechnet_cent: 28000 };
  /** Wie vom Server: unter 28 Tagen ohne Monats- und Jahreswerte. */
  function imZeitraum(id, tage) {
    const basis = eintrag(id, [44.4, 45000, 9000, 7.0]);
    const wert = (faktor) => (tage < 28 ? null : Math.round((28000 / tage) * faktor));
    return {
      ...basis,
      zeit: { ...basis.zeit, besitztage: tage },
      kosten: {
        ...basis.kosten,
        kategorien: { versicherung: posten },
        wertverlust: { restwert_cent: 1000000, wertverlust_cent: 0, schaetzung: false },
        je_monat: { gesamt: wert(30.4375), gesamt_ohne_wertverlust: wert(30.4375) },
        je_jahr: { gesamt: wert(365.25), gesamt_ohne_wertverlust: wert(365.25) },
      },
    };
  }
  const reihe = (t) => {
    const ab = t.indexOf("Kosten nach Kategorie");
    const block = t.slice(ab, t.indexOf("Nutzung", ab));
    return block.slice(block.indexOf("Versicherung") + "Versicherung".length);
  };

  it.each([
    ["ab 28 Tagen stehen Werte, darunter je Spalte ein Strich", 28, 27, ["304,38", "–"], ["3.652,50", "–"]],
    ["unter 28 Tagen bei beiden Fahrzeugen ein Strich", 27, 20, ["–", "–"], ["–", "–"]],
    ["über 28 Tagen zählen die Tage des Zeitraums", 70, 140, ["121,75", "60,88"], ["1.461,00", "730,50"]],
  ])("test_p6_%s", async (_n, tageA, tageB, monat, jahr) => {
    const antworten = { zeitraum: { eintraege: [imZeitraum("f1", tageA), imZeitraum("f2", tageB)] } };
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO], pfad: "vergleich/f1/f2", antworten });
    await jahr2025(sicht);
    for (const [darstellung, soll] of [["Je Monat", monat], ["Je Jahr", jahr]]) {
      await klick(knopf(sicht(), darstellung));
      expect(reihe(t()).match(/–|\d[\d.]*,\d\d/g), darstellung).toEqual(soll);
    }
  });
});
