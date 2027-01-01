// Das in Fahrzeugansicht oder Checkheft geöffnete Fahrzeug ist in „Energie“ und „Kosten“ gewählt. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aufraeumen, ruhe, setzeRoute } from "./hilfen.js";
import { benziner, knopf } from "./hilfen-erfassung.js";
import { adr, gedrueckt, rahmen, vorbereiten } from "./hilfen-ap7b.js";
import { antwortenDetail } from "./hilfen-fahrzeuge.js";

beforeEach(() => vorbereiten());
afterEach(() => aufraeumen());

const FLOTTE = [1, 2, 3].map((n) => benziner(n));
const oeffnen = async (route) => {
  const r = await rahmen({ route: adr(route), fahrzeuge: FLOTTE, antworten: antwortenDetail() });
  await ruhe(8);
  return r;
};
const gehe = async (el, pfad) => {
  setzeRoute(el, adr(pfad));
  await ruhe(12);
};

describe("gewähltes Fahrzeug bleibt gewählt", () => {
  it.each(["fahrzeuge/f2", "checkheft/f2"])("test_p14_%s: „Energie“ und „Kosten“ zeigen dieses Fahrzeug, „Erfassen“ nicht", async (route) => {
    const { el } = await oeffnen(route);
    for (const ziel of ["tankungen", "kosten"]) {
      await gehe(el, ziel);
      expect(gedrueckt(el, "Testwagen 2"), ziel).toBe(true);
    }
    await gehe(el, "tanken");
    expect(gedrueckt(el, "Testwagen 2")).toBe(false);
  });

  it("test_p14_eine spätere Wahl bleibt, ein unbekanntes Fahrzeug ändert nichts", async () => {
    const { el } = await oeffnen("fahrzeuge/f2");
    await gehe(el, "kosten");
    knopf(el, "Testwagen 3").click();
    await ruhe(8);
    await gehe(el, "tankungen");
    expect(gedrueckt(el, "Testwagen 3")).toBe(true);
    await gehe(el, "fahrzeuge/gibtesnicht");
    await gehe(el, "kosten");
    expect(gedrueckt(el, "Testwagen 3")).toBe(true);
  });

  it("test_p14_nach einem Benutzerwechsel ist nichts vorgemerkt", async () => {
    const { el, hass } = await oeffnen("fahrzeuge/f2");
    await gehe(el, "fahrzeuge");
    el.hass = { ...hass, user: { id: "u2", is_admin: false } };
    await ruhe(12);
    await gehe(el, "kosten");
    expect(gedrueckt(el, "Testwagen 2")).toBe(false);
  });
});
