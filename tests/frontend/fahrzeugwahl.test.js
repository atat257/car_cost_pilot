// Fahrzeugwahl in „Kosten“, „Energie“ und im Kostenformular: Umschaltgruppe oder Auswahlfeld (AP8). Daten erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aufraeumen, suche } from "./hilfen.js";
import { benziner } from "./hilfen-erfassung.js";
import { adr, fahrzeugKnoepfe, kostenDialog, rahmen, vorbereiten } from "./hilfen-ap7b.js";

beforeEach(() => vorbereiten());
afterEach(() => aufraeumen());

const flotte = (namen) => namen.map((name, i) => benziner(i + 1, { name }));
const kurz = (n) => Array.from({ length: n }, (_, i) => `Auto ${i + 1}`);
// Drei Namen mit zusammen 60 bzw. 61 Zeichen.
const lang = (letzte) => ["A".repeat(20), "B".repeat(20), "C".repeat(letzte)];
const felder = (el) => suche(el, "ccp-auswahlfeld").filter((f) => `${f.beschriftung}`.startsWith("Fahrzeug"));
const knoepfe = (el, namen) => fahrzeugKnoepfe(el).filter((k) => namen.includes(k));

const FAELLE = [
  ["fünf Fahrzeuge", kurz(5), false],
  ["sechs Fahrzeuge", kurz(6), true],
  ["60 Zeichen", lang(20), false],
  ["61 Zeichen", lang(21), true],
];

describe.each(FAELLE)("test_p10 Fahrzeugwahl bei %s", (_n, namen, liste) => {
  const pruefe = (bereich) => {
    expect(felder(bereich)).toHaveLength(liste ? 1 : 0);
    expect(knoepfe(bereich, namen)).toHaveLength(liste ? 0 : namen.length);
  };

  it.each(["kosten", "tankungen"])("in der Werkzeugleiste (%s)", async (route) => {
    const { el } = await rahmen({ route: adr(route), fahrzeuge: flotte(namen) });
    pruefe(el);
    if (liste) expect(Boolean(felder(el)[0].kompakt ?? felder(el)[0].hasAttribute("kompakt"))).toBe(true);
  });

  it("im Kostenformular", async () => {
    const { el } = await kostenDialog({ fahrzeuge: flotte(namen) });
    pruefe(suche(el, "ccp-dialog").at(-1));
  });
});
