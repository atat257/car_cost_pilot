// Checkheft: Ansicht und Druckansicht. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RECHTE, aufraeumen, aufrufeVon, navLinks, ruhe, setzeRoute, suche, text } from "./hilfen.js";
import { benziner, knopf, schalter, setze, umschalten } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";

let drucke;

beforeEach(() => {
  vorbereiten();
  drucke = [];
  const fenster = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow").get;
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function () {
    const w = fenster.call(this);
    if (w && !w.ersetzt) {
      w.ersetzt = true;
      w.print = () => drucke.push(this);
      w.focus = () => {};
    }
    return w;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.querySelectorAll("iframe").forEach((r) => r.remove());
  aufraeumen();
});

const eintrag = (id, datum, extra = {}) => ({
  id, datum, km: 20000, unterart: "Inspektion", bezeichnung: `Arbeit ${id}`, durchgefuehrt_von: null,
  material: null, bemerkung: null, positionen: [], betrag_cent: 1000, ...extra,
});
// Übernahme am 04.05.2020: e1 liegt davor, e2 genau auf dem Tag.
const EINTRAEGE = [
  eintrag("e1", "2019-03-10", { km: 8000, betrag_cent: 21000 }),
  eintrag("e2", "2020-05-04", {
    km: 12345,
    unterart: "Reifen",
    material: "Winterreifen 205",
    bemerkung: "mit Auswuchten",
    betrag_cent: 26300,
    positionen: [
      { bezeichnung: "Arbeitszeit", material: null, betrag_cent: 14500 },
      { bezeichnung: "Scheiben", material: "MW-4711", betrag_cent: 11800 },
    ],
  }),
  eintrag("e3", "2021-06-15", { unterart: "Hauptuntersuchung", durchgefuehrt_von: "Prüfstelle Nord", betrag_cent: 12000 }),
  eintrag("e4", "2023-01-20", { km: null, unterart: null, betrag_cent: 8000 }),
];
const DATEN = { e1: "10.03.2019", e2: "04.05.2020", e3: "15.06.2021", e4: "20.01.2023" };

/** Wie der Server: Beträge nur mit Recht auf Finanzdetails. */
const antwort = (rechte, liste = EINTRAEGE) => () => ({
  eintraege: rechte.finanzdetails
    ? structuredClone(liste)
    : liste.map(({ betrag_cent, positionen, ...e }) => ({ ...e, positionen: positionen.map(({ betrag_cent: b, ...p }) => p) })),
});

async function oeffnen({ rechte = RECHTE.admin, eintraege, fahrzeuge, id = "f1", narrow = false, language } = {}) {
  return rahmen({
    route: adr(`checkheft/${id}`),
    rechte,
    narrow,
    fahrzeuge: fahrzeuge ?? [benziner(1), benziner(2)],
    antworten: { checkheft: antwort(rechte, eintraege) },
    hass: language ? { language } : {},
  });
}

const gezeigt = (el) => Object.keys(DATEN).filter((id) => text(el).includes(DATEN[id]));
const reihenfolge = (t) => Object.keys(DATEN).filter((id) => t.includes(DATEN[id])).sort((a, b) => t.indexOf(DATEN[a]) - t.indexOf(DATEN[b]));
const zaehle = (t, wort) => t.split(wort).length - 1;
const druckknopf = (el) => knopf(el, "Drucken oder als PDF speichern");

describe("Checkheft, Ansicht", () => {
  it.each(["admin", "erfassen", "finanz", "beides"])("test_p6_Profil %s: Einträge, Kostenschalter nur mit Finanzdetails", async (profil) => {
    const rechte = RECHTE[profil];
    const { el, aufrufe } = await oeffnen({ rechte });
    expect(aufrufeVon(aufrufe, "checkheft").map((a) => a.fahrzeug_id)).toEqual(["f1"]);
    expect(reihenfolge(text(el))).toEqual(["e1", "e2", "e3", "e4"]);
    expect(text(el)).toContain("Checkheft Testwagen 1");
    for (const teil of ["Arbeit e2", "Reifen", "Winterreifen 205", "Arbeitszeit", "Scheiben", "MW-4711", "mit Auswuchten", "Prüfstelle Nord", "Maßnahme", "Durchgeführt von"]) {
      expect(text(el)).toContain(teil);
    }
    expect(text(el)).not.toMatch(/€|Summe seit|NaN|undefined|null/);
    expect(schalter(el, "Kosten zeigen") !== undefined && schalter(el, "Kosten zeigen") !== null).toBe(rechte.finanzdetails);
  });

  it.each(["verwalten", "ohne"])("test_p6_Profil %s: wie bei Fahrzeugen kein Zugriff, kein Abruf", async (profil) => {
    const { el, aufrufe } = await oeffnen({ rechte: RECHTE[profil] });
    expect(aufrufeVon(aufrufe, "checkheft")).toHaveLength(0);
    expect(text(el)).not.toMatch(/Arbeit e\d/);
  });

  it("test_p6_Marke „Vorbesitzer“ nur vor der Übernahme", async () => {
    const { el } = await oeffnen();
    expect(zaehle(text(el), "Vorbesitzer")).toBe(1);
    expect(text(el)).toMatch(/10\.03\.2019\s*Vorbesitzer/);
  });

  it("test_p6_Schalter zeigt Beträge und die Summe ohne Vorbesitzer", async () => {
    const { el } = await oeffnen();
    umschalten(schalter(el, "Kosten zeigen"));
    await ruhe(4);
    for (const teil of ["210,00 €", "263,00 €", "145,00 €", "120,00 €", "80,00 €"]) expect(text(el)).toContain(teil);
    expect(text(el)).toMatch(/Summe seit Übernahme\s*463,00\s*€/);
    umschalten(schalter(el, "Kosten zeigen"));
    await ruhe(4);
    expect(text(el)).not.toContain("€");
  });

  it.each([
    ["Von", "2021-06-15", "", ["e3", "e4"], "200,00"],
    ["Bis", "", "2020-05-04", ["e1", "e2"], "263,00"],
    ["Von und Bis", "2021-01-01", "2022-12-31", ["e3"], "120,00"],
  ])("test_p6_Zeitraum %s grenzt Liste und Summe ein", async (_, von, bis, ids, summe) => {
    const { el } = await oeffnen();
    umschalten(schalter(el, "Kosten zeigen"));
    if (von) setze(el, "Von", von);
    if (bis) setze(el, "Bis", bis);
    await ruhe(4);
    expect(gezeigt(el)).toEqual(ids);
    expect(text(el)).toMatch(new RegExp(`Summe seit Übernahme\\s*${summe}\\s*€`));
  });

  it("test_p6_drei leere Fälle haben je einen eigenen Hinweis", async () => {
    const hinweise = [];
    const leer = await oeffnen({ eintraege: [] });
    expect(druckknopf(leer.el)?.disabled ?? true).toBe(true);
    hinweise.push(text(leer.el));
    aufraeumen();
    const zeitraum = await oeffnen();
    setze(zeitraum.el, "Von", "2030-01-01");
    await ruhe(4);
    expect(gezeigt(zeitraum.el)).toEqual([]);
    expect(druckknopf(zeitraum.el).disabled).toBe(true);
    expect(text(zeitraum.el)).toContain("Zeitraum");
    hinweise.push(text(zeitraum.el));
    aufraeumen();
    const unbekannt = await oeffnen({ id: "gibtesnicht" });
    expect(aufrufeVon(unbekannt.aufrufe, "checkheft")).toHaveLength(0);
    hinweise.push(text(unbekannt.el));
    expect(new Set(hinweise).size).toBe(3);
    expect(hinweise[0]).toContain("Noch nichts");
    expect(hinweise[2]).toMatch(/nicht gefunden/i);
    for (const h of hinweise) expect(h).not.toMatch(/\d{2}\.\d{2}\.\d{4}|undefined/);
  });

  it("test_p6_Handy: Beträge und Summe seit Übernahme mit dem Schalter", async () => {
    const { el } = await oeffnen({ narrow: true });
    expect(text(el)).not.toContain("€");
    umschalten(schalter(el, "Kosten zeigen"));
    await ruhe(4);
    for (const teil of ["210,00 €", "263,00 €", "120,00 €", "80,00 €"]) expect(text(el)).toContain(teil);
    expect(text(el)).toMatch(/Summe seit Übernahme\s*463,00\s*€/);
  });

  it("test_p6_gleiches Datum: nach Kilometerstand, Einträge ohne Kilometerstand bleiben", async () => {
    const tag = (id, km) => eintrag(id, "2021-06-15", { km });
    const { el } = await oeffnen({ eintraege: [tag("o1", null), tag("hoch", 30000), tag("o2", null), tag("tief", 20000)] });
    const t = text(el);
    for (const id of ["o1", "o2", "hoch", "tief"]) expect(t).toContain(`Arbeit ${id}`);
    expect(t.indexOf("Arbeit tief")).toBeLessThan(t.indexOf("Arbeit hoch"));
    expect(t).not.toMatch(/NaN|undefined|null/);
  });

  it.each([[false, true], [true, false]])("test_p6_schmal=%s: Druckschaltfläche nur in der PC-Darstellung", async (narrow, da) => {
    const { el } = await oeffnen({ narrow });
    expect(gezeigt(el)).toEqual(["e1", "e2", "e3", "e4"]);
    expect(Boolean(druckknopf(el))).toBe(da);
  });

  it("test_p6_direkte Adresse, „Zurück“, Navigation und Wechsel des Fahrzeugs", async () => {
    const { el, aufrufe } = await oeffnen();
    const zurueck = suche(el, "a").find((a) => a.getAttribute("aria-label") === "Zurück");
    expect(zurueck.getAttribute("href")).toBe("/car_cost_pilot/fahrzeuge/f1");
    const marken = navLinks(el).filter((a) => a.getAttribute("aria-current") === "page");
    expect(marken.map((a) => a.textContent.trim())).toContain("Fahrzeuge");
    expect(marken.every((a) => a.textContent.trim() === "Fahrzeuge")).toBe(true);
    expect(navLinks(el).some((a) => a.textContent.includes("Checkheft"))).toBe(false);
    setzeRoute(el, "/checkheft/f2");
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "checkheft").at(-1).fahrzeug_id).toBe("f2");
    expect(text(el)).toContain("Checkheft Testwagen 2");
  });
});

/** Drückt die Schaltfläche und liefert den Rahmen der Druckansicht. */
async function drucke1(el) {
  druckknopf(el).click();
  await ruhe(6);
  const alle = document.querySelectorAll("iframe");
  expect(alle).toHaveLength(1);
  return alle[0];
}
// Nur die Liste: die Kopfdaten nennen auch den Tag der Übernahme.
const listentext = (r) => [...r.contentDocument.querySelectorAll("tbody")].map((b) => b.textContent).join(" ");
const seitentext = (r) => r.contentDocument.body.textContent.replace(/\s+/g, " ").trim();
const heute = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

describe("Checkheft, Druckansicht", () => {
  it.each([
    ["ohne Kosten", false, ""],
    ["mit Kosten", true, ""],
    ["mit Zeitraum", false, "2021-01-01"],
    ["mit Kosten und Zeitraum", true, "2021-01-01"],
  ])("test_p7_%s: gleiche Einträge wie die Ansicht, ein Druckaufruf", async (_, kosten, von) => {
    const { el } = await oeffnen();
    if (kosten) umschalten(schalter(el, "Kosten zeigen"));
    if (von) setze(el, "Von", von);
    await ruhe(4);
    const r = await drucke1(el);
    const t = seitentext(r);
    expect(reihenfolge(listentext(r))).toEqual(gezeigt(el));
    expect(drucke).toEqual([r]);
    expect(t.includes("€")).toBe(kosten);
    if (kosten) expect(t).toMatch(new RegExp(`Summe seit Übernahme\\s*${von ? "200,00" : "463,00"}\\s*€`));
    expect(zaehle(t, "Vorbesitzer")).toBe(von ? 0 : 1);
    for (const teil of ["Testwagen 1", "Maßnahme", "Durchgeführt von"]) expect(t).toContain(teil);
    expect(r.contentDocument.title).toBe(`Checkheft Testwagen 1 ${heute()}`);
    expect(r.contentDocument.documentElement.lang).toBe("de");
  });

  it.each([
    ["Von und Bis", "2021-01-01", "2022-12-31", ["01.01.2021", "31.12.2022"]],
    ["nur Bis", "", "2020-12-31", ["31.12.2020"]],
  ])("test_p7_Zeitraum %s steht auf dem Ausdruck", async (_, von, bis, angaben) => {
    const { el } = await oeffnen();
    if (von) setze(el, "Von", von);
    setze(el, "Bis", bis);
    await ruhe(4);
    const r = await drucke1(el);
    expect(reihenfolge(listentext(r))).toEqual(gezeigt(el));
    for (const angabe of angaben) expect(seitentext(r)).toContain(angabe);
    expect(seitentext(r)).not.toMatch(/\{|undefined/);
  });

  it("test_p7_Sprache des Dokuments folgt der Oberfläche", async () => {
    const { el } = await oeffnen({ language: "en" });
    suche(el, "button").find((b) => /PDF/.test(b.textContent)).click();
    await ruhe(6);
    const r = document.querySelector("iframe");
    expect(r.contentDocument.documentElement.lang).toBe("en");
    expect(r.contentDocument.title).toMatch(new RegExp(`Testwagen 1 ${heute()}$`));
    expect(r.contentDocument.title).not.toContain("Checkheft");
    expect(seitentext(r)).not.toMatch(/Maßnahme|Durchgeführt|Vorbesitzer/);
  });

  it("test_p7_HTML in Namen und Einträgen bleibt Text", async () => {
    const boese = "<img src=x onerror=window.__ausgefuehrt=1>";
    const { el } = await oeffnen({
      fahrzeuge: [benziner(1, { name: boese })],
      eintraege: [eintrag("e3", "2021-06-15", { bezeichnung: `<b>x</b>${boese}`, material: boese })],
    });
    const r = await drucke1(el);
    expect(r.contentDocument.querySelectorAll("img")).toHaveLength(0);
    expect(r.contentDocument.title).toContain(boese);
    expect(seitentext(r)).toContain(`<b>x</b>${boese}`);
    expect(window.__ausgefuehrt).toBeUndefined();
  });

  it("test_p7_Rahmen wird nach dem Drucken entfernt; ein zweites Drucken ersetzt ihn", async () => {
    const { el } = await oeffnen();
    const erster = await drucke1(el);
    const zweiter = await drucke1(el);
    expect(zweiter).not.toBe(erster);
    expect(erster.isConnected).toBe(false);
    expect(drucke).toHaveLength(2);
    zweiter.contentWindow.dispatchEvent(new zweiter.contentWindow.Event("afterprint"));
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
  });
});
