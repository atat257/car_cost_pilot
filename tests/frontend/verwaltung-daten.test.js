// Einstellungen, Bereich „Export und Import“. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RECHTE, aufraeumen, aufrufeVon, aufschiebbar, ruhe, suche, text, wirfFehler, wirfOhneCode } from "./hilfen.js";
import { knopf } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";

let downloads;
beforeEach(() => {
  vorbereiten();
  downloads = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
    downloads.push(this.getAttribute("href"));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  aufraeumen();
});

const ok = (koerper) => ({ ok: true, status: 200, json: async () => koerper });
const zahlen = (neu = 0, unveraendert = 0, konflikt = 0, fehler = 0) => ({ neu, unveraendert, konflikt, fehler });
const bericht = (extra = {}) => ({
  import_id: "imp-1",
  pruefbericht: {
    gueltig: true,
    synthetisch: false,
    tabellen: { fahrzeug: zahlen(1), besitz: zahlen(1), tankung: zahlen(1200, 3), kostenposten: zahlen(82) },
    meldungen: [],
    ...extra,
  },
});
const ungueltig = (meldungen) => bericht({ gueltig: false, tabellen: { tankung: zahlen(5, 0, 1, 1) }, meldungen });

async function oeffnen({ rechte = RECHTE.admin, antworten = {}, holen, language = "de" } = {}) {
  const fetchWithAuth = vi.fn(holen ?? (async () => ok(bericht())));
  const r = await rahmen({
    route: adr("verwaltung/daten"),
    rechte,
    antworten: { einstellungen: { papierkorb_tage: 30, protokoll_monate: 24, sync: {} }, ...antworten },
    hass: { fetchWithAuth, language },
  });
  return { ...r, fetchWithAuth };
}

const dateifeld = (el) => suche(el, "input[type=file]")[0];
const datei = (groesse) => {
  const d = new File(['{"erfunden": true}'], "erfunden.json", { type: "application/json" });
  if (groesse !== undefined) Object.defineProperty(d, "size", { value: groesse });
  return d;
};
async function waehle(el, ...dateien) {
  const feld = dateifeld(el);
  Object.defineProperty(feld, "files", { configurable: true, value: dateien });
  feld.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await ruhe(8);
}
const knopfMit = (el, muster) => suche(el, "button").find((b) => muster.test(b.textContent.replace(/\s+/g, " ").trim()));
const einspielKnopf = (el) => knopfMit(el, /neue Einträge einspielen$/);
const zeile = (el, name) =>
  suche(el, "tr")
    .map((tr) => [...tr.cells].map((z) => z.textContent.trim()))
    .find((z) => z[0] === name);
const meldungen = (el) => suche(el, '[role="alert"], [role="status"]').map((e) => e.textContent.trim()).filter(Boolean);

describe("Bereich Export und Import", () => {
  it("test_p9_steht nach „Berechtigungen“ und vor „Über“, die übrige Reihenfolge bleibt", async () => {
    const { el } = await oeffnen();
    const namen = ["Kategorien", "Kraftstoffsorten", "Regeln", "Tags", "Papierkorb", "Darstellung", "Berechtigungen", "Export und Import", "Über", "Protokoll"];
    const gefunden = suche(el, "a, button")
      .map((e) => e.textContent.replace(/\s+/g, " ").trim())
      .filter((t) => namen.includes(t));
    expect([...new Set(gefunden)]).toEqual(namen);
  });

  it.each(["erfassen", "finanz", "beides"])("test_p9_ohne Verwalten (%s) gibt es den Bereich nicht", async (profil) => {
    const { el, aufrufe, fetchWithAuth } = await oeffnen({ rechte: RECHTE[profil] });
    expect(text(el)).not.toContain("Export und Import");
    expect(knopf(el, "Export herunterladen")).toBeFalsy();
    expect(dateifeld(el)).toBeUndefined();
    expect(aufrufeVon(aufrufe, "export_vorbereiten")).toHaveLength(0);
    expect(fetchWithAuth).not.toHaveBeenCalled();
  });

  it("test_p9_Download über die Adresse des Servers, mit Hinweisen zum Inhalt", async () => {
    const { el, aufrufe } = await oeffnen({
      rechte: RECHTE.verwalten,
      antworten: { export_vorbereiten: { url: "/api/car_cost_pilot/export?sig=erfunden", gueltig_bis: "2026-12-30T12:00:00Z" } },
    });
    for (const teil of ["Papierkorb und Protokoll", "nicht verschlüsselt"]) expect(text(el)).toContain(teil);
    expect(downloads).toEqual([]);
    knopf(el, "Export herunterladen").click();
    await ruhe(6);
    expect(aufrufeVon(aufrufe, "export_vorbereiten")).toHaveLength(1);
    expect(downloads).toEqual(["/api/car_cost_pilot/export?sig=erfunden"]);
  });

  it.each([
    ["Sicherung läuft", wirfFehler("sicherung_laeuft", "x")],
    ["Verbindung weg", wirfOhneCode()],
  ])("test_p9_Fehler beim Export (%s) wird gemeldet, danach wieder bedienbar", async (_, antwort) => {
    const { el } = await oeffnen({ antworten: { export_vorbereiten: antwort } });
    knopf(el, "Export herunterladen").click();
    await ruhe(6);
    expect(downloads).toEqual([]);
    expect(meldungen(el).join(" ")).not.toBe("");
    expect(knopf(el, "Export herunterladen").disabled).toBe(false);
  });
});

const glatt = (s) => s.replace(/\s+/g, " ").trim();
const punkte = (el) => suche(el, "li").map((li) => glatt(li.textContent));
async function aufklappen(el) {
  for (const d of suche(el, "details")) d.open = true;
  for (const b of suche(el, 'button[aria-expanded="false"]').filter((b) => !b.closest("nav"))) b.click();
  await ruhe(4);
}
async function geprueft(antwort, optionen = {}) {
  const r = await oeffnen({ holen: async () => ok(antwort), ...optionen });
  await waehle(r.el, datei());
  return r;
}

describe("Import: erkannte Einträge, Abweichungen und Hinweise", () => {
  const erkannt = () =>
    bericht({
      tabellen: { tankung: { ...zahlen(3), erkannt: 2 } },
      erkannte: [{ tabelle: "tankung", zeile: 5 }, { tabelle: "tankung", zeile: 9 }],
      hinweise: [
        { tabelle: "tankung", zeile: 12, grund: "freitext" },
        { tabelle: "tankung", zeile: 13, grund: "gleicher_stand" },
      ],
    });
  const abweichung = (abweichungen) =>
    ungueltig([{ grund: "aehnlich", tabelle: "tankung", zeile: 4, id: "t1", datum: "2026-05-03", km: 45210, abweichungen }]);

  it("test_p3_Spalte „Erkannt“, Satz und Liste mit Tabelle und Zeile", async () => {
    const { el } = await geprueft(erkannt());
    const kopf = suche(el, "th").map((t) => glatt(t.textContent));
    expect(kopf).toContain("Erkannt");
    expect(zeile(el, "Tankung")[kopf.indexOf("Erkannt") - kopf.indexOf("Neu") + 1]).toBe("2");
    expect(glatt(text(el))).toContain("2 Einträge sind schon erfasst und werden nicht noch einmal angelegt");
    await aufklappen(el);
    for (const z of [5, 9]) expect(punkte(el).some((t) => new RegExp(`Tankung.*\\b${z}\\b`).test(t)), `Zeile ${z}`).toBe(true);
  });

  it("test_p3_Hinweise unten: je Grund ein eigener Text in beiden Sprachen", async () => {
    const texte = {};
    for (const language of ["de", "en"]) {
      const { el } = await geprueft(erkannt(), { language });
      await aufklappen(el);
      texte[language] = [12, 13].map((z) => punkte(el).find((t) => new RegExp(`\\b${z}\\b`).test(t)));
      for (const t of texte[language]) {
        expect(t, language).toBeTruthy();
        expect(t).not.toMatch(/undefined|freitext|gleicher_stand|\{|\}/);
      }
      expect(texte[language][0].replace(/12/, "")).not.toBe(texte[language][1].replace(/13/, ""));
      aufraeumen();
    }
    expect(texte.en[0]).not.toBe(texte.de[0]);
  });

  it("test_p3_ohne erkannte Einträge kein Satz", async () => {
    const { el } = await geprueft(bericht({ erkannte: [], hinweise: [] }));
    expect(text(el)).not.toContain("schon erfasst");
  });

  it("test_p3_Konflikt nennt Eintrag, Feld und beide Werte", async () => {
    const { el } = await geprueft(abweichung([{ feld: "menge_ml", vorhanden: 41200, datei: 42100 }]));
    const t = glatt(text(el));
    expect(t).toContain("Tankung vom 03.05.2026, 45.210 km: Liter vorhanden 41,20, Datei 42,10");
    expect(t).toContain("Der Import wurde abgelehnt. Bitte die Abweichungen klären.");
    expect(einspielKnopf(el)).toBeFalsy();
  });

  it("test_p3_Datum, Zahl und Text je Feld in der Schreibweise der Sprache", async () => {
    const { el } = await geprueft(
      abweichung([
        { feld: "leistung_von", vorhanden: "2026-01-01", datei: "2026-02-01" },
        { feld: "soc_vor", vorhanden: 55, datei: 60 },
        { feld: "waehrung", vorhanden: "EUR", datei: "CHF" },
      ]),
    );
    const t = glatt(text(el));
    expect(t).toContain("vorhanden 01.01.2026, Datei 01.02.2026");
    expect(t).toContain("vorhanden 55, Datei 60");
    expect(t).toContain("vorhanden EUR, Datei CHF");
  });

  it("test_p3_jedes verglichene Feld hat einen Namen, Ja/Nein steht nicht als 1/0", async () => {
    const felder = {
      voll: [1, 0],
      soc_vor: [55, 60],
      soc_nach: [80, 90],
      waehrung: ["EUR", "CHF"],
      land: ["DE", "CH"],
      unterart: ["haftpflicht", "vollkasko"],
      leistung_von: ["2026-01-01", "2026-02-01"],
      leistung_bis: ["2026-03-01", "2026-04-01"],
    };
    const roh = [];
    for (const language of ["de", "en"]) {
      for (const [feld, [vorhanden, inDatei]] of Object.entries(felder)) {
        const { el } = await geprueft(abweichung([{ feld, vorhanden, datei: inDatei }]), { language });
        const t = glatt(text(el));
        if (new RegExp(`(^|[^\\p{L}])${feld} (vorhanden|existing|present|stored)`, "u").test(t)) roh.push(`${language}:${feld}`);
        if (feld === "voll" && /\b1, \w+ 0\b/.test(t)) roh.push(`${language}:voll=1/0`);
        aufraeumen();
      }
    }
    expect(roh).toEqual([]);
  });

  // Die eine Zeile der Konfliktliste, erkennbar am Kilometerstand.
  async function konfliktzeile(tabelle, feld, vorhanden, inDatei, language) {
    const { el } = await geprueft(
      ungueltig([{ grund: "aehnlich", tabelle, zeile: 4, id: "x1", datum: "2026-05-03", km: 45210, abweichungen: [{ feld, vorhanden, datei: inDatei }] }]),
      { language },
    );
    const eintrag = punkte(el).find((t) => /45\D?210 km/.test(t)) ?? "";
    aufraeumen();
    return eintrag;
  }

  it("test_p3_zusammengesetzte Werte sind im Konflikt lesbar", async () => {
    const felder = [
      ["kostenposten", "positionen", [{ bezeichnung: "Öl", betrag_cent: 10000 }, { bezeichnung: "Filter", betrag_cent: 15000 }], [{ bezeichnung: "Öl", betrag_cent: 20000 }, { bezeichnung: "Filter", betrag_cent: 5000 }], ["100,00", "150,00", "200,00", "50,00"]],
      ["regel", "betraege", [{ ab: "2026-01-01", betrag_cent: 50000 }], [{ ab: "2026-01-01", betrag_cent: 65000 }], ["500,00", "650,00"]],
      ["fahrzeug", "pflichtfelder", { wartung: ["km"] }, { wartung: ["km", "durchgefuehrt_von"] }, []],
      ["fahrzeug", "quelle_kraftstoff", { typ: "manuell" }, { typ: "integration", domain: "beispiel_tank", fahrzeug_id: "v1" }, []],
      ["fahrzeug", "quelle_strom", { typ: "manuell" }, { typ: "integration", domain: "beispiel_lader", fahrzeug_id: "v2" }, []],
    ];
    const maengel = [];
    for (const language of ["de", "en"]) {
      for (const [tabelle, feld, vorhanden, inDatei, betraege] of felder) {
        const t = await konfliktzeile(tabelle, feld, vorhanden, inDatei, language);
        const fehlt = language === "de" ? betraege.filter((b) => !t.includes(b)) : [];
        const roh = t.match(/\[object Object\]|[{}[\]"]|betrag_cent|durchgefuehrt_von|fahrzeug_id|\bmanuell\b|undefined|\bnull\b|NaN/);
        // Beide Seiten müssen sich lesbar unterscheiden.
        const seiten = t.match(/(?:vorhanden|existing|present|stored|current)[:]? (.*), (?:Datei|file|in file)[:]? (.*)$/i);
        const gleich = seiten ? seiten[1] === seiten[2] : false;
        if (!t || roh || fehlt.length || gleich) maengel.push(`${language}:${feld}: ${t}`);
      }
    }
    expect(maengel).toEqual([]);
  });

  it("test_p3_Codewerte stehen im Konflikt als Beschriftung", async () => {
    const felder = [
      ["besitz", "art", "leasing_miete", "dienstwagen"],
      ["besitz", "bezugsweg", "haendlerkauf", "privatkauf"],
      ["besitz", "finanzierung", "netto", "gehaltsumwandlung"],
      ["fahrzeug", "antrieb", "verbrenner", "elektro"],
      ["fahrzeug", "kraftstoffart", "benzin", "diesel"],
      ["restwert", "quelle_art", "schaetzung", "haendlerangebot"],
      ["ladung", "ladeart", "ac", "dc"],
      ["kostenposten", "kategorie", "behoerde", "einnahme_energie"],
      ["kostenposten", "kategorie", "leasing_miete", "pflege"],
      ["kostenposten", "kategorie", "versicherung", "wartung"],
      ["kostenposten", "kategorie", "sonstiges", "dienstwagen"],
      ["kostenposten", "kategorie", "einnahme", "behoerde"],
    ];
    const maengel = [];
    for (const language of ["de", "en"]) {
      for (const [tabelle, feld, vorhanden, inDatei] of felder) {
        const t = await konfliktzeile(tabelle, feld, vorhanden, inDatei, language);
        const roh = [vorhanden, inDatei].filter((code) => new RegExp(`(^|[^\\p{L}_])${code}($|[^\\p{L}_])`, "u").test(t));
        if (!t || roh.length || /undefined|\bnull\b|\{|\}/.test(t)) maengel.push(`${language}:${feld}: ${t}`);
      }
    }
    expect(maengel).toEqual([]);
  });

  it("test_p3_Art eines Bordcomputerwerts: Beschriftung statt Code, nicht „Besitzart“", async () => {
    const falsch = [];
    // „Ablesung“ ist im Deutschen die Beschriftung, im Englischen bleibt es der Code.
    for (const [language, roh] of [["de", /eco_coach|ablesung(?![\p{L}])/u], ["en", /eco_coach|ablesung/i]]) {
      const t = await konfliktzeile("bordcomputer", "art", "ablesung", "eco_coach", language);
      expect(t).not.toBe("");
      if (/Besitzart|Ownership/i.test(t) || roh.test(t) || /Eco_coach/.test(t)) falsch.push(`${language}: ${t}`);
    }
    expect(falsch).toEqual([]);
  });

  it("test_p3_unbekannte Werte aus der Datei stehen im Konflikt, wie sie sind", async () => {
    const code = await konfliktzeile("besitz", "bezugsweg", "haendlerkauf", "tauschboerse", "de");
    expect(code).toMatch(/tauschboerse/i);
    const felder = await konfliktzeile("fahrzeug", "pflichtfelder", { wartung: [] }, { zubehoer: ["sonderfeld"] }, "de");
    expect(felder).toContain("zubehoer: sonderfeld");
    expect(felder).toContain("–");
    for (const t of [code, felder]) expect(t).not.toMatch(/undefined|\bnull\b|NaN|\[object/);
  });

  it("test_p3_Konflikt ohne Datum und Kilometerstand nennt keine", async () => {
    const { el } = await geprueft(
      ungueltig([{ grund: "aehnlich", tabelle: "fahrzeug", zeile: 2, id: "f1", datum: null, km: null, abweichungen: [{ feld: "betrag_cent", vorhanden: 100, datei: 200 }] }]),
    );
    const eintrag = punkte(el).concat(suche(el, "p").map((p) => glatt(p.textContent))).find((t) => t.includes("Betrag vorhanden 1,00, Datei 2,00"));
    expect(eintrag).toMatch(/^Fahrzeug: Betrag/);
    expect(eintrag).not.toMatch(/ vom | km|null|undefined|NaN/);
  });

  it("test_p3_ein erkannter Eintrag steht in der Einzahl", async () => {
    const { el } = await geprueft(bericht({ tabellen: { tankung: { ...zahlen(3), erkannt: 1 } }, erkannte: [{ tabelle: "tankung", zeile: 5 }], hinweise: [] }));
    expect(glatt(text(el))).toContain("1 Eintrag ist schon erfasst und wird nicht noch einmal angelegt");
    expect(text(el)).not.toMatch(/1 Einträge/);
  });

  it("test_p3_ein Wert fehlt auf einer Seite", async () => {
    const { el } = await geprueft(abweichung([{ feld: "betrag_cent", vorhanden: null, datei: 6900 }]));
    expect(text(el)).toContain("69,00");
    expect(text(el)).not.toMatch(/undefined|null|NaN/);
  });
});

describe("Import: Zielfahrzeug", () => {
  const MOEGLICH = [{ id: "f1", name: "Testwagen 1" }];
  const ziel = (extra = {}) => ({ id: "q1", name: "Musterkombi", ziel: "neu", ziel_name: "", grund: "", moeglich: MOEGLICH, fest: false, ...extra });
  const mit = (extra, import_id = "imp-1") => ({ ...bericht({ fahrzeuge: [ziel(extra)] }), import_id });
  const wahl = (el) => suche(el, "select").filter((s) => [...s.options].some((o) => glatt(o.textContent) === "Neu anlegen"));

  it("test_p4_Abschnitt über der Tabelle: neues Fahrzeug mit Auswahlliste", async () => {
    const { el } = await geprueft(mit());
    const t = glatt(text(el));
    expect(t).toContain("Zielfahrzeug");
    expect(t).toContain("Musterkombi → wird neu angelegt");
    expect(t.indexOf("Zielfahrzeug")).toBeLessThan(t.indexOf("Vorhanden"));
    expect([...wahl(el)[0].options].map((o) => glatt(o.textContent))).toEqual(["Neu anlegen", "Testwagen 1"]);
  });

  it("test_p4_erkanntes Fahrzeug mit Merkmal; fest ohne Auswahlliste", async () => {
    const { el } = await geprueft(mit({ ziel: "f9", ziel_name: "Kombi", grund: "kennzeichen", fest: true }));
    expect(glatt(text(el))).toMatch(/Musterkombi → vorhandenes Fahrzeug [‚'„"]Kombi['‘’“"] \(am Kennzeichen erkannt\)/);
    expect(wahl(el)).toHaveLength(0);
  });

  it("test_p4_ohne Ziel steht die Aufforderung", async () => {
    const { el } = await geprueft(mit({ ziel: "" }));
    expect(text(el)).toContain("Bitte das Zielfahrzeug wählen");
  });

  it("test_p4_Ziel ohne Grund: keine leere Klammer", async () => {
    const { el } = await geprueft(mit({ ziel: "f1", ziel_name: "Testwagen 1", grund: "" }));
    const t = glatt(text(el));
    expect(t).toMatch(/vorhandenes Fahrzeug ‚Testwagen 1‘/);
    expect(t).not.toMatch(/‘ \(|undefined/);
  });

  it.each([
    ["abgelaufen", wirfFehler("ungueltige_daten", "Servertext"), /noch einmal wählen/],
    ["Verbindungsabbruch", wirfOhneCode(), /Verbindung/],
  ])("test_p4_Auswahl scheitert (%s): Meldung, der alte Prüfbericht wird nicht eingespielt", async (_, antwort, satz) => {
    const { el, aufrufe } = await geprueft(mit(), { antworten: { import_ziele: antwort } });
    const s = wahl(el)[0];
    s.value = [...s.options].find((o) => glatt(o.textContent) === "Testwagen 1").value;
    s.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await ruhe(8);
    expect(meldungen(el).join(" ")).toMatch(satz);
    expect(text(el)).not.toContain("Servertext");
    expect(einspielKnopf(el)).toBeFalsy();
    expect(aufrufeVon(aufrufe, "import_ausfuehren")).toHaveLength(0);
  });

  it("test_p4_Rückfrage geschlossen: nichts wird eingespielt, sie lässt sich wieder öffnen", async () => {
    const { el, aufrufe } = await geprueft(mit());
    einspielKnopf(el).click();
    await ruhe(4);
    suche(el, "ccp-dialog")[0].dispatchEvent(new CustomEvent("ccp-schliessen", { bubbles: true, composed: true }));
    await ruhe(4);
    expect(knopf(el, "Ja, einspielen")).toBeFalsy();
    expect(aufrufeVon(aufrufe, "import_ausfuehren")).toHaveLength(0);
    einspielKnopf(el).click();
    await ruhe(4);
    expect(knopf(el, "Ja, einspielen")).toBeTruthy();
  });

  it("test_p4_ohne „fahrzeuge“ im Bericht kein Abschnitt", async () => {
    const { el } = await geprueft(bericht());
    expect(text(el)).not.toContain("Zielfahrzeug");
  });

  it("test_p4_Auswahl prüft neu, sperrt das Einspielen; Rückfrage nennt das Ziel", async () => {
    const offen = aufschiebbar();
    const { el, aufrufe } = await geprueft(mit(), {
      antworten: { import_ziele: () => offen.versprechen, import_ausfuehren: { tankung: zahlen(1) } },
    });
    const s = wahl(el)[0];
    s.value = [...s.options].find((o) => glatt(o.textContent) === "Testwagen 1").value;
    s.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await ruhe(4);
    expect(aufrufeVon(aufrufe, "import_ziele")).toMatchObject([{ import_id: "imp-1", ziele: { q1: "f1" } }]);
    expect(einspielKnopf(el).disabled).toBe(true);
    offen.aufloesen(mit({ ziel: "f1", ziel_name: "Testwagen 1", grund: "auswahl" }, "imp-2"));
    await ruhe(8);
    expect(einspielKnopf(el).disabled).toBe(false);
    einspielKnopf(el).click();
    await ruhe(4);
    expect(glatt(suche(el, "ccp-dialog").map((d) => text(d)).join(" "))).toContain("Testwagen 1");
    knopf(el, "Ja, einspielen").click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "import_ausfuehren").map((a) => a.import_id)).toEqual(["imp-2"]);
  });

  it("test_p4_englisch ohne deutsche Texte", async () => {
    const { el } = await geprueft(mit(), { language: "en" });
    expect(text(el)).toContain("Musterkombi");
    expect(text(el)).not.toMatch(/Zielfahrzeug|wird neu angelegt|Neu anlegen/);
  });
});

describe("Export einzelner Fahrzeuge", () => {
  const wagen = (nr, ende) => ({
    id: `f${nr}`,
    name: `Testwagen ${nr}`,
    antrieb: "verbrenner",
    kraftstoffart: "benzin",
    besitz: { art: "kauf", beginn: "2024-01-01", ende: ende ?? null },
    aktiv: !ende,
  });
  async function export_(language) {
    const r = await rahmen({
      route: adr("verwaltung/daten"),
      rechte: RECHTE.admin,
      fahrzeuge: [wagen(1, "2025-01-01"), wagen(2)],
      antworten: { einstellungen: { papierkorb_tage: 30, protokoll_monate: 24, sync: {} }, export_vorbereiten: { url: "/api/car_cost_pilot/export?sig=erfunden" } },
      hass: { fetchWithAuth: vi.fn(), language: language ?? "de" },
    });
    return r;
  }
  const kaesten = (el) => suche(el, "input[type=checkbox]").filter((c) => /Testwagen/.test(c.labels?.[0]?.textContent ?? ""));

  it("test_p12_Vorgabe „Alle“: ohne Schlüssel „fahrzeuge“", async () => {
    const { el, aufrufe } = await export_();
    expect(text(el)).toContain("Daten exportieren");
    expect(knopf(el, "Alle").getAttribute("aria-pressed")).toBe("true");
    expect(kaesten(el)).toHaveLength(0);
    knopf(el, "Export herunterladen").click();
    await ruhe(6);
    expect(aufrufeVon(aufrufe, "export_vorbereiten")).toHaveLength(1);
    expect(aufrufeVon(aufrufe, "export_vorbereiten")[0]).not.toHaveProperty("fahrzeuge");
  });

  it("test_p12_einzelne Fahrzeuge: inaktive am Ende, ohne Häkchen gesperrt, anderer Kartentext", async () => {
    const { el, aufrufe } = await export_();
    const vorher = text(el);
    knopf(el, "Einzelne Fahrzeuge").click();
    await ruhe(4);
    const namen = kaesten(el).map((c) => glatt(c.labels[0].textContent));
    expect(namen[0]).toContain("Testwagen 2");
    expect(namen[1]).toMatch(/Testwagen 1.*inaktiv/);
    expect(knopf(el, "Export herunterladen").disabled).toBe(true);
    expect(text(el)).not.toBe(vorher);
    expect(text(el)).toMatch(/Staffel/);
    kaesten(el)[1].click();
    await ruhe(4);
    knopf(el, "Export herunterladen").click();
    await ruhe(6);
    expect(aufrufeVon(aufrufe, "export_vorbereiten").map((a) => a.fahrzeuge)).toEqual([["f1"]]);
  });

  it("test_p12_einzelne Fahrzeuge: bei gleichem Zustand nach Namen geordnet", async () => {
    const { el } = await oeffnen({ antworten: { fahrzeuge: { eintraege: [wagen(1, "2025-01-01"), wagen(3), wagen(2)] } } });
    knopf(el, "Einzelne Fahrzeuge").click();
    await ruhe(6);
    const namen = kaesten(el).map((c) => glatt(c.labels[0].textContent).match(/Testwagen \d/)[0]);
    expect(namen).toEqual(["Testwagen 2", "Testwagen 3", "Testwagen 1"]);
  });

  it("test_p12_Häkchen entfernt sperrt wieder; zurück auf „Alle“ ohne Schlüssel „fahrzeuge“", async () => {
    const { el, aufrufe } = await export_();
    knopf(el, "Einzelne Fahrzeuge").click();
    await ruhe(4);
    kaesten(el)[0].click();
    await ruhe(4);
    expect(knopf(el, "Export herunterladen").disabled).toBe(false);
    kaesten(el)[0].click();
    await ruhe(4);
    expect(knopf(el, "Export herunterladen").disabled).toBe(true);
    knopf(el, "Alle").click();
    await ruhe(4);
    expect(kaesten(el)).toHaveLength(0);
    knopf(el, "Export herunterladen").click();
    await ruhe(6);
    expect(aufrufeVon(aufrufe, "export_vorbereiten")).toHaveLength(1);
    expect(aufrufeVon(aufrufe, "export_vorbereiten")[0]).not.toHaveProperty("fahrzeuge");
  });

  it("test_p12_Fahrzeugliste nicht ladbar: Meldung in der Karte Export, nichts wird exportiert", async () => {
    let gestoert = false;
    const { el, aufrufe } = await oeffnen({
      antworten: { fahrzeuge: (a) => (gestoert ? wirfOhneCode()(a) : { eintraege: [wagen(1)] }) },
    });
    gestoert = true;
    knopf(el, "Einzelne Fahrzeuge").click();
    await ruhe(6);
    expect(meldungen(el).join(" ")).toMatch(/Verbindung/);
    const t = text(el);
    expect(t.indexOf("Verbindung")).toBeLessThan(t.indexOf("Daten importieren"));
    expect(kaesten(el)).toHaveLength(0);
    expect(knopf(el, "Export herunterladen").disabled).toBe(true);
    expect(aufrufeVon(aufrufe, "export_vorbereiten")).toHaveLength(0);
  });
});

describe("Import", () => {
  it("test_p10_zu große Datei wird ohne Hochladen gemeldet, genau 20 MB werden geprüft", async () => {
    const { el, fetchWithAuth } = await oeffnen();
    await waehle(el, datei(20 * 1024 * 1024 + 1));
    expect(fetchWithAuth).not.toHaveBeenCalled();
    expect(text(el)).toContain("20 MB");
    await waehle(el, datei(20 * 1024 * 1024));
    expect(fetchWithAuth).toHaveBeenCalledTimes(1);
  });

  it("test_p10_während der Prüfung steht „Datei wird geprüft …“, die Datei geht als Anfragekörper hoch", async () => {
    const offen = aufschiebbar();
    const { el, fetchWithAuth } = await oeffnen({ holen: () => offen.versprechen });
    const d = datei();
    await waehle(el, d);
    expect(text(el)).toContain("Datei wird geprüft …");
    const [adresse, anfrage] = fetchWithAuth.mock.calls[0];
    expect(adresse).toContain("/api/car_cost_pilot/");
    expect(anfrage.method).toBe("POST");
    expect(anfrage.body).toBe(d);
    offen.aufloesen(ok(bericht()));
    await ruhe(8);
    expect(text(el)).not.toContain("Datei wird geprüft");
  });

  it("test_p10_nicht lesbare Datei", async () => {
    const holen = async () => ({ ok: false, status: 400, json: async () => ({ code: "ungueltige_daten", message: "Servertext" }) });
    const { el } = await oeffnen({ holen });
    await waehle(el, datei());
    expect(text(el)).toContain("nicht lesbar");
    expect(einspielKnopf(el)).toBeFalsy();
  });

  it("test_p10_gültige Datei: Ergebnis, Zahlen je Tabelle und Schaltfläche mit der Gesamtzahl", async () => {
    const { el } = await oeffnen({ holen: async () => ok(bericht({ synthetisch: true })) });
    await waehle(el, datei());
    expect(text(el)).toContain("Die Datei kann eingespielt werden.");
    expect(text(el)).toContain("Demodaten");
    for (const kopf of ["Neu", "Vorhanden", "Konflikt", "Fehler"]) expect(text(el)).toContain(kopf);
    expect(zeile(el, "Tankung").slice(1)).toEqual(["1.200", "3", "–", "–"]);
    expect(zeile(el, "Fahrzeug").slice(1)).toEqual(["1", "–", "–", "–"]);
    expect(zeile(el, "Ladung")).toBeUndefined();
    expect(einspielKnopf(el).textContent.trim()).toBe("1.284 neue Einträge einspielen");
  });

  it.each([
    ["nichts Neues", bericht({ tabellen: { tankung: zahlen(0, 12) } }), "schon vorhanden"],
    ["Konflikt", ungueltig([{ grund: "konflikt", tabelle: "tankung", zeile: 17, text: "x" }]), "Es wurde nichts geändert"],
  ])("test_p10_%s: kein Einspielen", async (_, antwort, satz) => {
    const { el } = await oeffnen({ holen: async () => ok(antwort) });
    await waehle(el, datei());
    expect(text(el)).toContain(satz);
    expect(zeile(el, "Tankung")).toBeTruthy();
    expect(einspielKnopf(el)).toBeFalsy();
  });

  it("test_p10_jeder Grund hat in jeder Sprache einen eigenen Text mit Tabelle und Zeile", async () => {
    const GRUENDE = ["format", "version", "schema", "aufbau", "zu_viele", "zeile", "spalte", "wert", "konflikt"];
    const liste = GRUENDE.map((grund, i) => ({ grund, tabelle: "tankung", zeile: i + 2, spalte: "betrag_cent", text: "SERVERTEXT" }));
    const texte = {};
    for (const language of ["de", "en"]) {
      const { el } = await oeffnen({ language, holen: async () => ok(ungueltig(liste)) });
      await waehle(el, datei());
      texte[language] = suche(el, "li")
        .map((li) => li.textContent.replace(/\s+/g, " ").trim())
        .filter((t) => /(Zeile|row|line) \d+/i.test(t));
      aufraeumen();
    }
    for (const liste2 of Object.values(texte)) {
      expect(liste2).toHaveLength(GRUENDE.length);
      expect(new Set(liste2.map((t) => t.replace(/^.*?: /, ""))).size).toBe(GRUENDE.length);
      for (const t of liste2) expect(t).not.toMatch(/undefined|daten\.|grund|SERVERTEXT|\{|\}/);
    }
    expect(texte.de).toContain("Tankung, Zeile 10: Der Eintrag ist mit anderen Werten oder im Papierkorb vorhanden.");
    expect(texte.de).toContain("Tankung, Zeile 9: Eine Angabe ist ungültig: betrag_cent.");
    for (let i = 0; i < GRUENDE.length; i += 1) expect(texte.en[i]).not.toBe(texte.de[i]);
  });

  it("test_p10_Gründe ohne Zeile nennen keine", async () => {
    const { el } = await oeffnen({ holen: async () => ok(bericht({ gueltig: false, tabellen: {}, meldungen: [{ grund: "schema", text: "x" }] })) });
    await waehle(el, datei());
    expect(text(el)).toContain("aktualisieren");
    expect(text(el)).not.toMatch(/Zeile|undefined/);
  });

  it.each([[99, false], [100, true]])("test_p10_bei %i Gründen: Hinweis auf weitere = %s", async (anzahl, hinweis) => {
    const liste = Array.from({ length: anzahl }, () => ({ grund: "zeile", tabelle: "tankung", zeile: 7, text: "x" }));
    const { el } = await oeffnen({ holen: async () => ok(ungueltig(liste)) });
    await waehle(el, datei());
    expect(/höchstens 100/i.test(text(el))).toBe(hinweis);
  });

  it("test_p10_Rückfrage abbrechen, dann bestätigen; Zahl der Einträge und neue Abfrage der offenen Posten", async () => {
    const { el, aufrufe } = await oeffnen({
      antworten: { import_ausfuehren: { fahrzeug: zahlen(1), besitz: zahlen(1), tankung: zahlen(1200, 3), kostenposten: zahlen(82) } },
    });
    await waehle(el, datei());
    einspielKnopf(el).click();
    await ruhe(4);
    expect(aufrufeVon(aufrufe, "import_ausfuehren")).toHaveLength(0);
    knopf(el, "Abbrechen").click();
    await ruhe(4);
    expect(aufrufeVon(aufrufe, "import_ausfuehren")).toHaveLength(0);
    einspielKnopf(el).click();
    await ruhe(4);
    const vorher = aufrufe.length;
    knopf(el, "Ja, einspielen").click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "import_ausfuehren").map((a) => a.import_id)).toEqual(["imp-1"]);
    expect(text(el)).toContain("1.284 Einträge eingespielt.");
    expect(text(el)).not.toContain("kann eingespielt werden");
    expect(zeile(el, "Tankung")).toBeUndefined();
    expect(einspielKnopf(el)).toBeFalsy();
    expect(aufrufe.slice(vorher).filter((a) => !a.type.endsWith("/import_ausfuehren")).length).toBeGreaterThan(0);
  });

  it.each([
    ["abgelaufen", wirfFehler("ungueltige_daten", "Servertext"), /noch einmal wählen/],
    ["Verbindungsabbruch", wirfOhneCode(), /Verbindung/],
  ])("test_p10_Einspielen: %s", async (_, antwort, satz) => {
    const { el } = await oeffnen({ antworten: { import_ausfuehren: antwort } });
    await waehle(el, datei());
    einspielKnopf(el).click();
    await ruhe(4);
    knopf(el, "Ja, einspielen").click();
    await ruhe(8);
    expect(text(el)).toMatch(satz);
    expect(text(el)).not.toContain("eingespielt.");
    expect(knopfMit(el, /^Datei wählen$/).disabled).toBe(false);
  });

  it.each([
    ["Verbindungsabbruch", async () => Promise.reject(new TypeError("Netz weg"))],
    ["Fehlerantwort ohne JSON", async () => ({ ok: false, status: 502, json: async () => JSON.parse("<html>") })],
  ])("test_p10_Prüfen: %s", async (_, holen) => {
    const { el } = await oeffnen({ holen });
    await waehle(el, datei());
    expect(meldungen(el).join(" ")).toMatch(/Verbindung/);
    expect(text(el)).not.toMatch(/undefined|JSON|SyntaxError|wird geprüft/);
    expect(knopfMit(el, /^Datei wählen$/).disabled).toBe(false);
  });

  it("test_p10_„Datei wählen“ öffnet die Dateiauswahl für .json", async () => {
    const { el } = await oeffnen();
    const geoeffnet = [];
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function () {
      geoeffnet.push(this);
    });
    knopfMit(el, /^Datei wählen$/).click();
    expect(geoeffnet).toEqual([dateifeld(el)]);
    expect(dateifeld(el).accept).toContain(".json");
  });

  it("test_p10_dieselbe Datei lässt sich zweimal wählen; Abbrechen der Auswahl ändert nichts", async () => {
    const { el, fetchWithAuth } = await oeffnen();
    const d = datei();
    await waehle(el, d);
    expect(dateifeld(el).value).toBe("");
    await waehle(el, d);
    expect(fetchWithAuth).toHaveBeenCalledTimes(2);
    const vorher = text(el);
    await waehle(el);
    expect(fetchWithAuth).toHaveBeenCalledTimes(2);
    expect(text(el)).toBe(vorher);
  });
});

describe("Abgelehnte Datei: fehlendes Fahrzeug", () => {
  it.each(["de", "en"])("test_p5_fahrzeug_fehlt erscheint als Text (%s)", async (sprache) => {
    const { el } = await geprueft(ungueltig([{ grund: "fahrzeug_fehlt", tabelle: "tankung", zeile: 4 }]), { language: sprache });
    await aufklappen(el);
    const inhalt = glatt(text(el));
    expect(inhalt).not.toContain("fahrzeug_fehlt");
    expect(inhalt).not.toContain("undefined");
    expect(inhalt).toContain(
      sprache === "de" ? "Das Fahrzeug zu diesem Eintrag fehlt in der Datei." : "The vehicle for this entry is missing",
    );
  });
});
