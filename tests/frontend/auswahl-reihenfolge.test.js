// Auswahllisten stehen nach dem angezeigten Text in der Sprache der Oberfläche. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aufraeumen, ruhe, suche, unterartenVoll } from "./hilfen.js";
import { feld } from "./hilfen-erfassung.js";
import { AUSWAHL_KOSTEN, kategorieFeld, kategorieWaehlen, optionen } from "./hilfen-kosten.js";
import { adr, kostenDialog, rahmen, vorbereiten } from "./hilfen-ap7b.js";

beforeEach(() => vorbereiten());
afterEach(() => aufraeumen());

const sortiert = (liste, sprache) => [...liste].sort(new Intl.Collator(sprache, { numeric: true }).compare);
const TAGS = ["Urlaubsbahn", "Zweite Bahn", "Autobahn", "Bahnhof Zubringer"];
const UNTER = ["Zubehör", "Pos 10", "Ölpflege", "apfel", "Pos 2", "Politur"];
const auswahl = (extra = {}) => ({ ...AUSWAHL_KOSTEN, ...extra });

async function vorschlaege(el, name, eingabe) {
  const ctrl = feld(el, name);
  ctrl.focus();
  ctrl.value = eingabe;
  ctrl.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await ruhe(4);
  return suche(el, '[role="option"]').map((o) => o.textContent.trim());
}

describe("Reihenfolge der Auswahllisten", () => {
  it.each(["de", "en"])("test_p9_Kategorien nach angezeigtem Text (%s), umbenannte an neuer Stelle, leerer Eintrag zuerst", async (language) => {
    const kategorien = AUSWAHL_KOSTEN.kategorien.map((k) => (k.schluessel === "wartung" ? { ...k, name: "Äußeres" } : k));
    const { el, hass } = await kostenDialog({ antworten: { auswahllisten: auswahl({ kategorien }) } });
    if (language === "en") {
      el.hass = { ...hass, language: "en" };
      await ruhe(10);
    }
    const ctrl = language === "de" ? kategorieFeld(el) : suche(el, "select").filter((s) => [...s.options].some((o) => o.value === "wartung")).at(-1);
    const liste = optionen(ctrl);
    const namen = liste.filter(([wert]) => wert !== "").map(([, name]) => name);
    expect(namen).toContain("Äußeres");
    expect(namen).toEqual(sortiert(namen, language));
    expect(liste.findIndex(([wert]) => wert === "")).toBeLessThanOrEqual(0);
  });

  it("test_p9_Unterarten: Umlaute, Groß und Klein, Ziffern als Zahlen", async () => {
    const { el } = await kostenDialog({
      antworten: { auswahllisten: auswahl({ unterarten: unterartenVoll({ pflege: UNTER }) }) },
    });
    kategorieWaehlen(el, "pflege");
    await ruhe(4);
    const ctrl = feld(el, "Unterart");
    const namen =
      ctrl.localName === "select" ? optionen(ctrl).map(([, n]) => n) : await vorschlaege(el, "Unterart", "");
    expect(namen.filter((n) => UNTER.includes(n))).toEqual(["apfel", "Ölpflege", "Politur", "Pos 2", "Pos 10", "Zubehör"]);
  });

  it("test_p9_beim Tippen stehen Treffer am Wortanfang vorn, beide Gruppen alphabetisch", async () => {
    const { el } = await rahmen({ route: adr("tanken"), antworten: { auswahllisten: auswahl({ tags: TAGS }) } });
    await ruhe(10);
    const tags = suche(el, "ccp-auswahlfeld").find((f) => `${f.beschriftung}`.startsWith("Tags"));
    const ctrl = suche(tags, "input")[0];
    ctrl.focus();
    ctrl.value = "bahn";
    ctrl.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await ruhe(4);
    const namen = suche(tags, '[role="option"]').map((o) => o.textContent.trim());
    expect(namen.filter((n) => TAGS.includes(n))).toEqual(["Bahnhof Zubringer", "Zweite Bahn", "Autobahn", "Urlaubsbahn"]);
  });
});
