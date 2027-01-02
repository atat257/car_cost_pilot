// Anordnung des Bordcomputers am Handy: Ladestand darüber, beide Werte direkt beieinander. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alleElemente, aufraeumen, ruhe } from "./hilfen.js";
import { benziner, feld, knopf, schalter, umschalten, uhr, uhrZurueck } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";
import { ELEKTRISCH } from "./hilfen-fahrzeuge.js";

beforeEach(() => {
  vorbereiten();
  uhr();
});
afterEach(() => {
  uhrZurueck();
  aufraeumen();
});

describe("Tanken am Handy", () => {
  it.each([
    ["Benzin", {}],
    ["Diesel mit AdBlue-Schalter", { kraftstoffart: "diesel" }],
  ])("test_p13_AB01 (%s): kein leerer Platzhalter vor „Datum“ und „Uhrzeit“", async (_n, angaben) => {
    const { el } = await rahmen({ route: adr("tanken"), fahrzeuge: [benziner(1, angaben)], narrow: true });
    await ruhe(8);
    expect(Boolean(schalter(el, "AdBlue"))).toBe(angaben.kraftstoffart === "diesel");
    for (const voll of [true, false]) {
      const schalt = schalter(el, "Vollgetankt");
      const an = schalt.checked ?? schalt.getAttribute("aria-checked") === "true";
      if (an !== voll) {
        umschalten(schalt);
        await ruhe(6);
      }
      // Eine leere Zelle nimmt in der zweispaltigen Anordnung eine halbe Zeile ein
      const zellen = [...feld(el, "Datum").closest("form").children];
      const leer = zellen.filter((z) => z.tagName === "DIV" && !z.childElementCount && !z.textContent.trim());
      expect(leer).toHaveLength(0);
    }
  });
});

describe("Bordcomputer beim Laden am Handy", () => {
  it.each([
    ["Elektro", ELEKTRISCH],
  ])("test_p13_%s: Ladestand über dem Bereich, „Ab Reset“ und „Ab Laden“ zusammen", async (_n, fz) => {
    const { el } = await rahmen({ route: adr("tanken"), fahrzeuge: [benziner(1, fz)], narrow: true });
    await ruhe(8);
    if (knopf(el, "Ladevorgang")) {
      knopf(el, "Ladevorgang").click();
      await ruhe(8);
    }
    for (const voll of [false, true]) {
      const schalt = schalter(el, "Vollgeladen");
      const an = schalt.checked ?? schalt.getAttribute("aria-checked") === "true";
      if (an !== voll) {
        umschalten(schalt);
        await ruhe(6);
      }
      const felder = alleElemente(el).filter((e) => e.matches("input, select, textarea"));
      const reset = felder.indexOf(feld(el, "Ab Reset"));
      expect(reset).toBeGreaterThanOrEqual(0);
      expect(felder.indexOf(feld(el, "Ab Laden"))).toBe(reset + 1);
      const stand = feld(el, "Ladestand vorher");
      expect(stand === undefined).toBe(voll);
      if (stand) expect(felder.indexOf(stand)).toBeLessThan(reset);
    }
  });
});
