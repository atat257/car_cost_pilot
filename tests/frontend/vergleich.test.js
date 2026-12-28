// Vergleich: Übersicht mit Haushalt und Sortierung, Nebeneinander (Pflichtprüfungen 6 und 7). Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alleElemente, aufraeumen, linkMitText, RECHTE, ruhe, setzeRoute, suche, text, wirfFehler } from "./hilfen.js";
import { benziner, feld, istGewaehlt, knopf, setze } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";
import { ELEKTRISCH, HYBRID, kennzahlen, mischwerte, stromwerte, vergleich } from "./hilfen-fahrzeuge.js";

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

const summe = (monat, ohne, jahr, jahrOhne, energieJahr, extra) => ({
  je_monat: { gesamt: monat, gesamt_ohne_wertverlust: ohne, unterhalt: ohne, energie: 40133 },
  je_jahr: { gesamt: jahr, gesamt_ohne_wertverlust: jahrOhne, unterhalt: jahrOhne, energie: energieJahr },
  fahrleistung_monat: 5188,
  fahrleistung_jahr: 62256,
  gezahlt: {},
  ...extra,
});

function haushaltAntwort(fahrzeuge) {
  return (msg) => ({
    fahrzeuge: fahrzeuge.filter((f) => msg.mit_vergangenen || !f.besitz.ende).map((f) => ({ fahrzeug_id: f.id, aktiv: !f.besitz.ende })),
    summe_aktiv: summe(211229, 111100, 2534748, 1333200, 481592, { gesamt_cent: 5000000, gesamt_ohne_wertverlust_cent: 2000000, gefahren: 100000 }),
    summe_alle: msg.mit_vergangenen
      ? summe(300000, 200000, 3600000, 2400000, 500000, { gesamt_cent: 9999900, gesamt_ohne_wertverlust_cent: 4444400, gefahren: 187654 })
      : null,
  });
}

async function auf({ fahrzeuge = [ALPHA, BRAVO, CHARLIE], pfad = "vergleich", antworten = {}, ...rest } = {}) {
  const zeilen = fahrzeuge.map((f) => K[f.id]).filter(Boolean);
  const r = await rahmen({
    route: adr(pfad),
    fahrzeuge,
    antworten: { vergleich: vergleich(zeilen), haushalt: haushaltAntwort(fahrzeuge), ...antworten },
    ...rest,
  });
  await ruhe(6);
  const sicht = () => suche(r.el, "ccp-vergleich")[0];
  return { ...r, sicht, t: () => text(sicht()) };
}

const reihenfolge = (t) => NAMEN.filter((n) => t.includes(n)).sort((a, b) => t.indexOf(a) - t.indexOf(b));
const kopf = (sicht, teil) => suche(sicht, "th").find((th) => text(th).includes(teil));
const sortiere = async (sicht, teil) => {
  const th = kopf(sicht, teil);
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
    for (const teil of ["Haushalt", "2.112,29", "25.347,48", "4.815,92", "62.256", "3 aktive Fahrzeuge", "Ohne Wertverlust"]) {
      expect(t()).toContain(teil);
    }
    for (const teil of ["Fahrzeug", "ct/km", "€/Monat", "€/Jahr", "Fahrleistung", "Verbrauch", "Energie"]) {
      expect(kopf(sicht(), teil), teil).toBeTruthy();
    }
    for (const teil of ["Bisher gesamt", "99.999,00", "Bisher gefahren", "187.654"]) expect(t()).toContain(teil);
    expect(t()).toContain("19,5 kWh");
    expect(istGewaehlt(linkMitText(el, "Fahrzeuge"))).toBe(true);
    const haushalt = aufrufe.filter((a) => a.type === "car_cost_pilot/haushalt");
    expect(haushalt.length).toBeGreaterThan(0);
    expect(haushalt.every((a) => a.mit_vergangenen === true)).toBe(true);
  });

  it("test_p06 ohne Finanzdetails: nur Fahrzeug, Fahrleistung, Verbrauch, Fahrleistung absteigend, kein Haushalt", async () => {
    const { sicht, t, aufrufe } = await auf({ rechte: RECHTE.erfassen });
    expect(reihenfolge(t())).toEqual(["Bravo", "Charlie", "Alpha"]);
    for (const teil of ["Fahrzeug", "Fahrleistung", "Verbrauch"]) expect(kopf(sicht(), teil), teil).toBeTruthy();
    for (const teil of ["ct/km", "€/Monat", "€/Jahr", "Energie"]) expect(kopf(sicht(), teil), teil).toBeUndefined();
    for (const teil of ["Haushalt", "Bisher gesamt", "Bisher gefahren", "Ohne Wertverlust", "€"]) expect(t()).not.toContain(teil);
    expect(aufrufe.some((a) => a.type === "car_cost_pilot/haushalt")).toBe(false);
  });

  it.each([
    ["Fahrzeug", ["Alpha", "Bravo", "Charlie", "Delta"], []],
    ["ct/km", ["Bravo", "Alpha", "Charlie"], ["Delta"]],
    ["€/Monat", ["Bravo", "Alpha", "Charlie"], ["Delta"]],
    ["€/Jahr", ["Bravo", "Alpha", "Charlie"], ["Delta"]],
    ["Fahrleistung", ["Alpha", "Charlie", "Bravo"], ["Delta"]],
    ["Energie", ["Charlie", "Bravo", "Alpha"], ["Delta"]],
  ])("test_p06 Spalte „%s“ sortiert in beide Richtungen, fehlende Werte am Ende", async (spalte, aufsteigend, fehlend) => {
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO, CHARLIE, DELTA, FOXTROT] });
    const erwartet = { ascending: aufsteigend, descending: [...aufsteigend].reverse() };
    await sortiere(sicht(), spalte);
    const erste = richtung(kopf(sicht(), spalte));
    expect(erste).toBeTruthy();
    expect(reihenfolge(t())).toEqual([...erwartet[erste], ...fehlend, "Foxtrot"]);
    await sortiere(sicht(), spalte);
    const zweite = richtung(kopf(sicht(), spalte));
    expect([erste, zweite].sort()).toEqual(["ascending", "descending"]);
    expect(reihenfolge(t())).toEqual([...erwartet[zweite], ...fehlend, "Foxtrot"]);
  });

  it("test_p06 Start Kosten ct/km aufsteigend; „Verbrauch“ sortiert nicht; nicht berechenbare ohne Auswahl", async () => {
    const { sicht, t } = await auf({ fahrzeuge: [FOXTROT, ALPHA, BRAVO, CHARLIE] });
    expect(richtung(kopf(sicht(), "ct/km"))).toBe("ascending");
    const start = ["Bravo", "Alpha", "Charlie", "Foxtrot"];
    expect(reihenfolge(t())).toEqual(start);
    await sortiere(sicht(), "Verbrauch");
    expect(richtung(kopf(sicht(), "Verbrauch"))).toBeUndefined();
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
    for (const teil of ["1.111,00", "13.332,00", HINWEIS]) expect(t()).toContain(teil);
    expect(t()).not.toContain("2.112,29");
    aufraeumen();
    vorbereiten();
    const ohneLeasing = await auf();
    await klick(knopf(ohneLeasing.sicht(), "Ohne Wertverlust"));
    expect(ohneLeasing.t()).not.toContain(HINWEIS);
  });

  it("test_p06 inaktive Fahrzeuge ein und aus; „Bisher gesamt“ und „Bisher gefahren“ stehen immer", async () => {
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO, ECHO] });
    const immer = ["Bisher gesamt", "99.999,00", "Bisher gefahren", "187.654", "2 aktive Fahrzeuge"];
    expect(t()).not.toContain("Echo");
    for (const teil of immer) expect(t()).toContain(teil);
    await inaktive(sicht());
    for (const teil of ["Echo", ...immer]) expect(t()).toContain(teil);
    await inaktive(sicht());
    expect(t()).not.toContain("Echo");
    for (const teil of immer) expect(t()).toContain(teil);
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
    expect(t()).not.toContain("2.112,29");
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

/** Text zwischen zwei Zeilenbeschriftungen. */
function abschnitt(t, von, bis) {
  const a = t.indexOf(von);
  expect(a, von).toBeGreaterThan(-1);
  const b = bis ? t.indexOf(bis, a + von.length) : -1;
  return t.slice(a + von.length, b < 0 ? undefined : b);
}

function kostenzeilen(t) {
  const block = abschnitt(t, "Gesamt, ct/km", "Kosten je Kilometer nach Kategorie");
  const marken = ["im Monat", "im Jahr", "Energie, €/100 km"];
  return {
    jeKm: block.slice(0, block.indexOf(marken[0])),
    monat: abschnitt(block, marken[0], marken[1]),
    jahr: abschnitt(block, marken[1], marken[2]),
    energie: abschnitt(block, marken[2]),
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
    ["zwei", "vergleich/f1/f2", [40.2, 30.3], [30.3, 300, 3600, 8.2]],
    ["drei", "vergleich/f1/f2/f3", [40.2, 30.3, 50.4], [5.3, 30.3, 300, 3600]],
  ])("test_p07 %s Fahrzeuge über die direkte Adresse: Spalten, Gruppen, Stern beim kleinsten Wert", async (_n, pfad, jeKm, mitStern) => {
    const { sicht, t } = await auf({ pfad });
    for (const teil of ["Kosten je Kilometer nach Kategorie", "Nutzung", "In Besitz", "km seit Übernahme", "Fahrleistung, km/Jahr", "Verbrauch"]) {
      expect(t()).toContain(teil);
    }
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual(jeKm);
    expect(sterne(sicht())).toEqual(mitStern.slice().sort((a, b) => a - b));
    expect(anzahlNiedrigste(t())).toBe(4);
    expect(abschnitt(t(), "km seit Übernahme", "Fahrleistung")).toContain("20.000");
    expect(abschnitt(t(), "Nutzung")).toContain("5,1");
  });

  it("test_p07 Gleichstand: alle gleichen Werte tragen den Stern", async () => {
    const gleich = vergleich([K.f1, { ...K.f1, fahrzeug_id: "f2", besitz_id: "b-f2" }]);
    const { t } = await auf({ pfad: "vergleich/f1/f2", antworten: { vergleich: gleich } });
    expect(anzahlNiedrigste(t())).toBe(8);
  });

  it("test_p07 fehlt ein Wert in der Zeile, trägt kein Wert den Stern", async () => {
    const { t } = await auf({ fahrzeuge: [ALPHA, BRAVO, DELTA], pfad: "vergleich/f1/f2/f4" });
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual([40.2, 30.3]);
    expect(anzahlNiedrigste(t())).toBe(0);
  });

  it("test_p07 Kategorien nur bei Bedarf, Reihenfolge wie „Was ein Kilometer kostet“, Summe passt zum Gesamtwert", async () => {
    const { t } = await auf({ pfad: "vergleich/f1/f2" });
    const block = abschnitt(t(), "Kosten je Kilometer nach Kategorie", "Nutzung");
    const namen = ["Wertverlust", "Kraftstoff", "Versicherung", "Wartung", "Einnahme"];
    const stellen = namen.map((n) => block.indexOf(n));
    expect(stellen.every((s) => s >= 0)).toBe(true);
    expect([...stellen].sort((a, b) => a - b)).toEqual(stellen);
    for (const leer of ["Behörde", "Pflege", "Sonstiges", "Dienstwagen", "Leasing"]) expect(block).not.toContain(leer);
    const reihen = namen.map((n, i) => zahlen(abschnitt(block, n, namen[i + 1])));
    for (const r of reihen) expect(r).toHaveLength(2);
    [40.2, 30.3].forEach((gesamt, spalte) => {
      const s = reihen.reduce((a, r) => a + r[spalte], 0);
      expect(Math.abs(s - gesamt)).toBeLessThanOrEqual(0.01 * namen.length);
    });
    expect(reihen[1]).toEqual([10, 8.2]);
  });

  it("test_p07 eine Kategorie, die nur ein Fahrzeug hat, bekommt eine Zeile", async () => {
    const mitPflege = { ...K.f2, kosten: { ...K.f2.kosten, kategorien: { ...K.f2.kosten.kategorien, pflege: posten(22000) } } };
    const { t } = await auf({ pfad: "vergleich/f1/f2", antworten: { vergleich: vergleich([K.f1, mitPflege]) } });
    const block = abschnitt(t(), "Kosten je Kilometer nach Kategorie", "Nutzung");
    expect(abschnitt(block, "Pflege", "Einnahme")).toContain("1,10");
  });

  it("test_p07 ohne Finanzdetails bleibt nur „Nutzung“", async () => {
    const { t } = await auf({ pfad: "vergleich/f1/f2", rechte: RECHTE.erfassen });
    for (const teil of ["Nutzung", "Alpha", "Bravo", "km seit Übernahme"]) expect(t()).toContain(teil);
    for (const teil of ["Gesamt, ct/km", "nach Kategorie", "★", "€"]) expect(t()).not.toContain(teil);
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
    expect(t()).not.toContain("Gesamt, ct/km");
    expect(nebeneinanderKnopf(sicht())).toBeTruthy();
    expect(reihenfolge(t())).toEqual(["Bravo", "Alpha", "Charlie"]);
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
    expect(t()).not.toContain("Gesamt, ct/km");
  });

  it("test_p06 Haushalt: fehlende Werte als Strich, ein Fahrzeug in der Einzahl", async () => {
    const leer = { gesamt: null, gesamt_ohne_wertverlust: null, unterhalt: null, energie: null };
    const antwort = () => ({
      fahrzeuge: [{ fahrzeug_id: "f1", aktiv: true }],
      summe_aktiv: summe(0, 0, 0, 0, 0, { je_monat: leer, je_jahr: leer, fahrleistung_jahr: null }),
      summe_alle: summe(0, 0, 0, 0, 0, { gesamt_cent: null, gesamt_ohne_wertverlust_cent: null, gefahren: null }),
    });
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO], antworten: { haushalt: antwort } });
    expect(t()).toContain("1 aktives Fahrzeug");
    const werte_ = suche(sicht(), "dd").map((d) => text(d).trim().split(" ")[0]);
    expect(werte_.length).toBeGreaterThanOrEqual(4);
    expect(werte_.filter((w) => w !== "–")).toEqual([]);
    expect(abschnitt(t(), "Bisher gesamt", "Bisher gefahren")).toContain("–");
    expect(abschnitt(t(), "Bisher gefahren", "1 aktives Fahrzeug")).toContain("–");
  });

  it("test_p06 „Ohne Wertverlust“ gilt auch für „Bisher gesamt“", async () => {
    const { sicht, t } = await auf({ fahrzeuge: [ALPHA, BRAVO, ECHO] });
    await klick(knopf(sicht(), "Ohne Wertverlust"));
    expect(t()).toContain("44.444,00");
    expect(t()).not.toContain("99.999,00");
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
    expect(abschnitt(abschnitt(t(), "Nutzung"), "Verbrauch")).toContain("–");
  });

  it.each([
    ["zwei", "vergleich/f1/f2", [40.2, 30.3]],
    ["drei", "vergleich/f1/f2/f3", [40.2, 30.3, 50.4]],
  ])("test_p07 am Handy, %s Fahrzeuge: jede Zeile mit Namen und allen Werten", async (_n, pfad, jeKm) => {
    const { t } = await auf({ pfad, narrow: true });
    expect(zahlen(kostenzeilen(t()).jeKm)).toEqual(jeKm);
    for (const teil of ["Alpha", "Bravo", "Nutzung", "In Besitz", "Verbrauch"]) expect(t()).toContain(teil);
    expect(anzahlNiedrigste(t())).toBe(4);
  });
});
