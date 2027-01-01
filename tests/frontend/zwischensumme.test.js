// Zwischensumme in „Kosten“ bei gewählter Kategorie oder Suchtext. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aufraeumen, RECHTE, ruhe, suche, text } from "./hilfen.js";
import { uhr, uhrZurueck, waehle } from "./hilfen-erfassung.js";
import { kostenAntwort, kostenOeffnen, posten, tagN } from "./hilfen-kosten.js";
import { vorbereiten } from "./hilfen-ap7b.js";
import { detail } from "./hilfen-fahrzeuge.js";

beforeEach(() => {
  vorbereiten();
  uhr();
});
afterEach(() => {
  uhrZurueck();
  aufraeumen();
});

const glatt = (el) => text(el).replace(/\s+/g, " ");
const ereignisse = async (ctrl) => {
  ctrl.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  ctrl.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await ruhe(8);
};
const kategorie = (el, name) => waehle(el, "Kategorie", name);
async function suchen(el, wert) {
  const ctrl = suche(el, "input").find((i) => i.getAttribute("aria-label") === "Suche");
  ctrl.value = wert;
  await ereignisse(ctrl);
}

const ZEILEN = [
  posten(1, { bezeichnung: "Alpha", betrag_cent: 123456 }),
  posten(2, { bezeichnung: "Beta", betrag_cent: -2000 }),
  posten(3, { bezeichnung: "Gamma", betrag_cent: 700, kategorie: "sonstiges" }),
  posten(4, { bezeichnung: "Alt", betrag_cent: 8000, datum: "2019-03-01" }),
  posten(5, { bezeichnung: "Wartet", betrag_cent: 9900, status: "offen" }),
];

describe("Zwischensumme", () => {
  it("test_p10_ohne Auswahl und ohne Suchtext steht nichts da", async () => {
    const { el } = await kostenOeffnen({ zeilen: ZEILEN, warteAuf: "Alpha" });
    expect(glatt(el)).not.toContain("Zwischensumme");
  });

  it("test_p10_Kategorie: Erstattung negativ, vor Übernahme genannt, offene nicht gezählt, kein Serverbefehl", async () => {
    const { el, aufrufe } = await kostenOeffnen({ zeilen: ZEILEN, warteAuf: "Alpha" });
    const vorher = aufrufe.length;
    await kategorie(el, "Pflege");
    expect(glatt(el)).toContain("Zwischensumme: 1.294,56 €");
    expect(glatt(el)).toContain("3 Einträge");
    expect(glatt(el)).toContain("davon vor Übernahme: 80,00 €");
    expect(glatt(el)).toMatch(/ohne 1 offenen? Posten/);
    expect(aufrufe.length).toBe(vorher);
  });

  it.each([
    ["nur Suchtext", null, "Alpha", "1.234,56 €", "1 Eintrag"],
    ["Kategorie und Suchtext", "Sonstiges", "Gam", "7,00 €", "1 Eintrag"],
  ])("test_p10_%s", async (_n, kat, wort, summe, anzahl) => {
    const { el } = await kostenOeffnen({ zeilen: ZEILEN, warteAuf: "Alpha" });
    if (kat) await kategorie(el, kat);
    await suchen(el, wort);
    expect(glatt(el)).toContain(`Zwischensumme: ${summe}`);
    expect(glatt(el)).toContain(anzahl);
    expect(glatt(el)).not.toContain("davon vor Übernahme");
    expect(glatt(el)).not.toContain("offene Posten zählen");
  });

  it("test_p10_auch Einträge hinter „Weitere anzeigen“ zählen", async () => {
    const zeilen = Array.from({ length: 51 }, (_, i) => posten(i + 1, { betrag_cent: 100, datum: tagN(i + 1) }));
    const { el } = await kostenOeffnen({ zeilen, warteAuf: "Posten 51" });
    await kategorie(el, "Pflege");
    expect(glatt(el)).toContain("Zwischensumme: 51,00 €");
    expect(glatt(el)).toContain("51 Einträge");
  });

  it("test_p10_ohne Finanzdetails keine Summe", async () => {
    const { el } = await kostenOeffnen({ zeilen: ZEILEN, rechte: RECHTE.erfassen, warteAuf: "Alpha" });
    await suchen(el, "Alpha");
    expect(glatt(el)).not.toContain("Zwischensumme");
  });

  it("test_p10_auch im Fenster „Kosten“ der Fahrzeugansicht", async () => {
    const { el } = await detail({ antworten: { kostenposten: kostenAntwort(ZEILEN) } });
    await ruhe(8);
    suche(el, "button").find((b) => !b.closest("nav") && b.textContent.trim() === "Kosten").click();
    await ruhe(10);
    await suchen(el, "Alpha");
    expect(glatt(el)).toContain("Zwischensumme: 1.234,56 €");
  });
});
