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
