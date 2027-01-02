// Trennzeichen in Zahlenfeldern: Anzeige außerhalb des Felds mit, beim Tippen ohne. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aufraeumen, aufrufeVon, oeffneEintrag, RECHTE, ruhe } from "./hilfen.js";
import { benziner, feld, uhr, uhrZurueck } from "./hilfen-erfassung.js";
import { kostenOeffnen, kostenSpeichern, posten, tasten } from "./hilfen-kosten.js";
import { adr, kostenDialog, posAnlegen, rahmen, vorbereiten } from "./hilfen-ap7b.js";

beforeEach(() => {
  vorbereiten();
  uhr();
});
afterEach(() => {
  uhrZurueck();
  aufraeumen();
});

async function tippe(ctrl, wert) {
  ctrl.focus();
  ctrl.value = wert;
  ctrl.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await ruhe(3);
}
async function verlasse(ctrl) {
  ctrl.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  ctrl.blur();
  await ruhe(3);
}

describe("Anzeige beim Tippen und Verlassen", () => {
  it.each([
    ["de", "Kilometerstand", "145230", "145.230"],
    ["de", "Gesamtpreis", "1234,50", "1.234,50"],
    ["en", "Odometer", "145230", "145,230"],
    ["en", "Total price", "1234.50", "1,234.50"],
  ])("test_p8_%s %s: ohne Trennzeichen im Feld, mit nach dem Verlassen", async (language, name, roh, angezeigt) => {
    const { el } = await rahmen({ route: adr("tanken"), fahrzeuge: [benziner(1)], hass: { language } });
    await ruhe(8);
    const ctrl = feld(el, name);
    await tippe(ctrl, roh);
    expect(ctrl.value).toBe(roh);
    await verlasse(ctrl);
    expect(feld(el, name).value).toBe(angezeigt);
    feld(el, name).focus();
    await ruhe(3);
    expect(feld(el, name).value).toBe(roh);
  });

  it.each([
    ["Kilometerstand", "145.230", "145230"],
    ["Gesamtpreis", "1.234,50", "1234,50"],
  ])("test_p8_%s: getippte Trennzeichen fallen beim Verlassen aus dem gehaltenen Wert", async (name, getippt, roh) => {
    const { el } = await rahmen({ route: adr("tanken"), fahrzeuge: [benziner(1)] });
    await ruhe(8);
    await tippe(feld(el, name), getippt);
    await verlasse(feld(el, name));
    expect(feld(el, name).value).toBe(getippt);
    feld(el, name).focus();
    await ruhe(3);
    expect(feld(el, name).value).toBe(roh);
  });

  it("test_p8_eine unlesbare Eingabe bleibt beim Verlassen stehen", async () => {
    const { el } = await rahmen({ route: adr("tanken"), fahrzeuge: [benziner(1)] });
    await ruhe(8);
    await tippe(feld(el, "Gesamtpreis"), "12.34,5");
    await verlasse(feld(el, "Gesamtpreis"));
    expect(feld(el, "Gesamtpreis").value).toBe("12.34,5");
  });

  it("test_p8_die errechnete Summe der Positionen zeigt Trennzeichen", async () => {
    const { el } = await kostenDialog();
    await posAnlegen(el, [
      { bezeichnung: "Teil-A", betrag: "1000,00" },
      { bezeichnung: "Teil-B", betrag: "234,50" },
    ]);
    expect(feld(el, "Summe der Positionen").value).toBe("1.234,50");
  });

  it("test_p8_ein vorhandener Wert steht mit Trennzeichen da; Öffnen und Verlassen ist keine Änderung", async () => {
    const r = await kostenOeffnen({
      zeilen: [posten(1, { kategorie: "pflege", betrag_cent: 123450, km: 145230 })],
      antworten: { fahrzeuge: { eintraege: [benziner(1)] }, kostenposten_speichern: { id: "k1" } },
      rechte: RECHTE.admin,
    });
    await oeffneEintrag(r.el);
    tasten(r.el, "Bearbeiten").at(-1).click();
    await ruhe(10);
    for (const [name, wert, roh] of [
      ["Betrag", "1.234,50", "1234,50"],
      ["Kilometerstand", "145.230", "145230"],
    ]) {
      const ctrl = feld(r.el, name);
      expect(ctrl.value).toBe(wert);
      ctrl.focus();
      await ruhe(3);
      expect(ctrl.value).toBe(roh);
      await verlasse(ctrl);
      expect(ctrl.value).toBe(wert);
    }
    await kostenSpeichern(r.el);
    expect(aufrufeVon(r.aufrufe, "kostenposten_speichern")).toEqual([]);
  });
});
