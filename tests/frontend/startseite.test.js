// Startseite am Handy: Wirkung beim Öffnen und Auswahl unter „Darstellung“. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aufraeumen, aufrufeVon, aufschiebbar, navEintraege, RECHTE, ruhe, suche, text, wirfFehler } from "./hilfen.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";

beforeEach(() => vorbereiten());
afterEach(() => aufraeumen());

const eigene = (start_mobil) => ({ darstellung: "auto", jahre_zusammenfassen: "aus", start_mobil });
const aktiv = (el) => navEintraege(el).find((e) => e.a.getAttribute("aria-current") === "page")?.text;
const oeffnen = async ({ wert, antwort, narrow = true, route = "/car_cost_pilot", rechte = RECHTE.admin, antworten = {} } = {}) => {
  const r = await rahmen({ route, narrow, rechte, antworten: { eigene_einstellungen: antwort ?? eigene(wert), ...antworten } });
  await ruhe(10);
  return r;
};

describe("Start am Handy", () => {
  it.each([
    ["tanken", "Erfassen"],
    ["tankungen", "Energie"],
    ["fahrzeuge", "Fahrzeuge"],
    ["kosten", "Kosten"],
  ])("test_p15_Einstellung %s öffnet „%s“", async (wert, name) => {
    const { el } = await oeffnen({ wert });
    expect(aktiv(el)).toContain(name);
  });

  it.each([
    ["am PC", { wert: "kosten", narrow: false }, undefined],
    ["Adresse nennt eine Ansicht", { wert: "kosten", route: adr("tankungen") }, "Energie"],
    ["Fehler", { antwort: wirfFehler("unbekannt", "x") }, "Erfassen"],
    ["Antwort ohne Feld", { antwort: { darstellung: "auto" } }, "Erfassen"],
  ])("test_p15_%s", async (_n, optionen, name) => {
    const { el } = await oeffnen(optionen);
    if (name) expect(aktiv(el)).toContain(name);
    else expect(aktiv(el)).not.toContain("Kosten");
  });

  it("test_p15_fehlt das Recht für die gewählte Ansicht, gilt die bisherige Regel", async () => {
    const { el } = await oeffnen({ wert: "tanken", rechte: RECHTE.finanz });
    expect(aktiv(el)).toBeDefined();
    expect(aktiv(el)).not.toContain("Erfassen");
  });

  it("test_p15_bis zur Antwort steht „Lädt …“ und keine andere Ansicht", async () => {
    const spaeter = aufschiebbar();
    const { el, aufrufe } = await oeffnen({ antwort: () => spaeter.versprechen });
    expect(text(el)).toContain("Lädt …");
    expect(aufrufeVon(aufrufe, "tankungen")).toEqual([]);
    expect(aufrufeVon(aufrufe, "auswahllisten")).toEqual([]);
    spaeter.aufloesen(eigene("kosten"));
    await ruhe(12);
    expect(aktiv(el)).toContain("Kosten");
  });
});

describe("Karte „Startseite am Handy“", () => {
  const liste = (el) => suche(el, "select").find((s) => [...s.options].some((o) => o.textContent.trim() === "Kosten"));
  const darstellung = (optionen = {}) => oeffnen({ narrow: false, route: adr("verwaltung/darstellung"), wert: "tanken", ...optionen });
  const waehle = async (el, wert) => {
    const ctrl = liste(el);
    ctrl.value = wert;
    ctrl.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    ctrl.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await ruhe(10);
  };

  it.each([
    ["admin", true],
    ["finanz", false],
  ])("test_p15_Karte und Hinweis, angeboten wird nur Erlaubtes (%s)", async (profil, erfassen) => {
    const { el } = await darstellung({ rechte: RECHTE[profil] });
    expect(text(el)).toContain("Startseite am Handy");
    expect(text(el)).toContain("Gilt, wenn du Car Cost Pilot am Handy öffnest.");
    const namen = [...liste(el).options].map((o) => o.textContent.trim());
    expect(namen.includes("Erfassen")).toBe(erfassen);
    if (erfassen) expect([...namen].sort()).toEqual(["Energie", "Erfassen", "Fahrzeuge", "Kosten"]);
  });

  it("test_p15_die Wahl wird sofort gespeichert", async () => {
    const { el, aufrufe } = await darstellung({ antworten: { eigene_einstellung_speichern: {} } });
    await waehle(el, "kosten");
    expect(aufrufeVon(aufrufe, "eigene_einstellung_speichern")).toMatchObject([{ schluessel: "start_mobil", wert: "kosten" }]);
    expect(liste(el).value).toBe("kosten");
  });

  it("test_p15_ein Fehler beim Speichern stellt den alten Wert wieder her", async () => {
    const { el } = await darstellung({ antworten: { eigene_einstellung_speichern: wirfFehler("unbekannt", "x") } });
    await waehle(el, "kosten");
    expect(liste(el).value).toBe("tanken");
    expect(suche(el, '[role="alert"]').length).toBeGreaterThan(0);
  });
});
