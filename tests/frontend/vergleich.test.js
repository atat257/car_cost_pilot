// Vergleich: Übersicht mit Haushalt und Sortierung, Nebeneinander (Pflichtprüfungen 6 und 7). Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alleElemente, aufraeumen, linkMitText, RECHTE, ruhe, setzeRoute, suche, text, wirfFehler } from "./hilfen.js";
import { benziner, feld, istGewaehlt, knopf, setze } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";
import { ELEKTRISCH, haushaltAntwort, HYBRID, kennzahlen, mischwerte, stromwerte, vergleich } from "./hilfen-fahrzeuge.js";

beforeEach(() => {
  vorbereiten();
  window.history.pushState({}, "", "/car_cost_pilot");
});
afterEach(aufraeumen);

const auto = (nr, name, extra = {}, besitz = {}) => benziner(nr, { name, ...extra }, besitz);
const ALPHA = auto(1, "Alpha");
const BRAVO = auto(2, "Bravo", { kraftstoffart: "diesel" });
const CHARLIE = auto(3, "Charlie", ELEKTRISCH);
const DELTA = auto(4, "Delta", HYBRID, { art: "leasing_miete", rate_cent: 29900, kaufpreis_cent: null });
const ECHO = auto(5, "Echo", {}, { ende: "2025-03-01" });
const FOXTROT = auto(6, "Foxtrot");
const NAMEN = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];

const posten = (cent) => ({ gezahlt_cent: cent, angerechnet_cent: cent });

/** Kennzahlen mit stimmigen Zahlen: Summe der Kategorien und des Wertverlusts je km ergibt `jeKm`. */
function werte(id, { jeKm, ohne, energie, monat, jahr, fahr, gefahren, kategorien = {}, wertverlust = 0, l = 6.6, extra = {} }) {
  const gesamt = Object.values(kategorien).reduce((s, c) => s + c, wertverlust);
  return kennzahlen(id, {
    km: { km_beginn: 1000, km_aktuell: 1000 + gefahren, gefahren, fahrleistung_tag: 20, fahrleistung_monat: 700, fahrleistung_jahr: fahr },
    kosten: {
      kategorien: Object.fromEntries(Object.entries(kategorien).map(([k, c]) => [k, posten(c)])),
      wertverlust: { restwert_cent: 1000000, wertverlust_cent: wertverlust, schaetzung: false },
      unterhalt_cent: gesamt - wertverlust,
      unterhalt_ohne_wertverlust_cent: gesamt - wertverlust,
      energie_cent: kategorien.tanken ?? 0,
      gesamt_cent: gesamt,
      gesamt_ohne_wertverlust_cent: gesamt - wertverlust,
      offen_anzahl: 0,
      offen_summe_cent: 0,
      je_tag: { gesamt: 1000 },
      je_monat: { gesamt: monat, gesamt_ohne_wertverlust: monat === null ? null : monat / 2 },
      je_jahr: { gesamt: jahr, gesamt_ohne_wertverlust: jahr === null ? null : jahr / 2 },
      je_km: { gesamt: jeKm, gesamt_ohne_wertverlust: ohne, energie },
    },
    verbrauch: { segmente: [], real_l_100km: l, anzeige_l_100km: null, preis_je_liter_cent: 170 },
    ...extra,
  });
}

const K = {
  f1: werte("f1", {
    jeKm: 40.2, ohne: 20.1, energie: 9.1, monat: 40000, jahr: 480000, fahr: 8000, gefahren: 10000,
    kategorien: { tanken: 100000, versicherung: 60000, wartung: 20000, einnahme: -2000 }, wertverlust: 224000,
  }),
  f2: werte("f2", {
    jeKm: 30.3, ohne: 25.5, energie: 8.2, monat: 30000, jahr: 360000, fahr: 20000, gefahren: 20000, l: 5.1,
    kategorien: { tanken: 164000, versicherung: 100000, wartung: 24000, einnahme: -2000 }, wertverlust: 320000,
  }),
  f3: werte("f3", {
    jeKm: 50.4, ohne: 15.7, energie: 5.3, monat: 50000, jahr: 600000, fahr: 12000, gefahren: 10000, l: null,
    kategorien: { tanken: 53000, versicherung: 51000, wartung: 10000, einnahme: -2000 }, wertverlust: 392000,
    extra: { strom: stromwerte({ real_kwh_100km: 19.5 }), mix: null },
  }),
  f4: werte("f4", {
    jeKm: null, ohne: null, energie: null, monat: null, jahr: null, fahr: null, gefahren: 0, l: null,
    extra: { strom: stromwerte({ real_kwh_100km: null }), mix: mischwerte() },
  }),
  f5: werte("f5", { jeKm: 70.7, ohne: 60.6, energie: 12.5, monat: 90000, jahr: 1080000, fahr: 30000, gefahren: 5000 }),
};

async function auf({ fahrzeuge = [ALPHA, BRAVO, CHARLIE], pfad = "vergleich", antworten = {}, ...rest } = {}) {
  const zeilen = fahrzeuge.map((f) => K[f.id]).filter(Boolean);
  const r = await rahmen({
    route: adr(pfad),
    fahrzeuge,
    antworten: { vergleich: vergleich(zeilen), haushalt: haushaltAntwort(), ...antworten },
    ...rest,
  });
  await ruhe(6);
  const sicht = () => suche(r.el, "ccp-vergleich")[0];
  return { ...r, sicht, t: () => text(sicht()) };
}

const reihenfolge = (t) => NAMEN.filter((n) => t.includes(n)).sort((a, b) => t.indexOf(a) - t.indexOf(b));
const kopf = (sicht, teil) => suche(sicht, "th").find((th) => text(th).includes(teil));
/** Spaltenkopf nach seiner Stelle ab „Fahrzeug“; unabhängig von ihrer Beschriftung. */
const SPALTE = { fahrzeug: 0, jeKm: 1, monat: 2, jahr: 3, fahrleistung: 4, verbrauch: 5, energie: 6 };
const spalte = (sicht, nr) => {
  const alle = suche(sicht, "th");
  return alle[alle.findIndex((th) => text(th).includes("Fahrzeug")) + nr];
};
const sortiere = async (sicht, nr) => {
  const th = spalte(sicht, nr);
  (suche(th, "button")[0] ?? th).click();
  await ruhe(4);
};
const richtung = (th) => [th, ...suche(th, "[aria-sort]")].map((e) => e.getAttribute("aria-sort")).find((w) => w && w !== "none");
const zeile = (sicht, name) => suche(sicht, "tr").find((tr) => text(tr).includes(name));
const haken = (sicht, name) => suche(zeile(sicht, name), 'input[type="checkbox"]')[0];
const nebeneinanderKnopf = (sicht) => suche(sicht, "button, a[href]").find((b) => text(b).includes("Nebeneinander"));
const gesperrt = (b) => b.disabled || b.getAttribute("aria-disabled") === "true";
const bedien = (el, name) => suche(el, "button, a[href], [role=button]").find((b) => text(b).trim().includes(name));
async function klick(ziel) {
  ziel.click();
  await ruhe(6);
}
/** Ziel eines Verweises bzw. die Adresse nach dem Antippen einer Schaltfläche. */
async function folge(ziel) {
  if (ziel.localName === "a") return ziel.getAttribute("href");
  await klick(ziel);
  return window.location.pathname;
}
const zurueck = (el) => suche(el, "[aria-label='Zurück'], a[title='Zurück'], button[title='Zurück']")[0] ?? bedien(el, "Zurück");
const inaktive = async (sicht) => klick(feld(sicht, "Inaktive Fahrzeuge anzeigen") ?? knopf(sicht, "Inaktive Fahrzeuge anzeigen"));

describe("Vergleich: Übersicht", () => {
  it("test_p06 „Vergleichen“ steht ab zwei Fahrzeugen im Kopf von „Fahrzeuge“ und führt zum Vergleich", async () => {
    const eins = await rahmen({ route: adr("fahrzeuge"), fahrzeuge: [ALPHA] });
    expect(bedien(eins.el, "Vergleichen")).toBeUndefined();
    aufraeumen();
    vorbereiten();
    const zwei = await rahmen({ route: adr("fahrzeuge"), fahrzeuge: [ALPHA, BRAVO], antworten: { vergleich: vergleich([K.f1, K.f2]) } });
    expect(await folge(bedien(zwei.el, "Vergleichen"))).toBe("/car_cost_pilot/vergleich");
  });

  it.each(["admin", "beides", "finanz"])("test_p06 Profil %s: Haushalt, alle Spalten, Umschalter; Navigation markiert „Fahrzeuge“", async (profil) => {
    const { el, sicht, t, aufrufe } = await auf({ rechte: RECHTE[profil] });
    for (const teil of ["Haushalt", "39.461,95", "8.011,80", "95.944", "1.620,95", "15.12.2024 bis 25.12.2026, 5 Fahrzeuge", "Ohne Wertverlust"]) {
      expect(t()).toContain(teil);
    }
    for (const [name, nr] of Object.entries(SPALTE)) expect(spalte(sicht(), nr), name).toBeTruthy();
    for (const teil of ["Fahrzeug", "Fahrleistung", "Verbrauch", "Energie"]) expect(kopf(sicht(), teil), teil).toBeTruthy();
    for (const teil of ["Bisher gesamt", "Bisher gefahren", "Kosten im Jahr", "davon Energie im Jahr"]) expect(t()).not.toContain(teil);
    expect(t()).toContain("19,5 kWh");
    expect(istGewaehlt(linkMitText(el, "Fahrzeuge"))).toBe(true);
    const haushalt = aufrufe.filter((a) => a.type === "car_cost_pilot/haushalt");
    expect(haushalt.length).toBeGreaterThan(0);
    expect(haushalt.every((a) => Object.keys(a).join() === "type")).toBe(true);
    expect(aufrufe.some((a) => a.type === "car_cost_pilot/zeitraum")).toBe(false);
  });

  it("test_p06 ohne Finanzdetails: nur Fahrzeug, Fahrleistung, Verbrauch, Fahrleistung absteigend, kein Haushalt", async () => {
    const { sicht, t, aufrufe } = await auf({ rechte: RECHTE.erfassen });
    expect(reihenfolge(t())).toEqual(["Bravo", "Charlie", "Alpha"]);
    for (const teil of ["Fahrzeug", "Fahrleistung", "Verbrauch"]) expect(kopf(sicht(), teil), teil).toBeTruthy();
    for (const teil of ["Kosten", "Energie"]) expect(kopf(sicht(), teil), teil).toBeUndefined();
    for (const teil of ["Haushalt", "Kosten im Zeitraum", "Ohne Wertverlust", "€"]) expect(t()).not.toContain(teil);
    expect(aufrufe.some((a) => a.type === "car_cost_pilot/haushalt")).toBe(false);
  });

  it.each([
    ["fahrzeug", ["Alpha", "Bravo", "Charlie", "Delta"], []],
    ["jeKm", ["Bravo", "Alpha", "Charlie"], ["Delta"]],
    ["monat", ["Bravo", "Alpha", "Charlie"], ["Delta"]],
    ["jahr", ["Bravo", "Alpha", "Charlie"], ["Delta"]],
    ["fahrleistung", ["Alpha", "Charlie", "Bravo"], ["Delta"]],
    ["energie", ["Charlie", "Bravo", "Alpha"], ["Delta"]],
  ])("test_p06 Spalte „%s“ sortiert in beide Richtungen, fehlende Werte am Ende", async (name, aufsteigend, fehlend) => {
    const nr = SPALTE[name];
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO, CHARLIE, DELTA, FOXTROT] });
    const erwartet = { ascending: aufsteigend, descending: [...aufsteigend].reverse() };
    await sortiere(sicht(), nr);
    const erste = richtung(spalte(sicht(), nr));
    expect(erste).toBeTruthy();
    expect(reihenfolge(t())).toEqual([...erwartet[erste], ...fehlend, "Foxtrot"]);
    await sortiere(sicht(), nr);
    const zweite = richtung(spalte(sicht(), nr));
    expect([erste, zweite].sort()).toEqual(["ascending", "descending"]);
    expect(reihenfolge(t())).toEqual([...erwartet[zweite], ...fehlend, "Foxtrot"]);
  });

  it("test_p06 Start Kosten pro Strecke aufsteigend; „Verbrauch“ sortiert nicht; nicht berechenbare ohne Auswahl", async () => {
    const { sicht, t } = await auf({ fahrzeuge: [FOXTROT, ALPHA, BRAVO, CHARLIE] });
    expect(richtung(spalte(sicht(), SPALTE.jeKm))).toBe("ascending");
    const start = ["Bravo", "Alpha", "Charlie", "Foxtrot"];
    expect(reihenfolge(t())).toEqual(start);
    await sortiere(sicht(), SPALTE.verbrauch);
    expect(richtung(spalte(sicht(), SPALTE.verbrauch))).toBeUndefined();
    expect(reihenfolge(t())).toEqual(start);
    expect(text(zeile(sicht(), "Foxtrot"))).toContain("noch nicht berechenbar");
    expect(haken(sicht(), "Foxtrot")).toBeUndefined();
    expect(await folge(bedien(zeile(sicht(), "Alpha"), "Alpha"))).toBe("/car_cost_pilot/fahrzeuge/f1");
  });

  it("test_p06 „Ohne Wertverlust“ gilt für Tabelle und Haushalt, Leasinghinweis nur mit Leasingfahrzeug", async () => {
    const HINWEIS = "Leasingraten enthalten den Wertverlust. Vergleiche mit gekauften Fahrzeugen fallen dann zu ungünstig aus.";
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO, CHARLIE, DELTA] });
    expect(t()).not.toContain(HINWEIS);
    await klick(knopf(sicht(), "Ohne Wertverlust"));
    expect(reihenfolge(t())).toEqual(["Charlie", "Alpha", "Bravo", "Delta"]);
    for (const teil of ["22.854,63", "930,00", HINWEIS]) expect(t()).toContain(teil);
    for (const teil of ["39.461,95", "1.620,95"]) expect(t()).not.toContain(teil);
    aufraeumen();
    vorbereiten();
    const ohneLeasing = await auf();
    await klick(knopf(ohneLeasing.sicht(), "Ohne Wertverlust"));
    expect(ohneLeasing.t()).not.toContain(HINWEIS);
  });

  it("test_p06 inaktive Fahrzeuge ein und aus: Tabelle und Haushalt", async () => {
    const { sicht, t, aufrufe } = await auf({ fahrzeuge: [ALPHA, BRAVO, ECHO] });
    expect(t()).not.toContain("Echo");
    await inaktive(sicht());
    for (const teil of ["Echo", "44.904,27", "6 Fahrzeuge"]) expect(t()).toContain(teil);
    await inaktive(sicht());
    expect(t()).not.toContain("Echo");
    expect(t()).toContain("39.461,95");
    expect(aufrufe.filter((a) => a.type === "car_cost_pilot/haushalt")).toHaveLength(1);
  });

  it.each([
    ["Tabelle", false, "tr"],
    ["Handy", true, "li"],
  ])("test_p06 %s: nur inaktive Fahrzeuge tragen „Inaktiv“ hinter Name und Beschreibung", async (_n, narrow, element) => {
    // Golf ist inaktiv und hat keine Kennzahlen („noch nicht berechenbar“).
    const golf = auto(7, "Golf", {}, { ende: "2025-03-01" });
    const { sicht } = await auf({ fahrzeuge: [ALPHA, BRAVO, ECHO, golf], narrow });
    await inaktive(sicht());
    const reihe = (name) => text(suche(sicht(), element).find((e) => text(e).includes(name)));
    for (const name of ["Echo", "Golf"]) {
      const r = reihe(name);
      expect(r, name).toContain("Inaktiv");
      expect(r.indexOf("Benzin"), name).toBeGreaterThan(r.indexOf(name));
      expect(r.indexOf("Inaktiv"), name).toBeGreaterThan(r.indexOf("Benzin"));
    }
    for (const name of ["Alpha", "Bravo"]) expect(reihe(name).toLowerCase(), name).not.toContain("inaktiv");
  });

  it("test_p06 Auswahl null bis drei, das vierte ist gesperrt, „Nebeneinander“ ab zwei", async () => {
    const { sicht } = await auf({ fahrzeuge: [ALPHA, BRAVO, CHARLIE, DELTA] });
    for (const [name, anzahl, zu] of [[null, 0, true], ["Alpha", 1, true], ["Bravo", 2, false], ["Charlie", 3, false]]) {
      if (name) await klick(haken(sicht(), name));
      const b = nebeneinanderKnopf(sicht());
      expect(text(b)).toContain(`(${anzahl})`);
      expect(gesperrt(b), `bei ${anzahl}`).toBe(zu);
    }
    expect(haken(sicht(), "Delta").disabled).toBe(true);
    expect(sicht().shadowRoot.innerHTML + text(sicht()) + alleElemente(sicht()).map((e) => e.title).join(" ")).toContain("Höchstens drei Fahrzeuge");
    await klick(haken(sicht(), "Charlie"));
    expect(haken(sicht(), "Delta").disabled).toBe(false);
    await klick(nebeneinanderKnopf(sicht()));
    expect(window.location.pathname).toMatch(/^\/car_cost_pilot\/vergleich\/(f1\/f2|f2\/f1)$/);
  });

  it("test_p06 schlägt „haushalt“ fehl, bleibt die Tabelle und nur dieser Bereich meldet den Fehler", async () => {
    const { sicht, t } = await auf({ antworten: { haushalt: wirfFehler("unbekannt", "Servertext") } });
    expect(reihenfolge(t())).toEqual(["Bravo", "Alpha", "Charlie"]);
    expect(t()).not.toContain("39.461,95");
    expect(suche(sicht(), '[role="alert"], [role="status"]').length).toBeGreaterThan(0);
  });

  it("test_p06 am Handy Einträge statt Tabelle und „Sortieren nach“ mit denselben Spalten; „Zurück“ eine Ebene höher", async () => {
    const { el, sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO, CHARLIE, DELTA], narrow: true });
    expect(suche(sicht(), "th")).toEqual([]);
    expect(reihenfolge(t())).toEqual(["Bravo", "Alpha", "Charlie", "Delta"]);
    const auswahl = feld(sicht(), "Sortieren nach");
    auswahl.focus();
    auswahl.click();
    await ruhe(4);
    const optionen = suche(el, '[role="option"], option');
    const namen = optionen.map((o) => text(o).trim());
    expect(namen).toHaveLength(6);
    expect(namen.join("|")).not.toContain("Verbrauch");
    const fahr = optionen[namen.findIndex((n) => n.includes("Fahrleistung"))];
    if (fahr.localName === "option") setze(sicht(), "Sortieren nach", fahr.value);
    else fahr.click();
    await ruhe(4);
    const ist = reihenfolge(t());
    expect([["Alpha", "Charlie", "Bravo", "Delta"], ["Bravo", "Charlie", "Alpha", "Delta"]]).toContainEqual(ist);
    expect(await folge(zurueck(el))).toBe("/car_cost_pilot/fahrzeuge");
  });
});

// ------------------------------------------------------------------ Nebeneinander
const ZAHL = /[-−]?\d[\d.]*,\d+/g;
const zahlen = (s) => (s.match(ZAHL) ?? []).map((z) => Number(z.replace(/\./g, "").replace(",", ".").replace("−", "-")));

/** Wortlaut einer Zeile, wie er zusammengesetzt erscheint (ohne Trennung an Elementgrenzen). */
const glatt = (e) => e.textContent.replace(/\s+/g, " ");

/** Text zwischen zwei Zeilenbeschriftungen. */
function abschnitt(t, von, bis) {
  const a = t.indexOf(von);
  expect(a, von).toBeGreaterThan(-1);
  const b = bis ? t.indexOf(bis, a + von.length) : -1;
  return t.slice(a + von.length, b < 0 ? undefined : b);
}

function kostenzeilen(t, je = "100 km") {
  return {
    monat: abschnitt(t, "Kosten pro Monat", "Kosten pro Jahr"),
    jahr: abschnitt(t, "Kosten pro Jahr", "Energiekosten"),
    energie: abschnitt(t, "Energiekosten", "Verbrauch"),
    jeKm: abschnitt(t, `Kosten pro ${je}`, "Kosten nach Kategorie"),
  };
}

/** Werte mit Stern: je Fundstelle das Element, das „★“ und genau eine Zahl enthält. */
function sterne(sicht) {
  const treffer = alleElemente(sicht)
    .map((e) => text(e))
    .filter((t) => t.includes("★") && !t.includes("der Zeile") && zahlen(t).length === 1)
    .map((t) => zahlen(t)[0]);
  return [...new Set(treffer)].sort((a, b) => a - b);
}
const anzahlNiedrigste = (t) => t.replace(/niedrigster Wert der Zeile/g, "").split("niedrigster Wert").length - 1;

describe("Vergleich: Nebeneinander", () => {
  it.each([
    ["zwei", "vergleich/f1/f2", [40.2, 30.3], [30.3, 300, 3600, 8.2, 5.1], 5],
    ["drei", "vergleich/f1/f2/f3", [40.2, 30.3, 50.4], [5.3, 30.3, 300, 3600], 4],
  ])("test_p07 %s Fahrzeuge über die direkte Adresse: Spalten, Gruppen, Stern beim kleinsten Wert", async (_n, pfad, jeKm, mitStern, anzahl) => {
    const { sicht, t } = await auf({ pfad });
    for (const teil of ["Kosten nach Kategorie", "Nutzung", "In Besitz", "km seit Übernahme", "Fahrleistung", "km/Jahr", "Verbrauch"]) {
      expect(t()).toContain(teil);
    }
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual(jeKm);
    expect(sterne(sicht())).toEqual(mitStern.slice().sort((a, b) => a - b));
    expect(anzahlNiedrigste(t())).toBe(anzahl);
    expect(abschnitt(t(), "km seit Übernahme", "Fahrleistung")).toContain("20.000");
  });

  it("test_p07 Gleichstand: alle gleichen Werte tragen den Stern", async () => {
    const gleich = vergleich([K.f1, { ...K.f1, fahrzeug_id: "f2", besitz_id: "b-f2" }]);
    const { t } = await auf({ pfad: "vergleich/f1/f2", antworten: { vergleich: gleich } });
    expect(anzahlNiedrigste(t())).toBe(10);
  });

  it("test_p07 fehlt ein Wert in der Zeile, trägt kein Wert den Stern", async () => {
    const { t } = await auf({ fahrzeuge: [ALPHA, BRAVO, DELTA], pfad: "vergleich/f1/f2/f4" });
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual([40.2, 30.3]);
    expect(anzahlNiedrigste(t())).toBe(0);
  });

  it("test_p07 Kategorien nur bei Bedarf, Reihenfolge wie „Was ein Kilometer kostet“, Summe passt zum Gesamtwert", async () => {
    const { t } = await auf({ pfad: "vergleich/f1/f2" });
    const block = abschnitt(t(), "Kosten nach Kategorie", "Nutzung");
    const namen = ["Wertverlust", "Kraftstoff", "Versicherung", "Wartung", "Einnahme"];
    const stellen = namen.map((n) => block.indexOf(n));
    expect(stellen.every((s) => s >= 0)).toBe(true);
    expect([...stellen].sort((a, b) => a - b)).toEqual(stellen);
    for (const leer of ["Behörde", "Pflege", "Sonstiges", "Dienstwagen", "Leasing"]) expect(block).not.toContain(leer);
    const reihen = namen.map((n, i) => zahlen(abschnitt(block, n, namen[i + 1])));
    for (const r of reihen) expect(r).toHaveLength(2);
    [40.2, 30.3].forEach((gesamt, nr) => {
      const s = reihen.reduce((a, r) => a + r[nr], 0);
      expect(Math.abs(s - gesamt)).toBeLessThanOrEqual(0.1 * namen.length);
    });
    expect(reihen[1]).toEqual([10, 8.2]);
  });

  it("test_p07 eine Kategorie, die nur ein Fahrzeug hat, bekommt eine Zeile", async () => {
    const mitPflege = { ...K.f2, kosten: { ...K.f2.kosten, kategorien: { ...K.f2.kosten.kategorien, pflege: posten(22000) } } };
    const { t } = await auf({ pfad: "vergleich/f1/f2", antworten: { vergleich: vergleich([K.f1, mitPflege]) } });
    const block = abschnitt(t(), "Kosten nach Kategorie", "Nutzung");
    expect(abschnitt(block, "Pflege", "Einnahme")).toContain("1,10");
  });

  it("test_p07 unbekannter Wertverlust steht in seiner Zeile als „–“, nicht als Null", async () => {
    const ohne = { ...K.f2, kosten: { ...K.f2.kosten, wertverlust: { restwert_cent: null, wertverlust_cent: null, schaetzung: false } } };
    const { t } = await auf({ pfad: "vergleich/f1/f2", antworten: { vergleich: vergleich([K.f1, ohne]) } });
    const zeile = abschnitt(abschnitt(t(), "Kosten nach Kategorie", "Nutzung"), "Wertverlust", "Kraftstoff");
    expect(zahlen(zeile)).toHaveLength(1);
    expect(zeile).toContain("–");
  });

  it("test_p07 ohne Finanzdetails bleibt nur „Nutzung“", async () => {
    const { t } = await auf({ pfad: "vergleich/f1/f2", rechte: RECHTE.erfassen });
    for (const teil of ["Nutzung", "Alpha", "Bravo", "km seit Übernahme"]) expect(t()).toContain(teil);
    for (const teil of ["nach Kategorie", "Kosten pro", "Energie", "€"]) expect(t()).not.toContain(teil);
  });

  it.each([
    ["unbekannte", "vergleich/f1/gibtsnicht/f2"],
    ["doppelte", "vergleich/f1/f1/f2"],
  ])("test_p07 %s Kennung wird übergangen; „Zurück“ führt zur Übersicht", async (_n, pfad) => {
    const { el, t } = await auf({ pfad });
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual([40.2, 30.3]);
    expect(await folge(zurueck(el))).toBe("/car_cost_pilot/vergleich");
  });

  it("test_p07 bleiben weniger als zwei Fahrzeuge, erscheint die Übersicht", async () => {
    const { sicht, t } = await auf({ pfad: "vergleich/f1/gibtsnicht" });
    expect(t()).not.toContain("nach Kategorie");
    expect(nebeneinanderKnopf(sicht())).toBeTruthy();
    expect(reihenfolge(t())).toEqual(["Bravo", "Alpha", "Charlie"]);
  });
});

// ------------------------------------------------------------------ Aufbau
describe("Vergleich: Reihenfolge der Zeilen und Gruppen", () => {
  const ANFANG = ["Kosten", "Kosten pro Monat", "Kosten pro Jahr", "Energiekosten", "Verbrauch", "Kosten pro 100 km", "Kosten nach Kategorie"];
  const ENDE = ["Nutzung", "In Besitz", "km seit Übernahme", "Fahrleistung"];
  /** Zeilennamen und Gruppenüberschriften in ihrer Reihenfolge (alle Kopfzellen außer den Fahrzeugspalten). */
  const namen = (sicht) => suche(sicht, "th").filter((th) => th.getAttribute("scope") !== "col");

  it.each([
    ["am PC", false, "vergleich/f1/f2", 2],
    ["am Handy mit zwei Fahrzeugen", true, "vergleich/f1/f2", 2],
    ["am Handy mit drei Fahrzeugen", true, "vergleich/f1/f2/f3", 3],
  ])("test_p13 %s: Kosten, Kosten nach Kategorie, Nutzung; Kosten je Strecke zuletzt", async (_n, narrow, pfad, spalten) => {
    const { sicht, t } = await auf({ pfad, narrow });
    const koepfe = namen(sicht());
    const texte = koepfe.map((th) => text(th).trim());
    expect(texte.slice(0, ANFANG.length)).toEqual(ANFANG);
    expect(texte.slice(-ENDE.length)).toEqual(ENDE);
    // Am Handy steht der Zeilenname in einer eigenen Zeile über den Werten.
    const monat = koepfe[texte.indexOf("Kosten pro Monat")].closest("tr");
    expect(monat.querySelectorAll("td")).toHaveLength(narrow ? 0 : spalten);
    const fuss = suche(sicht(), "p").find((p) => text(p).includes("niedrigster Wert der Zeile"));
    expect(text(fuss).includes("★")).toBe(!narrow);
    expect(anzahlNiedrigste(t())).toBeGreaterThan(0);
  });

  it("test_p13 ohne Finanzdetails gibt es weder „Kosten“ noch „Kosten nach Kategorie“", async () => {
    const { sicht } = await auf({ pfad: "vergleich/f1/f2", rechte: RECHTE.erfassen });
    expect(namen(sicht()).map((th) => text(th).trim())).toEqual(["Verbrauch", ...ENDE]);
  });
});

// ------------------------------------------------------------------ fehlende Werte, Handy, Adresswechsel
describe("Vergleich: fehlende Werte und Handy", () => {
  const OHNE_VERBRAUCH = { ...K.f1, verbrauch: { segmente: [], real_l_100km: null, anzeige_l_100km: null, preis_je_liter_cent: null } };

  it("test_p06 Adresswechsel: von der Übersicht nebeneinander und zurück", async () => {
    const { el, t } = await auf();
    setzeRoute(el, adr("vergleich/f1/f2"));
    await ruhe(8);
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual([40.2, 30.3]);
    setzeRoute(el, adr("vergleich"));
    await ruhe(8);
    expect(t()).toContain("Haushalt");
    expect(t()).not.toContain("nach Kategorie");
  });

  it("test_p06 Hybrid ohne Ladeanschluss heißt nach Sorte und Antrieb; ohne Verbrauch steht ein Strich", async () => {
    const golf = auto(1, "Golf", { antrieb: "hev" });
    const { sicht } = await auf({ fahrzeuge: [golf, BRAVO], antworten: { vergleich: vergleich([OHNE_VERBRAUCH, K.f2]) } });
    const reihe = text(zeile(sicht(), "Golf"));
    expect(reihe).toContain("Benzin");
    expect(reihe).toContain("Hybrid");
    expect(reihe).toContain("–");
  });

  it("test_p06 am Handy: ohne Verbrauch ein Strich, nicht berechenbare Fahrzeuge ohne Auswahl", async () => {
    const antworten = { vergleich: vergleich([OHNE_VERBRAUCH, K.f2]) };
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO, FOXTROT], narrow: true, antworten });
    expect(t()).toContain("noch nicht berechenbar");
    expect(t()).toContain("–");
    expect(suche(sicht(), "li input[type=checkbox]")).toHaveLength(2);
  });

  it("test_p06 am Handy ohne Finanzdetails: Fahrleistung statt Kosten", async () => {
    const { t } = await auf({ narrow: true, rechte: RECHTE.erfassen });
    expect(reihenfolge(t())).toEqual(["Bravo", "Charlie", "Alpha"]);
    expect(t()).toContain("km/Jahr");
    expect(t()).not.toContain("€");
  });

  it("test_p07 „Ohne Wertverlust“ gilt auch nebeneinander", async () => {
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f2" });
    await klick(knopf(sicht(), "Ohne Wertverlust"));
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual([20.1, 25.5]);
  });

  it("test_p07 ohne Verbrauch steht in der Zeile ein Strich", async () => {
    const antworten = { vergleich: vergleich([OHNE_VERBRAUCH, K.f2]) };
    const { t } = await auf({ pfad: "vergleich/f1/f2", antworten });
    expect(abschnitt(t(), "Verbrauch", "Kosten pro 100 km")).toContain("–");
  });

  it.each([
    ["zwei", "vergleich/f1/f2", [40.2, 30.3], 5],
    ["drei", "vergleich/f1/f2/f3", [40.2, 30.3, 50.4], 4],
  ])("test_p07 am Handy, %s Fahrzeuge: jede Zeile mit Namen und allen Werten", async (_n, pfad, jeKm, anzahl) => {
    const { t } = await auf({ pfad, narrow: true });
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual(jeKm);
    for (const teil of ["Alpha", "Bravo", "Nutzung", "In Besitz", "Verbrauch"]) expect(t()).toContain(teil);
    expect(anzahlNiedrigste(t())).toBe(anzahl);
  });
});

// ------------------------------------------------------------------ Einheiten, Schalter je km, Verbrauch
describe("Vergleich: Einheiten und Kosten je Strecke", () => {
  it("test_k1_4 jeder Wert der Tabelle trägt seine volle Einheit, die Spaltenköpfe keine", async () => {
    const { sicht } = await auf({ fahrzeuge: [ALPHA, BRAVO, CHARLIE, DELTA] });
    const koepfe = suche(sicht(), "th").map((th) => text(th)).join(" | ");
    expect(koepfe).not.toMatch(/€|ct\/|km\/Jahr|L\/|kWh/);
    const alpha = glatt(zeile(sicht(), "Alpha"));
    for (const wert of [/40,20 €\/100 km/, /400,00 €\/Monat/, /4\.800 €\/Jahr/, /8\.000 km\/Jahr/, /6,60? L\/100 km/, /9,10 €\/100 km/]) {
      expect(alpha).toMatch(wert);
    }
    expect(text(zeile(sicht(), "Charlie"))).toMatch(/19,50? kWh\/100 km/);
    const delta = text(zeile(sicht(), "Delta"));
    expect(delta).toContain("–");
    expect(delta).not.toMatch(/– ?(€|ct\/|km\/|L\/|kWh)/);
  });

  it("test_k2_1 Tabelle: Start „€/100 km“; „€/km“ rechnet Kosten je km und Energie um, Sortierung bleibt", async () => {
    const { sicht, t, aufrufe } = await auf();
    expect(istGewaehlt(knopf(sicht(), "€/100 km"))).toBe(true);
    expect(istGewaehlt(knopf(sicht(), "€/km"))).toBe(false);
    const alpha = () => glatt(zeile(sicht(), "Alpha"));
    for (const teil of ["40,20 €/100 km", "9,10 €/100 km", "400,00 €/Monat"]) expect(alpha()).toContain(teil);
    const start = reihenfolge(t());
    await klick(knopf(sicht(), "€/km"));
    expect(istGewaehlt(knopf(sicht(), "€/km"))).toBe(true);
    for (const teil of ["0,402 €/km", "0,091 €/km", "400,00 €/Monat"]) expect(alpha()).toContain(teil);
    expect(alpha()).not.toContain("40,20");
    expect(reihenfolge(t())).toEqual(start);
    expect(richtung(spalte(sicht(), SPALTE.jeKm))).toBe("ascending");
    await klick(knopf(sicht(), "€/100 km"));
    expect(alpha()).toContain("40,20 €/100 km");
    expect(aufrufe.some((a) => a.type === "car_cost_pilot/eigene_einstellung_speichern")).toBe(false);
  });

  it("test_k2_1 Nebeneinander: Start „€/100 km“, der Schalter wirkt auf Gesamtwert, Kategorien und Energie", async () => {
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f2" });
    const kraftstoff = () => zahlen(abschnitt(abschnitt(t(), "nach Kategorie", "Nutzung"), "Kraftstoff", "Versicherung"));
    expect(t()).not.toContain("ct/km");
    expect(istGewaehlt(knopf(sicht(), "€/100 km"))).toBe(true);
    expect(kostenzeilen(t()).jeKm).toContain("40,20");
    expect(zahlen(kostenzeilen(t()).energie)).toEqual([9.1, 8.2]);
    expect(kraftstoff()).toEqual([10, 8.2]);
    await klick(knopf(sicht(), "€/km"));
    expect(zahlen(kostenzeilen(t(), "km").jeKm)).toEqual([0.402, 0.303]);
    expect(zahlen(kostenzeilen(t(), "km").energie)).toEqual([0.091, 0.082]);
    expect(kraftstoff()).toEqual([0.1, 0.082]);
    expect(zahlen(kostenzeilen(t(), "km").monat)).toEqual([400, 300]);
    expect(t()).not.toContain("ct/km");
  });

  it("test_k2_2 Spaltenköpfe nennen die Kosten vollständig; der Schalter wechselt „pro 100 km“ und „pro km“", async () => {
    const { sicht } = await auf();
    // Ohne Sortiermarke.
    const kopftext = (name) => text(spalte(sicht(), SPALTE[name])).replace(/[▲▼▴▾↑↓]/g, "").trim();
    const koepfe = () => ["jeKm", "monat", "jahr", "energie"].map(kopftext);
    const erwartet = (je) => [`Kosten pro ${je}`, "Kosten pro Monat", "Kosten pro Jahr", "Energiekosten"];
    expect(koepfe()).toEqual(erwartet("100 km"));
    expect(richtung(spalte(sicht(), SPALTE.jeKm))).toBe("ascending");
    await klick(knopf(sicht(), "€/km"));
    expect(koepfe()).toEqual(erwartet("km"));
    expect(richtung(spalte(sicht(), SPALTE.jeKm))).toBe("ascending");
  });

  it("test_p9_der_sortierpfeil_haengt_fest_am_letzten_wort_der_ueberschrift", async () => {
    const { sicht } = await auf();
    for (const nr of [SPALTE.jeKm, SPALTE.monat]) {
      if (nr !== SPALTE.jeKm) await sortiere(sicht(), nr);
      expect(spalte(sicht(), nr).textContent.trim(), `Spalte ${nr}`).toMatch(/[^\s]\u00a0[▲▼▴▾↑↓]$/);
    }
  });

  it.each([
    ["Tabelle", "vergleich"],
    ["Nebeneinander", "vergleich/f1/f2"],
  ])("test_k1_5 %s ohne Finanzdetails: kein Schalter für die Kosten je Strecke", async (_n, pfad) => {
    const { sicht } = await auf({ pfad, rechte: RECHTE.erfassen });
    for (const name of ["€/km", "€/100 km"]) expect(knopf(sicht(), name), name).toBeUndefined();
  });

  it.each([
    ["gleiche Einheit", "vergleich/f1/f2", [/6,60? L/, /5,10? L/], true],
    ["Benzin und Elektro", "vergleich/f1/f3", [/6,60? L/, /19,50? kWh/], false],
    ["Benzin und Plug-in-Hybrid", "vergleich/f1/f4", [/6,60? L/, /2,50? L/, /10(,0+)? kWh/], false],
  ])("test_k1_6 %s: Verbrauch direkt unter den Energiekosten, Stern nur bei gleicher Einheit", async (_n, pfad, muster, stern) => {
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO, CHARLIE, DELTA], pfad });
    const reihe = abschnitt(abschnitt(t(), "Energiekosten", "Kosten pro 100 km"), "Verbrauch");
    for (const wert of muster) expect(reihe).toMatch(wert);
    expect(abschnitt(t(), "Nutzung")).not.toContain("Verbrauch");
    const mitStern = sterne(sicht());
    expect(mitStern.includes(5.1)).toBe(stern);
    for (const wert of [6.6, 19.5, 2.5]) expect(mitStern).not.toContain(wert);
  });

  it("test_k1_6 Elektroauto ohne Verbrauchswert: Strich ohne Einheit, kein Stern", async () => {
    const leer = { ...K.f3, strom: stromwerte({ real_kwh_100km: null }) };
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f3", antworten: { vergleich: vergleich([K.f1, leer]) } });
    const reihe = abschnitt(abschnitt(t(), "Energiekosten", "Kosten pro 100 km"), "Verbrauch");
    expect(reihe).toMatch(/6,60? L/);
    expect(reihe).toContain("–");
    expect(reihe).not.toContain("kWh");
    expect(sterne(sicht())).not.toContain(6.6);
  });

  it.each([
    ["am PC", false],
    ["am Handy", true],
  ])("test_k1_6 ohne Finanzdetails %s: Verbrauch an der Stelle der Energiekosten", async (_n, narrow) => {
    const { t } = await auf({ pfad: "vergleich/f1/f3", rechte: RECHTE.erfassen, narrow });
    const alles = t();
    expect(alles.indexOf("Verbrauch")).toBeGreaterThan(-1);
    expect(alles.indexOf("Verbrauch")).toBeLessThan(alles.indexOf("Nutzung"));
    const reihe = abschnitt(alles, "Verbrauch", "Nutzung");
    expect(reihe).toMatch(/6,60? L/);
    expect(reihe).toMatch(/19,50? kWh/);
    expect(alles).not.toContain("€");
  });
});

// ------------------------------------------------------------------ dieselben Namen in allen Darstellungen
describe("Vergleich: Namen der Kosten", () => {
  const FREMD = /je (100 )?(km|Kilometer)|je Monat|je Jahr|im Monat|im Jahr|Energie(?!kosten)|ct\/km/;
  const namen = (je) => [`Kosten pro ${je}`, "Kosten pro Monat", "Kosten pro Jahr", "Energiekosten"];
  const ohneMarke = (s) => s.replace(/[▲▼▴▾↑↓]/g, "").trim();

  async function sortierNamen(el, sicht) {
    const lies = () => suche(el, '[role="option"], option').map((o) => ohneMarke(text(o)));
    if (!lies().length) {
      feld(sicht, "Sortieren nach").focus();
      feld(sicht, "Sortieren nach").click();
      await ruhe(4);
    }
    return lies();
  }

  it.each([
    ["am PC", false],
    ["am Handy", true],
  ])("test_k3_1 Nebeneinander %s: Zeilen und Gruppe heißen wie die Spalten der Tabelle", async (_n, narrow) => {
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f2", narrow });
    for (const [je, andere] of [["100 km", "km"], ["km", "100 km"]]) {
      await klick(knopf(sicht(), `€/${je}`));
      expect(t()).not.toMatch(FREMD);
      expect(t()).toContain("Kosten nach Kategorie");
      expect(t()).not.toContain(`Kosten pro ${je} nach Kategorie`);
      for (const name of namen(je)) expect(t()).toContain(name);
      expect(t()).not.toContain(`Kosten pro ${andere}`);
    }
  });

  it("test_k3_1 am Handy: Sortierauswahl und Liste nennen die Namen der Tabelle", async () => {
    const { el, sicht } = await auf({ narrow: true });
    for (const je of ["100 km", "km"]) {
      await klick(knopf(sicht(), `€/${je}`));
      const optionen = await sortierNamen(el, sicht());
      for (const name of namen(je)) expect(optionen).toContain(name);
      expect(optionen.join("|")).not.toMatch(FREMD);
      for (const eintrag of suche(sicht(), "li")) expect(text(eintrag)).not.toMatch(FREMD);
    }
  });

  it("test_k3_1 Englisch: Sortierauswahl und Nebeneinander verwenden die Spaltennamen der Tabelle", async () => {
    // Stelle der Spalte „Fahrzeug“ aus der deutschen Tabelle.
    const deutsch = await auf();
    const erste = suche(deutsch.sicht(), "th").findIndex((th) => text(th).includes("Fahrzeug"));
    const koepfe = (sicht) => ["jeKm", "monat", "jahr", "energie"].map((n) => ohneMarke(text(suche(sicht, "th")[erste + SPALTE[n]])));
    aufraeumen();
    vorbereiten();
    const tabelle = await auf({ hass: { language: "en" } });
    const englisch = koepfe(tabelle.sicht());
    expect(englisch[0]).toContain("100 km");
    for (const name of englisch) expect(namen("100 km")).not.toContain(name);
    expect(englisch.join("|")).not.toMatch(/Energy(?! cost)/);
    aufraeumen();
    vorbereiten();
    const handy = await auf({ narrow: true, hass: { language: "en" } });
    const auswahl = suche(handy.sicht(), "select, [role=combobox], [aria-haspopup=listbox]")[0];
    if (!suche(handy.el, '[role="option"], option').length) {
      auswahl.click();
      await ruhe(4);
    }
    const optionen = suche(handy.el, '[role="option"], option').map((o) => ohneMarke(text(o)));
    for (const name of englisch) expect(optionen).toContain(name);
    for (const narrow of [false, true]) {
      aufraeumen();
      vorbereiten();
      const neben = await auf({ pfad: "vergleich/f1/f2", narrow, hass: { language: "en" } });
      for (const name of englisch) expect(neben.t()).toContain(name);
      expect(neben.t()).toContain("Costs by category");
      expect(neben.t()).not.toMatch(/Energy(?! cost)/);
    }
  });
});

// ------------------------------------------------------------------ Je Strecke, je Monat, je Jahr (AP12a P6, P7)
const TAGE = 730;
const je = (cent, tage) => (cent / tage) * 30.4375;

/** Kennzahlen, deren Zeit- und Streckenwerte genau aus den Beträgen folgen. */
function stimmig(id, { kategorien, wertverlust, gefahren, unterarten = {} }) {
  const unterhalt = Object.values(kategorien).reduce((s, c) => s + c, 0);
  const paar = (rechne) => ({ gesamt: rechne(unterhalt + wertverlust), gesamt_ohne_wertverlust: rechne(unterhalt) });
  const basis = werte(id, { jeKm: null, ohne: null, energie: null, monat: 0, jahr: 0, fahr: 8000, gefahren, kategorien, wertverlust });
  return {
    ...basis,
    zeit: { ...basis.zeit, besitztage: TAGE, besitzmonate: [24, 0] },
    kosten: {
      ...basis.kosten,
      unterarten: Object.fromEntries(
        Object.entries(unterarten).map(([k, arten]) => [k, Object.fromEntries(Object.entries(arten).map(([n, c]) => [n, posten(c)]))]),
      ),
      je_monat: paar((c) => Math.round(je(c, TAGE))),
      je_jahr: paar((c) => Math.round((c / TAGE) * 365.25)),
      je_km: { ...paar((c) => (gefahren ? c / gefahren : null)), energie: gefahren ? (kategorien.tanken ?? 0) / gefahren : null },
    },
  };
}

const BETRAEGE = {
  f1: { kategorien: { tanken: 146000, versicherung: 73000, wartung: 21900, einnahme: -7300 }, wertverlust: 219000, gefahren: 10000 },
  f2: { kategorien: { tanken: 219000, versicherung: 87600, wartung: 29200, einnahme: -2920 }, wertverlust: 328500, gefahren: 20000 },
  f3: { kategorien: { tanken: 58400, versicherung: 51100, wartung: 14600, einnahme: -1460 }, wertverlust: 401500, gefahren: 12500 },
};
const ZEILEN = [
  ["Wertverlust", null],
  ["Kraftstoff", "tanken"],
  ["Versicherung", "versicherung"],
  ["Wartung", "wartung"],
  ["Einnahme", "einnahme"],
];
const DARSTELLUNG = {
  "Je Strecke": (cent, b) => cent / b.gefahren,
  "Je Monat": (cent) => je(cent, TAGE) / 100,
  "Je Jahr": (cent) => ((cent / TAGE) * 365.25) / 100,
};
const kategorienBlock = (t) => abschnitt(t, "Kosten nach Kategorie", "Nutzung");

/** Zahlen je Kategorienzeile, in der Reihenfolge der Fahrzeuge. */
function kategorieWerte(t, mitWertverlust) {
  const block = kategorienBlock(t);
  const zeilen = ZEILEN.filter(([name]) => mitWertverlust || name !== "Wertverlust");
  if (!mitWertverlust) expect(block).not.toContain("Wertverlust ");
  const stellen = zeilen.map(([name]) => block.indexOf(name));
  const reihen = zeilen.map(([name, schluessel]) => {
    const ab = block.indexOf(name);
    expect(ab, name).toBeGreaterThan(-1);
    const bis = Math.min(...stellen.filter((s) => s > ab), block.length);
    return { name, schluessel, werte: zahlen(block.slice(ab + name.length, bis)) };
  });
  return reihen;
}

describe("Vergleich: Kosten nach Kategorie je Strecke, Monat und Jahr", () => {
  const antwort = (ids) => ({ vergleich: vergleich(ids.map((id) => stimmig(id, BETRAEGE[id]))) });

  it.each([
    ["zwei Fahrzeuge am PC", ["f1", "f2"], false],
    ["drei Fahrzeuge am PC", ["f1", "f2", "f3"], false],
    ["zwei Fahrzeuge am Handy", ["f1", "f2"], true],
    ["drei Fahrzeuge am Handy", ["f1", "f2", "f3"], true],
  ])("test_p6_%s: drei Darstellungen mit und ohne Wertverlust, Zeilensumme gleicht den Gesamtwerten", async (_n, ids, narrow) => {
    const { sicht, t } = await auf({ pfad: `vergleich/${ids.join("/")}`, narrow, antworten: antwort(ids) });
    expect(istGewaehlt(knopf(sicht(), "Je Strecke"))).toBe(true);
    for (const wv of ["Mit Wertverlust", "Ohne Wertverlust"]) {
      await klick(knopf(sicht(), wv));
      for (const [darstellung, rechne] of Object.entries(DARSTELLUNG)) {
        await klick(knopf(sicht(), darstellung));
        expect(istGewaehlt(knopf(sicht(), darstellung)), darstellung).toBe(true);
        const reihen = kategorieWerte(t(), wv === "Mit Wertverlust");
        for (const { name, schluessel, werte: ist } of reihen) {
          expect(ist, `${wv}, ${darstellung}, ${name}`).toHaveLength(ids.length);
          ids.forEach((id, nr) => {
            const b = BETRAEGE[id];
            const soll = rechne(schluessel ? b.kategorien[schluessel] : b.wertverlust, b);
            expect(Math.abs(ist[nr] - soll), `${wv}, ${darstellung}, ${name}, ${id}`).toBeLessThanOrEqual(0.0051);
          });
        }
        const oben = kostenzeilen(t());
        const gesamt = zahlen({ "Je Strecke": oben.jeKm, "Je Monat": oben.monat, "Je Jahr": oben.jahr }[darstellung]);
        expect(gesamt).toHaveLength(ids.length);
        gesamt.forEach((g, nr) => {
          const summe = reihen.reduce((s, r) => s + r.werte[nr], 0);
          expect(Math.abs(summe - g), `${wv}, ${darstellung}, Summe ${ids[nr]}`).toBeLessThanOrEqual(0.01 * reihen.length + 1e-9);
        });
      }
    }
  });

  it("test_p6_der Schalter je km wirkt nur auf „Je Strecke“", async () => {
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f2", antworten: antwort(["f1", "f2"]) });
    const block = () => zahlen(kategorienBlock(t()));
    const strecke = block();
    await klick(knopf(sicht(), "Je Monat"));
    const monat = block();
    await klick(knopf(sicht(), "€/km"));
    expect(block()).toEqual(monat);
    await klick(knopf(sicht(), "Je Jahr"));
    const jahr = block();
    await klick(knopf(sicht(), "€/100 km"));
    expect(block()).toEqual(jahr);
    await klick(knopf(sicht(), "Je Strecke"));
    expect(block()).toEqual(strecke);
    await klick(knopf(sicht(), "€/km"));
    block().forEach((w, i) => expect(Math.abs(w - strecke[i] / 100)).toBeLessThanOrEqual(0.0051));
  });

  it("test_p6_ohne gefahrene km: „Je Strecke“ mit Strich, je Monat und Jahr mit Werten", async () => {
    const steht = { ...BETRAEGE.f2, gefahren: 0 };
    const antworten = { vergleich: vergleich([stimmig("f1", BETRAEGE.f1), stimmig("f2", steht)]) };
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f2", antworten });
    const versicherung = () => abschnitt(kategorienBlock(t()), "Versicherung", "Wartung");
    expect(zahlen(versicherung())).toEqual([7.3]);
    expect(versicherung()).toContain("–");
    await klick(knopf(sicht(), "Je Monat"));
    expect(zahlen(versicherung())).toEqual([30.44, 36.53]);
    await klick(knopf(sicht(), "Je Jahr"));
    expect(zahlen(versicherung())).toEqual([365.25, 438.3]);
  });
});

describe("Vergleich: Unterarten aufklappen", () => {
  const MIT = {
    f1: { ...BETRAEGE.f1, unterarten: { wartung: { "": 2920, Inspektion: 14600, "<b>Reifen</b>": 4380 }, versicherung: { "": 73000 } } },
    f2: { ...BETRAEGE.f2, unterarten: { wartung: { Inspektion: 29200 }, versicherung: { "": 87600 } } },
  };
  const klappbar = (sicht, name) => suche(sicht, "button[aria-expanded]").find((b) => text(b).includes(name));

  it.each([
    ["am PC", false],
    ["am Handy", true],
  ])("test_p7_Vergleich %s: Unterart an nur einem Fahrzeug, beim anderen Strich, „Ohne Unterart“ zuletzt", async (_n, narrow) => {
    const antworten = { vergleich: vergleich([stimmig("f1", MIT.f1), stimmig("f2", MIT.f2)]) };
    const { sicht, t } = await auf({ pfad: "vergleich/f1/f2", narrow, antworten });
    for (const ohne of ["Versicherung", "Kraftstoff", "Wertverlust", "Einnahme"]) expect(klappbar(sicht(), ohne), ohne).toBeUndefined();
    expect(klappbar(sicht(), "Wartung").getAttribute("aria-expanded")).toBe("false");
    expect(t()).not.toContain("Inspektion");
    await klick(klappbar(sicht(), "Wartung"));
    expect(klappbar(sicht(), "Wartung").getAttribute("aria-expanded")).toBe("true");

    const arten = () => {
      const block = kategorienBlock(t());
      return {
        inspektion: abschnitt(block, "Inspektion", "<b>Reifen</b>"),
        reifen: abschnitt(block, "<b>Reifen</b>", "Ohne Unterart"),
        ohne: abschnitt(block, "Ohne Unterart", "Einnahme"),
      };
    };
    const pruefe = (rechne) => {
      const ist = arten();
      const soll = (cent, id) => Math.round(rechne(cent, BETRAEGE[id]) * 100) / 100;
      expect(zahlen(ist.inspektion)).toEqual([soll(14600, "f1"), soll(29200, "f2")]);
      expect(zahlen(ist.reifen)).toEqual([soll(4380, "f1")]);
      expect(ist.reifen).toContain("–");
      expect(zahlen(ist.ohne)).toEqual([soll(2920, "f1")]);
      expect(ist.ohne).toContain("–");
    };
    for (const [darstellung, rechne] of Object.entries(DARSTELLUNG)) {
      await klick(knopf(sicht(), darstellung));
      pruefe(rechne);
    }
    expect(suche(sicht(), "b").filter((b) => text(b).includes("Reifen"))).toHaveLength(0);

    await klick(klappbar(sicht(), "Wartung"));
    expect(klappbar(sicht(), "Wartung").getAttribute("aria-expanded")).toBe("false");
    expect(t()).not.toContain("Inspektion");
  });
});
