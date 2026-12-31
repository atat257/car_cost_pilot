// AP11 P9: eine weitere Sprache erscheint im Panel, in allen Ansichten, in Fehlertexten und in der Druckansicht.
// Die Testsprachen ersetzen nur das Laden der Tabelle; das Erkennen neuer Sprachdateien prüft sprachen-dummy.test.js.
// Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import de from "../../custom_components/car_cost_pilot/frontend/sprachen/de.js";
import en from "../../custom_components/car_cost_pilot/frontend/sprachen/en.js";
import { PANEL, VERSION, alleElemente, aufraeumen, erzeugeHass, lade, ruhe, suche, text, wirfFehler } from "./hilfen.js";
import { AUSWAHL, benziner, tankung } from "./hilfen-erfassung.js";
import { antwortenDetail } from "./hilfen-fahrzeuge.js";
import { posten } from "./hilfen-kosten.js";
import { antwortenFuer, vorbereiten } from "./hilfen-ap7b.js";

/** `yy` und `xx` antworten erst, wenn der Test das Tor öffnet. */
const tore = vi.hoisted(() => ({}));

vi.mock("../../custom_components/car_cost_pilot/frontend/sprachen/index.js", async (original) => {
  const echt = await original();
  const englisch = (await vi.importActual("../../custom_components/car_cost_pilot/frontend/sprachen/en.js")).default;
  return {
    ...echt,
    ladeSprache: async (language) => {
      const code = /^(zz|yy|xx)(-|$)/i.exec(language ?? "")?.[1].toLowerCase();
      if (!code) return echt.ladeSprache(language);
      await tore[code];
      return { code, tabelle: Object.fromEntries(Object.entries(englisch).map(([k, v]) => [k, `${code} ${v}`])) };
    },
  };
});

const EINTRAG = {
  id: "e1", datum: "2021-06-15", km: 20000, unterart: "Inspektion", bezeichnung: "Arbeit Muster", durchgefuehrt_von: null,
  material: null, bemerkung: null, positionen: [], betrag_cent: 1000,
};

function antworten(extra = {}) {
  return antwortenFuer([benziner(1)], {
    ...antwortenDetail(),
    haushalt: { aktive: null, alle: null },
    km_verlauf: { eintraege: [] },
    besitzjahre: { eintraege: [] },
    checkheft: { eintraege: [EINTRAG] },
    kostenposten: { eintraege: [posten(1)] },
    tankungen: { eintraege: [tankung(1)] },
    tankungsliste: { eintraege: [tankung(1, { fahrzeug_id: "f1" })] },
    ladungsliste: { eintraege: [] },
    kostenposten_vorschlaege: { eintraege: [] },
    eigene_einstellungen: {},
    einstellungen: { papierkorb_tage: 41, protokoll_monate: 17, sync: {}, standard_land: "DE", standard_waehrung: "EUR" },
    regeln: { eintraege: [] },
    papierkorb: { eintraege: [] },
    berechtigungen: { eintraege: [], benutzer: [{ id: "u2", name: "Testperson Zwei", admin: false, aktiv: true }] },
    protokoll: { eintraege: [], gesamt: 0 },
    fahrzeugbilder_klein: { bilder: {} },
    ...extra,
  });
}

async function oeffne(language, { route = "/fahrzeuge", extra = {} } = {}) {
  await lade();
  const r = erzeugeHass({ antworten: antworten(extra), language });
  const el = document.createElement(PANEL);
  el.route = { prefix: "/car_cost_pilot", path: route };
  el.panel = { config: { version: VERSION } };
  el.hass = r.hass;
  document.body.appendChild(el);
  await ruhe(10);
  return { ...r, el };
}

/** Sprache wechseln, wie Home Assistant es tut: neues hass-Objekt. */
const stelle = (el, hass, language) => {
  el.hass = { ...hass, language };
};

/** Sichtbare Textstücke und Beschriftungen, auch in verschachtelten Shadow-DOMs. */
function stuecke(el) {
  const alle = [];
  for (const e of [el, ...alleElemente(el)]) {
    if (e.localName === "style") continue;
    for (const k of [...e.childNodes, ...(e.shadowRoot?.childNodes ?? [])]) if (k.nodeType === 3) alle.push(k.textContent);
    for (const a of ["aria-label", "title", "placeholder"]) if (e.getAttribute(a)) alle.push(e.getAttribute(a));
  }
  return alle.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** Erfundene Werte der Antworten, die zufällig wie ein Oberflächentext lauten. */
const daten = () => new Set(JSON.stringify([AUSWAHL, EINTRAG, posten(1), tankung(1)]).match(/[^"[\]{}:,]+/g));

/** Texte, die unverändert aus der englischen oder deutschen Tabelle stammen. */
function fremd(el) {
  const werte = daten();
  // Schmale Tabellen setzen „/Monat“ als eigenes Textstück ab; es stammt aus der Einheit der gewählten Sprache.
  for (const v of [...Object.values(en), ...Object.values(de)]) if (typeof v === "string" && v.includes("/")) werte.add(v.split("/")[1]);
  const fest = new Set([...Object.values(en), ...Object.values(de)].filter((v) => v.length >= 4 && !werte.has(v)));
  return [...new Set(stuecke(el).filter((s) => fest.has(s)))];
}

const navigation = (el) => suche(el, "nav a").map((a) => a.textContent.replace(/\s+/g, " ").trim()).join("|");
const mikro = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};

const ANSICHTEN = [
  "/fahrzeuge", "/fahrzeuge/f1", "/vergleich", "/checkheft/f1", "/tanken", "/tankungen", "/kosten", "/offen",
  ...["fahrzeuge", "kategorien", "sorten", "regeln", "tags", "papierkorb", "darstellung", "berechtigungen", "daten", "ueber", "protokoll"].map(
    (b) => `/verwaltung/${b}`,
  ),
];

describe("AP11 P9 Sprachen im Panel", () => {
  beforeEach(vorbereiten);
  afterEach(() => {
    vi.restoreAllMocks();
    document.querySelectorAll("iframe").forEach((r) => r.remove());
    aufraeumen();
  });

  it.each(["zz", "zz-YY"])("test_p9_%s erscheint im Panel und in jeder Ansicht", async (language) => {
    const probleme = [];
    for (const route of ANSICHTEN) {
      const { el } = await oeffne(language, { route });
      const titel = ["ansicht_fahrzeuge", "ansicht_kosten", "ansicht_verwaltung"].filter((k) => !navigation(el).includes(`zz ${en[k]}`));
      if (titel.length) probleme.push(`${route}: Navigation ${titel.join()}`);
      // Mehr als die Navigation: die Ansicht selbst zeigt Texte der Testsprache.
      const zz = stuecke(el).filter((s) => s.startsWith("zz ")).length;
      if (zz <= suche(el, "nav a").length) probleme.push(`${route}: keine Texte der Ansicht`);
      if (text(el).includes(`zz ${en.fehler_intern}`)) probleme.push(`${route}: Fehleranzeige`);
      if (fremd(el).length) probleme.push(`${route}: ${fremd(el).join(" / ")}`);
      aufraeumen();
    }
    expect(probleme).toEqual([]);
  }, 30000);

  it("test_p9_Sprache ohne Datei zeigt Englisch ohne Fehler", async () => {
    const meldungen = vi.spyOn(console, "error");
    const { el } = await oeffne("fr");
    expect(navigation(el)).toContain(en.ansicht_fahrzeuge);
    expect(navigation(el)).not.toContain(de.ansicht_fahrzeuge);
    expect(suche(el, "[role=alert]")).toEqual([]);
    expect(meldungen).not.toHaveBeenCalled();
  });

  it("test_p9_de, de-AT und en-GB erscheinen ohne Nachladen", async () => {
    const { el, hass } = await oeffne("zz");
    for (const [language, tabelle] of [["de", de], ["en-GB", en], ["de-AT", de]]) {
      stelle(el, hass, language);
      await mikro();
      expect(navigation(el), language).toContain(tabelle.ansicht_fahrzeuge);
      expect(navigation(el), language).not.toContain("zz ");
    }
  });

  it.each([
    ["yy", "zz"],
    ["xx", "de"],
  ])("test_p9_Wechsel während des Ladens: die späte Antwort für %s überschreibt %s nicht", async (langsam, neu) => {
    let oeffneTor;
    tore[langsam] = new Promise((fertig) => {
      oeffneTor = fertig;
    });
    const { el, hass } = await oeffne("de");
    stelle(el, hass, langsam);
    await ruhe(6);
    // Bis zur Antwort Englisch.
    expect(navigation(el)).toContain(en.ansicht_fahrzeuge);
    expect(navigation(el)).not.toContain(`${langsam} `);
    stelle(el, hass, neu);
    await ruhe(10);
    const soll = neu === "de" ? de.ansicht_fahrzeuge : `zz ${en.ansicht_fahrzeuge}`;
    expect(navigation(el)).toContain(soll);
    oeffneTor();
    await ruhe(20);
    expect(navigation(el)).toContain(soll);
    expect(text(el)).not.toContain(`${langsam} `);
  });

  it.each([
    ["rechte", "/fahrzeuge", "nicht_bereit"],
    ["kostenposten", "/kosten", "sicherung_laeuft"],
  ])("test_p9_Fehlertext von %s in der gewählten Sprache", async (befehl, route, code) => {
    const { el } = await oeffne("zz", { route, extra: { [befehl]: () => wirfFehler(code) } });
    expect(text(el)).toContain(`zz ${en[`fehler_${code}`]}`);
    expect(text(el)).not.toContain(de[`fehler_${code}`]);
  });

  it.each([2, 3])("test_B_a_Kostenliste auf Englisch: %s line items, klein geschrieben", async (anzahl) => {
    const positionen = Array.from({ length: anzahl }, (_, i) => ({ bezeichnung: `Teil ${i + 1}`, betrag_cent: 100 }));
    const { el } = await oeffne("en", { route: "/kosten", extra: { kostenposten: { eintraege: [posten(1, { positionen })] } } });
    expect(text(el)).toContain(`${anzahl} line items`);
  });

  it.each([
    ["en", /\b1 line item\b/],
    ["de", /\b1 Position\b/],
  ])("test_B_a_Kostenliste_%s: eine einzelne Position steht in der Einzahl", async (language, einzahl) => {
    const positionen = [{ bezeichnung: "Teil 1", betrag_cent: 100 }];
    const { el } = await oeffne(language, { route: "/kosten", extra: { kostenposten: { eintraege: [posten(1, { positionen })] } } });
    expect(text(el)).toMatch(einzahl);
  });

  it.each([
    ["en", "Years at a glance", "Year"],
    ["de", de.jahre_titel, "Jahr"],
  ])("test_B_b_%s: erster Spaltenkopf der Jahresübersicht ist groß geschrieben", async (language, titel, kopf) => {
    const { el } = await oeffne(language, { route: "/fahrzeuge/f1" });
    const [bereich] = suche(el, `[role=region][aria-label="${titel}"]`);
    expect(bereich).toBeDefined();
    expect(bereich.querySelector("thead th").textContent.trim()).toBe(kopf);
  });

  it.each(["berechnet_aus_gesamt", "berechnet_aus_je", "hinweis_menge"])(
    "test_B_c_%s nennt auf Englisch wie das Feld „Quantity“ die quantity, nicht amount",
    (schluessel) => {
      expect(en[schluessel]).toMatch(/\bquantity\b/i);
      expect(en[schluessel]).not.toMatch(/\bamount\b/i);
    },
  );

  it("test_p9_Druckansicht des Checkhefts in der gewählten Sprache", async () => {
    const fenster = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow").get;
    vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function () {
      const w = fenster.call(this);
      if (w) Object.assign(w, { print: () => {}, focus: () => {} });
      return w;
    });
    const { el } = await oeffne("zz", { route: "/checkheft/f1" });
    suche(el, "button").find((b) => b.textContent.trim() === `zz ${en.checkheft_drucken}`).click();
    await ruhe(8);
    const dokument = document.querySelector("iframe").contentDocument;
    expect(dokument.documentElement.lang).toBe("zz");
    expect(dokument.title).toContain(`zz ${en.checkheft} Testwagen 1`);
    const koepfe = [...dokument.body.querySelectorAll("th, h1, h2")].map((z) => z.textContent.trim()).filter(Boolean);
    expect(koepfe.length).toBeGreaterThan(2);
    expect(koepfe.filter((z) => !z.startsWith("zz "))).toEqual([]);
  });
});
