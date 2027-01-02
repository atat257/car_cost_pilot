// AP7b Teil D2 und D4: Detailansicht und Aktueller Wert (Pflichtprüfung 12 und 10). Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RECHTE, aufraeumen, aufschiebbar, aufrufeVon, alleElemente, ruhe, setzeRoute, suche, text, wirfFehler } from "./hilfen.js";
import { AUSWAHL, feld, knopf, schalter, setze, umschalten } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";
import { kostenAntwort, posten } from "./hilfen-kosten.js";
import { texte } from "../../custom_components/car_cost_pilot/frontend/texte.js";
import { excelTexte } from "../../custom_components/car_cost_pilot/frontend/bausteine/excel.js";
import SCHLUESSEL from "../excel_schluessel.json";
import {
  ELEKTRISCH,
  HYBRID,
  antwortenDetail,
  benziner,
  detail,
  elektroKennzahlen,
  hybridKennzahlen,
  ohneZusatz,
  jahreswerte,
  kennzahlen,
  ohneKosten,
  restwert,
  tabellenDialoge,
  tankungMit,
  tankungenAntwort,
  verlaufspunkte,
} from "./hilfen-fahrzeuge.js";

beforeEach(() => vorbereiten());
afterEach(() => {
  vi.useRealTimers();
  aufraeumen();
});

const SCHAD = "<img src=x onerror=window.__ausgefuehrt=1>";
const ueberschriften = ["Kostenverteilung", "Kosten je Kilometer", "Kosten je Kalenderjahr", "Aktueller Wert"];
const bilder = (el) => suche(el, "svg");
const kopfLinks = (el) => suche(el, "button").map((b) => b.textContent.trim());

describe("Kopf und Navigation", () => {
  it("zeigt Zurück und den Namen; Zurück führt zur Übersicht", async () => {
    const { el } = await detail();
    expect(text(el)).toContain("Testwagen 1");
    const zurueck = suche(el, "[aria-label='Zurück'], a[title='Zurück'], button[title='Zurück']")[0];
    expect(zurueck).toBeTruthy();
  });

  it("eine unbekannte ID zeigt „Nicht gefunden“ mit Link zur Übersicht", async () => {
    const { el } = await rahmen({ route: adr("fahrzeuge/gibtsnicht"), antworten: antwortenDetail() });
    expect(text(el)).toContain("Nicht gefunden");
    expect(suche(el, "a").some((a) => a.getAttribute("href") === adr("fahrzeuge"))).toBe(true);
  });

  // AP7c C1: die Links wechseln in die Listen und stehen bei schmal unter dem Namen.
  it.each([false, true])("„Kosten“ und „Tankungen“ stehen als Schaltflächen im Kopf (AB-44, schmal=%s)", async (narrow) => {
    const { el } = await detail({ rechte: RECHTE.beides, narrow });
    expect(kopfLinks(el)).toContain("Kosten");
    expect(kopfLinks(el)).toContain("Energie");
  });

  it("ohne das Recht Erfassen gibt es keine Erfassungs-Schaltfläche", async () => {
    const { el } = await detail({ rechte: RECHTE.finanz });
    const namen = suche(el, "button").map((b) => b.textContent.trim());
    expect(namen).not.toContain("Tankung");
  });

  it("später Wechsel des Fahrzeugs verwirft die Antwort des alten", async () => {
    const spaet = aufschiebbar();
    const f1 = kennzahlen("f1", { km: { ...kennzahlen().km, km_aktuell: 11111 } });
    const f2 = kennzahlen("f2", { km: { ...kennzahlen().km, km_aktuell: 22222 } });
    const { el } = await rahmen({
      route: adr("fahrzeuge/f1"),
      fahrzeuge: [benziner(1), benziner(2)],
      antworten: antwortenDetail({
        extra: { kennzahlen: (n) => (n.fahrzeug_id === "f1" ? spaet.versprechen : f2) },
      }),
    });
    setzeRoute(el, "/fahrzeuge/f2");
    await ruhe(8);
    spaet.aufloesen(f1);
    await ruhe(8);
    expect(text(el)).toContain("22.222");
    expect(text(el)).not.toContain("11.111");
  });
});

describe("Kennzahlen", () => {
  it("zeigt die Kennzahlen mit Beschriftung", async () => {
    const { el } = await detail();
    const t = text(el);
    for (const teil of ["In Besitz", "2 Jahre, 2 Tage", "Kilometerstand", "62.000", "km seit Übernahme", "20.000", "Fahrleistung", "9.900", "Verbrauch", "6,60", "Kosten"]) {
      expect(t).toContain(teil);
    }
    expect(t).not.toMatch(/\bnull\b|undefined|NaN/);
  });

  it("test_p11_Kosten pro Monat ohne Wert steht als Strich ohne Einheit", async () => {
    const k = kennzahlen("f1");
    k.kosten = { ...k.kosten, je_monat: { ...k.kosten.je_monat, gesamt: null } };
    const { el } = await detail({ k });
    const begriff = suche(el, "dt").find((e) => e.textContent.trim() === "Kosten");
    expect(begriff?.nextElementSibling.textContent.trim()).toBe("–");
  });

  it("ohne Finanzdetails entfallen die Kosten und alle Kostenbereiche, Verbrauch bleibt", async () => {
    const { el, aufrufe } = await detail({ rechte: RECHTE.erfassen, k: ohneKosten("f1") });
    const t = text(el);
    for (const u of ueberschriften) expect(t).not.toContain(u);
    expect(t).toContain("6,60");
    expect(t).toContain("Kraftstoffpreis");
    for (const name of ["verlauf", "restwerte"]) expect(aufrufeVon(aufrufe, name)).toEqual([]);
    expect(aufrufeVon(aufrufe, "kalenderjahre")).toHaveLength(1);
  });

  it("bei Leasing steht die Prognose bei Rückgabe neben der vereinbarten Laufleistung", async () => {
    const k = kennzahlen("f1", { km: { ...kennzahlen().km, prognose_ende: 48500 } });
    const { el } = await detail({
      fahrzeuge: [benziner(1, {}, { art: "leasing_miete", rate_cent: 29900, kaufpreis_cent: null, vereinbarte_laufleistung_km: 45000, laufleistung_bezug: "laufzeit" })],
      k,
    });
    expect(text(el)).toContain("48.500");
    expect(text(el)).toContain("45.000");
  });

  it.each([
    ["laufzeit", "45.000 km für die Laufzeit"],
    ["jahr", "45.000 km je Jahr"],
    [null, "45.000 km"],
  ])("die vereinbarte Laufleistung nennt den Bezug %s", async (bezug, soll) => {
    const { el } = await detail({
      fahrzeuge: [benziner(1, {}, { art: "leasing_miete", rate_cent: 29900, kaufpreis_cent: null, vereinbarte_laufleistung_km: 45000, laufleistung_bezug: bezug })],
    });
    const t = text(el).replace(/\s+/g, " ");
    expect(t).toContain(soll);
    if (!bezug) expect(t).not.toMatch(/45\.000 km (für die Laufzeit|je Jahr)/);
  });

  it("ohne Leasing steht keine Prognose da", async () => {
    const { el } = await detail();
    expect(text(el)).not.toMatch(/Prognose/);
  });
});

describe("Bereiche je Antrieb", () => {
  it("Verbrenner: Verbrauch und Kraftstoffpreis, Schaltfläche Tankungen", async () => {
    const { el } = await detail({ rechte: RECHTE.beides });
    const t = text(el);
    expect(t).toContain("Kraftstoffpreis");
    expect(t).toContain("Verbrauch");
    expect(t).not.toContain("Kraftstoffverbrauch");
    expect(kopfLinks(el)).toContain("Energie");
  });

  it("Plug-in-Hybrid: „Kraftstoffverbrauch“ statt „Verbrauch“", async () => {
    const { el } = await detail({ fahrzeuge: [benziner(1, HYBRID)] });
    expect(text(el)).toContain("Kraftstoffverbrauch");
    expect(text(el)).toContain("Kraftstoffpreis");
  });

  it("Elektro: weder Verbrauch noch Kraftstoffpreis noch Schaltfläche Tankungen", async () => {
    const { el, aufrufe } = await detail({ rechte: RECHTE.beides, fahrzeuge: [benziner(1, ELEKTRISCH)] });
    const t = text(el);
    expect(t).not.toContain("Kraftstoffpreis");
    expect(t).not.toContain("Kraftstoffverbrauch");
    expect(kopfLinks(el)).toContain("Energie");
    expect(t).toContain("Kostenverteilung");
    expect(aufrufeVon(aufrufe, "kennzahlen").length).toBeGreaterThan(0);
  });
});

describe("Bereiche je Besitzart", () => {
  it("Kauf: Aktueller Wert, Umschalter mit und ohne Wertverlust", async () => {
    const { el } = await detail();
    expect(text(el)).toContain("Aktueller Wert");
    expect(knopf(el, "Mit Wertverlust")).toBeTruthy();
    expect(knopf(el, "Ohne Wertverlust")).toBeTruthy();
  });

  it.each([
    ["Leasing", { art: "leasing_miete", rate_cent: 29900, kaufpreis_cent: null }],
    ["Dienstwagen", { art: "dienstwagen", kaufpreis_cent: null }],
  ])("%s: kein Bereich Aktueller Wert, kein Umschalter, kein Restwert-Aufruf", async (_n, b) => {
    const { el, aufrufe } = await detail({ fahrzeuge: [benziner(1, {}, b)] });
    expect(text(el)).not.toContain("Aktueller Wert");
    expect(knopf(el, "Details")).toBeUndefined();
    expect(knopf(el, "Mit Wertverlust")).toBeUndefined();
    expect(aufrufeVon(aufrufe, "restwerte")).toEqual([]);
  });

  it("Leasing: die Kosten je Kilometer haben nur eine Linie im Verlauf", async () => {
    const { el } = await detail({ fahrzeuge: [benziner(1, {}, { art: "leasing_miete", rate_cent: 29900, kaufpreis_cent: null })] });
    expect(text(el)).not.toContain("Mit Wertverlust");
  });
});

describe("Kostenverteilung", () => {
  it("die große Zahl kommt aus je_km und nicht aus der Summe der Anteile", async () => {
    const { el } = await detail();
    // Summe der Anteile: 840000 Cent / 20000 km = 42,0; je_km.gesamt ist 43,26.
    expect(text(el)).toMatch(/43,3/);
  });

  it("ohne Kosten je Kilometer steht „Noch keine Kosten je Kilometer“ statt einer Zahl", async () => {
    const basis = kennzahlen();
    const k = kennzahlen("f1", { kosten: { ...basis.kosten, je_km: { gesamt: null, gesamt_ohne_wertverlust: null } } });
    const { el } = await detail({ k });
    expect(text(el)).toContain("Noch keine Kosten je Kilometer");
    expect(text(el)).not.toContain("Cent je Kilometer");
  });

  it("der Umschalter wechselt auf die Zahl ohne Wertverlust", async () => {
    const { el } = await detail();
    knopf(el, "Ohne Wertverlust").click();
    await ruhe(4);
    expect(text(el)).toMatch(/13,3/);
  });

  it("listet alle Anteile mit Summe und Cent je km; Einnahmen als eigene Zeile", async () => {
    const { el } = await detail();
    const t = text(el);
    for (const teil of ["Kraftstoff", "Versicherung", "Wartung", "Einnahme", "Wertverlust"]) expect(t).toContain(teil);
    expect(t).toMatch(/7,5/); // Kraftstoff 150000 Cent / 20000 km
    expect(t).toMatch(/-?0,5|−0,5/); // Einnahme -10000 Cent / 20000 km
  });

  it("die Einnahmen haben keinen Balken", async () => {
    const { el } = await detail();
    await ruhe(8);
    const zeile = suche(el, "li").find((li) => li.textContent.includes("Einnahme"));
    expect(zeile).toBeTruthy();
    expect(alleElemente(zeile).find((e) => e.style?.width)).toBeUndefined();
  });

  it.each([
    ["ladungen_fehlen", "Noch keine Ladevorgänge erfasst, Stromkosten fehlen"],
    ["restwert_fehlt", "Ohne Wertverlust, aktueller Wert fehlt"],
    ["ladung_km_ungueltig", "Sein Teilstück zählt nicht im Verbrauch"],
  ])("Hinweis %s zeigt „%s“ und fehlt sonst", async (code, satz) => {
    const mit = await detail({ k: kennzahlen("f1", { hinweise: [{ code, bezug_id: null }] }) });
    expect(text(mit.el)).toContain(satz);
    aufraeumen();
    const ohne = await detail();
    expect(text(ohne.el)).not.toContain(satz);
  });
});

describe("Diagramme", () => {
  it("zeigt je Bereich ein Diagramm mit role=img und Zusammenfassung", async () => {
    const { el } = await detail({ antworten: { tankungen: tankungenAntwort([tankungMit(1, 1), tankungMit(2, 20), tankungMit(3, 40)]) } });
    const bildchen = suche(el, '[role="img"]');
    expect(bildchen.length).toBeGreaterThanOrEqual(3);
    for (const b of bildchen) expect((b.getAttribute("aria-label") ?? b.querySelector("title")?.textContent ?? "").length).toBeGreaterThan(3);
  });

  it("zu jedem Diagramm gibt es „Als Tabelle“", async () => {
    const { el } = await detail();
    const tabellen = suche(el, "summary, button").filter((b) => b.textContent.includes("Als Tabelle"));
    expect(tabellen.length).toBeGreaterThanOrEqual(2);
  });

  it("der Verbrauch kommt aus verbrauch.segmente (berechnet und Bordcomputer), das Datum aus ende_id (D2)", async () => {
    const tankungen = [tankungMit(1, 1), tankungMit(2, 20), tankungMit(3, 40)];
    const segment = (start, ende, l, anzeige) => ({
      start_id: start,
      ende_id: ende,
      km: 700,
      menge_ml: 40000,
      betrag_cent: 6900,
      l_100km: l,
      anzeige,
      gemerkt: false,
    });
    const k = kennzahlen("f1", {
      verbrauch: {
        ...kennzahlen().verbrauch,
        segmente: [segment("t1", "t2", 8.88, 8.1), segment("t2", "t3", 9.99, 9.2)],
      },
    });
    const { el } = await detail({ k, antworten: { tankungen: tankungenAntwort(tankungen) } });
    const t = (await tabellenDialoge(el)).map((d) => d.inhalt).join(" ");
    for (const w of ["8,88", "8,10", "9,99", "9,20"]) expect(t, w).toContain(w);
    expect(t).not.toContain("5,71");
    expect(text(el)).not.toContain("5,71");
  });

  describe("Verbrauch: Bordcomputer-Linie nur, wenn jedes Segment einen Anzeigewert hat", () => {
    const segment = (start, ende, l, anzeige) => ({ start_id: start, ende_id: ende, km: 700, menge_ml: 40000, betrag_cent: 6900, l_100km: l, anzeige, gemerkt: false });
    const mit = (segmente) => ({
      k: kennzahlen("f1", { verbrauch: { ...kennzahlen().verbrauch, segmente } }),
      antworten: { tankungen: tankungenAntwort([tankungMit(1, 1), tankungMit(2, 20), tankungMit(3, 40)]) },
    });

    it("ohne Anzeigewerte zeigt das Diagramm nur die berechneten Werte", async () => {
      const { el } = await detail(mit([segment("t1", "t2", 8.88, null), segment("t2", "t3", 9.99, null)]));
      const t = (await tabellenDialoge(el)).map((d) => d.inhalt).join(" ");
      expect(t).toContain("8,88");
      expect(t).toContain("9,99");
      expect(t).not.toMatch(/NaN|undefined|\bnull\b/);
    });

    it("fehlt der Anzeigewert nur bei einem Segment, bleibt der Bordcomputer ganz weg", async () => {
      const { el } = await detail(mit([segment("t1", "t2", 8.88, 8.1), segment("t2", "t3", 9.99, null)]));
      const t = (await tabellenDialoge(el)).map((d) => d.inhalt).join(" ");
      expect(t).toContain("8,88");
      expect(t).toContain("9,99");
      expect(t).not.toContain("8,10");
    });
  });

  it("eine Kategorie, die in einem Jahr fehlt, zählt dort als null und das Diagramm bleibt vollständig", async () => {
    const jahre = jahreswerte(2);
    const ohneVersicherung = { ...jahre[1], kategorien: { tanken: jahre[1].kategorien.tanken } };
    const { el } = await detail({ antworten: { kalenderjahre: { eintraege: [jahre[0], ohneVersicherung] } } });
    const t = text(el);
    expect(t).toContain(String(jahre[0].jahr));
    expect(t).toContain(String(jahre[1].jahr));
    expect(t).toContain("Versicherung");
    expect(t).not.toMatch(/NaN|undefined|\bnull\b/);
  });

  it("die späte Antwort eines Bereichs des alten Fahrzeugs wird nach dem Wechsel verworfen", async () => {
    const spaet = aufschiebbar();
    const alt = jahreswerte(1, { jahr: 1999, von: "1999-01-01", bis: "1999-12-31" });
    const { el } = await rahmen({
      route: adr("fahrzeuge/f1"),
      fahrzeuge: [benziner(1), benziner(2)],
      antworten: antwortenDetail({
        extra: { kalenderjahre: (n) => (n.fahrzeug_id === "f1" ? spaet.versprechen : { eintraege: jahreswerte(2) }) },
      }),
    });
    setzeRoute(el, "/fahrzeuge/f2");
    await ruhe(8);
    spaet.aufloesen({ eintraege: alt });
    await ruhe(8);
    expect(text(el)).toContain("Testwagen 2");
    expect(text(el)).not.toContain("1999");
  });

  it("test_p9_die Tabelle der Kalenderjahre nennt alle Jahre seit der Übernahme", async () => {
    const { el } = await detail({ antworten: { kalenderjahre: { eintraege: jahreswerte(7) } } });
    const t = text(el);
    for (const j of [2020, 2021, 2022, 2023, 2024, 2025, 2026]) expect(t).toContain(String(j));
  });

  it("unter zwei Punkten steht „Ab 2.000 km“ statt des Diagramms", async () => {
    const { el } = await detail({ antworten: { verlauf: verlaufspunkte(1) } });
    expect(text(el)).toContain("Ab 2.000 km");
  });

  it("mindest_km_verlauf des Fahrzeugs bestimmt den Wert im Satz", async () => {
    const { el } = await detail({ fahrzeuge: [benziner(1, { mindest_km_verlauf: 3000 })], antworten: { verlauf: verlaufspunkte(1) } });
    expect(text(el)).toContain("Ab 3.000 km");
  });

  it("ohne Tankungen steht ein kurzer Satz statt eines leeren Kraftstoffpreis-Diagramms", async () => {
    const { el } = await detail();
    expect(text(el)).toContain("Kraftstoffpreis");
    expect(text(el)).toContain("Für dieses Fahrzeug wurden noch keine Daten erfasst");
  });

  it("FIX-009: der Kraftstoffpreis steht in Euro je Liter in der Tabelle", async () => {
    // 40 L für 64,00 € sind 1,600 €/L, 40 L für 70,00 € sind 1,750 €/L.
    const tankungen = [tankungMit(1, 1, { betrag_cent: 6400 }), tankungMit(2, 20, { betrag_cent: 7000 })];
    const { el } = await detail({ antworten: { tankungen: tankungenAntwort(tankungen) } });
    const tabellen = (await tabellenDialoge(el)).map((d) => d.tabellen).join(" ");
    expect(tabellen).toContain("1,600");
    expect(tabellen).toContain("1,750");
    expect(tabellen).not.toContain("0,016");
  });

  it("Pfeiltasten zeigen das Kästchen mit Datum und Werten", async () => {
    const { el } = await detail();
    const d = suche(el, '[role="img"]').find((b) => b.getAttribute("tabindex") === "0") ?? suche(el, '[role="img"]')[0];
    d.focus();
    for (let i = 0; i < 2; i++) d.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }));
    await ruhe(4);
    const kaestchen = suche(el, '[role="tooltip"]');
    expect(kaestchen.length).toBeGreaterThan(0);
    expect(kaestchen[0].textContent).toMatch(/\d{2}\.\d{2}\.\d{4}/);
  });
});

describe("Fehler und Rechte der Bereiche", () => {
  it.each([
    ["verlauf", "Kosten je Kilometer"],
    ["kalenderjahre", "Kosten je Kalenderjahr"],
    ["restwerte", "Aktueller Wert"],
  ])("ein Fehler bei %s betrifft nur den Bereich", async (befehl, bereich) => {
    const { el } = await detail({ antworten: { [befehl]: wirfFehler("nicht_bereit", "Servertext xyz") } });
    const t = text(el);
    expect(t).toContain(bereich);
    expect(t).toContain("Kostenverteilung");
    expect(t).toContain("Kilometerstand");
    expect(suche(el, '[role="alert"], [role="status"]').length).toBeGreaterThan(0);
  });

  it("schlägt kennzahlen fehl, bleiben Kopf und Fahrzeugdaten", async () => {
    const { el } = await detail({ antworten: { kennzahlen: wirfFehler("nicht_bereit", "Servertext xyz") } });
    expect(text(el)).toContain("Testwagen 1");
    expect(text(el)).toContain("Fahrzeugdaten");
  });
});

describe("Fahrzeugdaten", () => {
  it("zeigt alle gelieferten Angaben, die FIN nur hier, leere entfallen", async () => {
    const { el } = await detail({ fahrzeuge: [benziner(1, { fin: "TESTFIN0000000001", baujahr: null, kennzeichen: "" })] });
    const t = text(el);
    expect(t).toContain("Fahrzeugdaten");
    expect(t).toContain("TESTFIN0000000001");
    expect(t).toContain("Beispielwerk");
    expect(t).toContain("Super E10");
    expect(t).toContain("50");
    expect(t).not.toMatch(/\bnull\b|undefined|NaN/);
  });

  it("Tankvolumen nur mit Tank, Akku nur mit Stecker", async () => {
    const e = await detail({ fahrzeuge: [benziner(1, ELEKTRISCH)] });
    expect(text(e.el)).not.toContain("Tankvolumen");
    expect(text(e.el)).toContain("Akku");
    aufraeumen();
    const v = await detail();
    expect(text(v.el)).toContain("Tankvolumen");
    expect(text(v.el)).not.toContain("Akku");
  });

  it("Kauf: Kaufpreis und Aktueller Wert (geschätzt); Leasing: Rate statt Kaufpreis", async () => {
    const kauf = await detail();
    expect(text(kauf.el)).toContain("Kaufpreis");
    expect(text(kauf.el)).toContain("Aktueller Wert (geschätzt)");
    aufraeumen();
    const leasing = await detail({ fahrzeuge: [benziner(1, {}, { art: "leasing_miete", rate_cent: 29900, kaufpreis_cent: null, versicherung_inklusive: 1 })] });
    expect(text(leasing.el)).toContain("Rate");
    expect(text(leasing.el)).not.toContain("Kaufpreis");
    expect(text(leasing.el)).not.toContain("Aktueller Wert (geschätzt)");
  });

  it("nach dem Verkauf stehen Verkaufsdatum und Verkaufspreis", async () => {
    const { el } = await detail({
      fahrzeuge: [benziner(1, {}, { ende: "2026-06-30", verkaufspreis_cent: 1650000 })],
      k: kennzahlen("f1", { beendet: true }),
    });
    expect(text(el)).toContain("Verkaufspreis");
    expect(text(el)).toMatch(/16\.500,00/);
    expect(text(el)).toMatch(/30\.06\.2026/);
  });

  it("ohne Finanzdetails nur gelieferte Felder: kein Kaufpreis", async () => {
    const b = benziner(1);
    delete b.besitz.kaufpreis_cent;
    const { el } = await detail({ rechte: RECHTE.erfassen, fahrzeuge: [b], k: ohneKosten("f1") });
    expect(text(el)).not.toMatch(/Kaufpreis|€/);
  });
});

describe("Formate der Fahrzeugdaten (ersetzen Beträge und Datum aus AP6)", () => {
  const berlin = { config: { time_zone: "America/New_York" } };

  it.each([
    [0, /0,00\s?€/],
    [-12345, /[-−]123,45\s?€/],
    [123456789, /1\.234\.567,89\s?€/],
    [5, /0,05\s?€/],
  ])("Kaufpreis %s Cent", async (cent, muster) => {
    const { el } = await detail({ fahrzeuge: [benziner(1, {}, { kaufpreis_cent: cent })] });
    expect(text(el)).toMatch(muster);
  });

  it("englisch: Zahlen und Währung", async () => {
    const { el } = await detail({ fahrzeuge: [benziner(1, {}, { kaufpreis_cent: 123456789 })], hass: { language: "en", ...berlin } });
    expect(text(el)).toMatch(/€\s?1,234,567\.89/);
  });

  it("ein reines Datum verschiebt sich nicht (Deutsch und Englisch)", async () => {
    const de = await detail({ fahrzeuge: [benziner(1, {}, { beginn: "2026-03-01" })], hass: berlin });
    expect(text(de.el)).toMatch(/\b0?1\.\s?(0?3\.|März)\s?2026/);
    expect(text(de.el)).not.toMatch(/28\.\s?(0?2\.|Februar)/);
    aufraeumen();
    const en = await detail({ fahrzeuge: [benziner(1, {}, { beginn: "2026-03-01" })], hass: { language: "en", ...berlin } });
    expect(text(en.el)).toMatch(/3\/1\/2026|Mar(ch)? 1, 2026/);
    expect(text(en.el)).not.toMatch(/2\/28\/2026|Feb(ruary)? 28/);
  });

  it("ein fehlender Betrag erscheint nicht als Zahl", async () => {
    const { el } = await detail({ fahrzeuge: [benziner(1, {}, { kaufpreis_cent: null })] });
    expect(text(el)).not.toMatch(/\bnull\b|NaN|undefined/);
  });

  it("ein Besitz ohne Beginn stürzt nicht ab und zeigt „Kein Besitz erfasst“ (D1)", async () => {
    const { el } = await detail({ fahrzeuge: [benziner(1, {}, { beginn: null })] });
    expect(text(el)).toContain("Testwagen 1");
    expect(text(el)).toContain("Kein Besitz erfasst");
    expect(text(el)).not.toMatch(/\bnull\b|NaN|undefined/);
  });
});

// ------------------------------------------------------------------ D4 Aktueller Wert
describe("Aktueller Wert", () => {
  const eintraege = (...e) => ({ restwerte: { eintraege: e } });

  async function details(optionen) {
    const r = await detail(optionen);
    knopf(r.el, "Details").click();
    await ruhe(6);
    return r;
  }
  const dialogtext = (el) => text(suche(el, "ccp-dialog")[0]);
  const DREI = () =>
    eintraege(
      restwert(1, "2021-05-01", 2300000),
      restwert(2, "2022-05-01", 2100000, "dat_schwacke"),
      restwert(3, "2026-10-01", 1900000, "haendlerangebot"),
    );

  it("die Standardansicht zeigt Kaufpreis und aktuellen Wert, aber keine Liste", async () => {
    const { el } = await detail({ antworten: DREI() });
    const t = text(el);
    expect(t).toContain("Kaufpreis");
    expect(t).toMatch(/25\.999,00/);
    expect(t).toContain("Aktueller Wert (geschätzt)");
    expect(t).toMatch(/19\.000,00/);
    for (const fehlt of ["Geschätzt aus", "Eigene Schätzung", "DAT oder Schwacke", "Händlerangebot", "01.05.2022", "Noch kein Wert", "älter als zwölf Monate"]) {
      expect(t).not.toContain(fehlt);
    }
    expect(suche(el, "[aria-label='Wert bearbeiten']")).toEqual([]);
    expect(suche(el, "dialog[open]")).toHaveLength(0);
  });

  it.each([
    ["de", "Verkauf"],
    ["en", "Sale"],
  ])("ein Wert aus einem Verkauf nennt seine Quelle (%s)", async (language, quelle) => {
    const { el } = await detail({
      hass: { language, config: { time_zone: "Europe/Berlin" } },
      antworten: eintraege(restwert(1, "2026-10-01", 1900000, "verkauf")),
    });
    knopf(el, "Details").click();
    await ruhe(6);
    const zeile = suche(el, "tr").find((tr) => /19[.,]000[.,]00/.test(tr.textContent));
    expect([...zeile.cells].map((td) => td.textContent.trim())).toContain(quelle);
  });

  it("ohne Eintrag: Hinweis, dass mit dem Kaufpreis gerechnet wird", async () => {
    const { el } = await detail();
    expect(text(el)).toContain("Noch kein Wert eingetragen, gerechnet wird mit dem Kaufpreis");
    expect(text(el)).not.toContain("älter als zwölf Monate");
  });

  it("veralteter Eintrag: Hinweis nur bei restwert_veraltet", async () => {
    const k = kennzahlen("f1", { hinweise: [{ code: "restwert_veraltet", bezug_id: "r1" }] });
    const { el } = await detail({ k, antworten: eintraege(restwert(1, "2025-06-01", 2000000)) });
    expect(text(el)).toContain("Letzter Eintrag ist älter als zwölf Monate");
    expect(text(el)).not.toContain("Noch kein Wert eingetragen");
    aufraeumen();
    const frisch = await detail({ antworten: eintraege(restwert(1, "2026-10-01", 1900000)) });
    expect(text(frisch.el)).not.toContain("älter als zwölf Monate");
    expect(text(frisch.el)).not.toContain("Noch kein Wert eingetragen");
  });

  it("verkauft: Überschrift „Wertverlauf“, Verkaufspreis statt der Schätzung", async () => {
    const { el } = await detail({
      fahrzeuge: [benziner(1, {}, { ende: "2026-06-30", verkaufspreis_cent: 1650000 })],
      k: kennzahlen("f1", { beendet: true }),
      antworten: eintraege(restwert(1, "2025-10-01", 2000000)),
    });
    const t = text(el);
    expect(t).toContain("Wertverlauf");
    expect(t).toContain("Verkaufspreis");
    expect(t).toContain("Verkauft am 30.06.2026");
    expect(t).toMatch(/16\.500,00/);
    expect(t).not.toContain("Aktueller Wert (geschätzt)");
    expect(t).not.toContain("Geschätzt aus");
    expect(knopf(el, "Details")).toBeTruthy();
  });

  it("die Schätzung von heute kommt aus kosten.wertverlust.restwert_cent", async () => {
    const { el } = await detail();
    expect(text(el)).toMatch(/19\.000,00/);
  });

  it("„Details“ öffnet den Dialog „Wertverlauf“ mit Liste, Kaufpreis zuletzt und Unterzeile", async () => {
    const { el } = await details({ antworten: DREI() });
    expect(suche(el, "dialog[open]")).toHaveLength(1);
    const t = dialogtext(el);
    expect(t).toContain("Wertverlauf");
    expect(t).toContain("Geschätzt aus 3 eingetragenen Werten, zuletzt am 01.10.2026");
    for (const s of ["Eigene Schätzung", "DAT oder Schwacke", "Händlerangebot", "01.05.2021", "01.05.2022", "04.05.2020"]) {
      expect(t).toContain(s);
    }
    for (const w of [/23\.000,00/, /21\.000,00/, /19\.000,00/]) expect(t).toMatch(w);
    expect(t.indexOf("25.999,00")).toBeGreaterThan(t.indexOf("23.000,00"));
    expect(t.indexOf("25.999,00")).toBeGreaterThan(t.indexOf("19.000,00"));
  });

  it.each([
    ["einem Eintrag", [restwert(1, "2026-10-01", 1900000)], "Geschätzt aus dem eingetragenen Wert, zuletzt am 01.10.2026"],
    ["keinem Eintrag", [], "Noch kein Wert eingetragen"],
  ])("Unterzeile des Dialogs bei %s", async (_n, liste, satz) => {
    const { el } = await details({ antworten: eintraege(...liste) });
    expect(dialogtext(el)).toContain(satz);
  });

  it("Admins: „Details“ und danach „Wert eintragen“ als Textknöpfe unter dem Text", async () => {
    const { el } = await detail();
    const hinweis = suche(el, "p").find((p) => text(p).includes("Noch kein Wert eingetragen"));
    const links = knopf(el, "Details");
    const rechts = knopf(el, "Wert eintragen");
    const folgt = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(folgt(hinweis, links)).toBe(true);
    expect(folgt(links, rechts)).toBe(true);
    for (const b of [links, rechts]) expect(b.classList.contains("haupt")).toBe(false);
  });

  it("mit Finanzdetails ohne Adminrecht: „Details“, aber weder Eintragen noch Bearbeiten", async () => {
    const { el } = await details({ rechte: RECHTE.finanz, antworten: eintraege(restwert(1, "2026-10-01", 1900000)) });
    expect(dialogtext(el)).toContain("Eigene Schätzung");
    expect(knopf(el, "Wert eintragen")).toBeUndefined();
    expect(suche(el, "[aria-label='Wert bearbeiten']")).toEqual([]);
  });

  it("ohne Finanzdetails gibt es kein „Details“", async () => {
    const b = benziner(1);
    delete b.besitz.kaufpreis_cent;
    const { el } = await detail({ rechte: RECHTE.erfassen, fahrzeuge: [b], k: ohneKosten("f1") });
    expect(knopf(el, "Details")).toBeUndefined();
    expect(knopf(el, "Wert eintragen")).toBeUndefined();
  });

  it.each([
    ["Bearbeiten", (el) => suche(el, "[aria-label='Wert bearbeiten']")[0], /^19\.000,00$/],
    ["Wert eintragen", (el) => suche(suche(el, "ccp-dialog")[0], "button").find((b) => b.textContent.trim() === "Wert eintragen"), /^$/],
  ])("„%s“ im Detaildialog schließt ihn und öffnet nur den Dialog „Wert“", async (_n, finde, wert) => {
    const { el } = await details({ antworten: eintraege(restwert(1, "2026-10-01", 1900000)) });
    finde(el).click();
    await ruhe(6);
    expect(suche(el, "dialog[open]")).toHaveLength(1);
    expect(suche(el, "ccp-dialog")).toHaveLength(1);
    expect(feld(el, "Wert").value).toMatch(wert);
    expect(dialogtext(el)).not.toContain("Geschätzt aus");
  });

  it("englisch: „Details“ und der Dialog sind übersetzt", async () => {
    const { el } = await details({ hass: { language: "en", config: { time_zone: "Europe/Berlin" } }, antworten: DREI() });
    const t = text(el);
    for (const deutsch of ["Aktueller Wert", "Wertverlauf", "Kaufpreis", "Wert eintragen", "Geschätzt aus", "Eigene Schätzung"]) {
      expect(t).not.toContain(deutsch);
    }
    expect(dialogtext(el)).not.toMatch(/undefined|null/);
  });

  it("eine Quelle mit Markup erzeugt kein Element und wird nicht angezeigt", async () => {
    const boese = "<img src=x onerror=alert(1)>";
    const { el } = await details({ antworten: eintraege(restwert(1, "2026-10-01", 1900000, boese)) });
    expect(dialogtext(el)).toMatch(/19\.000,00/);
    expect(dialogtext(el)).not.toContain("onerror");
    expect(suche(el, "img")).toEqual([]);
  });

  async function dialogOeffnen() {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T10:00:00Z"));
    const r = await detail();
    knopf(r.el, "Wert eintragen").click();
    await ruhe(6);
    return r;
  }

  it("der Dialog hat Datum, Wert und Quelle, aber keinen Kilometerstand, ohne die Quelle Verkauf", async () => {
    const { el } = await dialogOeffnen();
    for (const f of ["Datum", "Wert", "Quelle"]) expect(feld(el, f)).toBeTruthy();
    expect(feld(el, "Kilometerstand")).toBeFalsy();
    const quellen = [...feld(el, "Quelle").options].map((o) => o.textContent.trim());
    expect(quellen).toEqual(["DAT oder Schwacke", "Eigene Schätzung", "Händlerangebot"]);
    expect(knopf(el, "Löschen")).toBeUndefined();
  });

  it("speichert mit restwert_speichern und lädt Kennzahlen und Diagramme neu", async () => {
    const { el, aufrufe } = await dialogOeffnen();
    const vorher = aufrufeVon(aufrufe, "kennzahlen").length;
    const listen = aufrufeVon(aufrufe, "restwerte").length;
    setze(el, "Datum", "2026-12-01");
    setze(el, "Wert", "18500,00");
    setze(el, "Quelle", "dat_schwacke");
    await ruhe(3);
    knopf(el, "Speichern").click();
    await ruhe(8);
    const s = aufrufeVon(aufrufe, "restwert_speichern");
    expect(s).toHaveLength(1);
    expect(s[0].werte).toMatchObject({ fahrzeug_id: "f1", datum: "2026-12-01", wert_cent: 1850000, quelle_art: "dat_schwacke" });
    expect(aufrufeVon(aufrufe, "kennzahlen").length).toBeGreaterThan(vorher);
    expect(aufrufeVon(aufrufe, "verlauf").length).toBeGreaterThan(1);
    expect(aufrufeVon(aufrufe, "restwerte").length).toBeGreaterThan(listen);
  });

  it.each([
    ["vor der Übernahme", "2020-05-03", false],
    ["am Tag der Übernahme", "2020-05-04", true],
    ["heute", "2026-12-14", true],
    ["morgen", "2026-12-15", false],
  ])("Datum %s: %s ist erlaubt = %s", async (_n, datum, erlaubt) => {
    const { el, aufrufe } = await dialogOeffnen();
    setze(el, "Datum", datum);
    setze(el, "Wert", "18500,00");
    await ruhe(3);
    knopf(el, "Speichern").click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "restwert_speichern")).toHaveLength(erlaubt ? 1 : 0);
    if (!erlaubt) expect(suche(el, '[aria-invalid="true"]').length).toBeGreaterThan(0);
  });

  it("Bearbeiten zeigt „Löschen“, das mit restwert_loeschen nach Bestätigung löscht", async () => {
    const { el, aufrufe } = await details({ antworten: eintraege(restwert(1, "2026-10-01", 1900000)) });
    suche(el, "[aria-label='Wert bearbeiten']")[0].click();
    await ruhe(6);
    expect(feld(el, "Wert").value).toMatch(/^19\.000,00$/);
    knopf(el, "Löschen").click();
    await ruhe(4);
    expect(aufrufeVon(aufrufe, "restwert_loeschen")).toEqual([]);
    const bestaetigen = suche(el, "button").filter((b) => /^(Löschen|Ja|In den Papierkorb|Bestätigen)$/.test(b.textContent.trim())).pop();
    expect(bestaetigen).toBeDefined();
    bestaetigen.click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "restwert_loeschen")[0]).toMatchObject({ eintrag_id: "r1" });
  });

  async function bearbeiten(eintrag) {
    const r = await details({ antworten: eintraege(eintrag) });
    suche(r.el, "[aria-label='Wert bearbeiten']")[0].click();
    await ruhe(6);
    return r;
  }
  const speichern = async (el) => {
    knopf(el, "Speichern").click();
    await ruhe(8);
  };

  it("ein Eintrag ohne Quelle wird im Dialog als „Eigene Schätzung“ vorbelegt", async () => {
    const { el } = await bearbeiten(restwert(1, "2026-10-01", 1900000, null));
    expect(feld(el, "Quelle").value).toBe("schaetzung");
  });

  it("Bearbeiten sendet die Nummer des Eintrags, ohne Feld Kilometerstand", async () => {
    const { el, aufrufe } = await bearbeiten(restwert(1, "2026-10-01", 1900000, "dat_schwacke", { km: 61000 }));
    expect(feld(el, "Kilometerstand")).toBeFalsy();
    expect(feld(el, "Quelle").value).toBe("dat_schwacke");
    setze(el, "Wert", "18000,00");
    await ruhe(3);
    await speichern(el);
    const s = aufrufeVon(aufrufe, "restwert_speichern");
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ eintrag_id: "r1", werte: { wert_cent: 1800000, quelle_art: "dat_schwacke" } });
    expect(suche(el, "dialog[open]")).toHaveLength(0);
  });

  it.each([["Wert", "abc"]])("ungültiger Wert im Feld %s: Fehler am Feld, nichts gesendet", async (name, eingabe) => {
    const { el, aufrufe } = await bearbeiten(restwert(1, "2026-10-01", 1900000));
    setze(el, name, eingabe);
    await ruhe(3);
    await speichern(el);
    expect(aufrufeVon(aufrufe, "restwert_speichern")).toEqual([]);
    expect(feld(el, name).getAttribute("aria-invalid")).toBe("true");
  });

  it("die Rückfrage zum Löschen lässt sich abbrechen, ohne zu löschen", async () => {
    const { el, aufrufe } = await bearbeiten(restwert(1, "2026-10-01", 1900000));
    knopf(el, "Löschen").click();
    await ruhe(4);
    knopf(el, "Abbrechen").click();
    await ruhe(4);
    expect(knopf(el, "Löschen")).toBeTruthy();
    expect(aufrufeVon(aufrufe, "restwert_loeschen")).toEqual([]);
  });

  it("Abbrechen schließt den Dialog ohne zu senden", async () => {
    const { el, aufrufe } = await bearbeiten(restwert(1, "2026-10-01", 1900000));
    knopf(el, "Abbrechen").click();
    await ruhe(6);
    expect(suche(el, "dialog[open]")).toHaveLength(0);
    expect(aufrufeVon(aufrufe, "restwert_speichern")).toEqual([]);
  });

  it("ein Fehler beim Speichern oder Löschen lässt den Dialog offen und meldet ihn", async () => {
    const { el } = await details({
      antworten: { ...eintraege(restwert(1, "2026-10-01", 1900000)), restwert_speichern: wirfFehler("internal"), restwert_loeschen: wirfFehler("internal") },
    });
    suche(el, "[aria-label='Wert bearbeiten']")[0].click();
    await ruhe(6);
    await speichern(el);
    expect(suche(el, "dialog[open]")).toHaveLength(1);
    knopf(el, "Löschen").click();
    await ruhe(4);
    suche(el, "button").filter((b) => b.textContent.trim() === "Löschen").pop().click();
    await ruhe(8);
    expect(suche(el, "dialog[open]")).toHaveLength(1);
    expect(suche(el, '[role="alert"]').length).toBeGreaterThan(0);
  });

  it("ein Eintrag mit unbekannter Quelle zeigt keinen Quellentext", async () => {
    const { el } = await details({ antworten: eintraege(restwert(1, "2026-10-01", 1900000, "unbekannt")) });
    expect(text(el)).toContain("01.10.2026");
    expect(text(el)).not.toMatch(/undefined|null/);
  });

  it.each([
    ["solange die Werte laden", () => new Promise(() => {}), 0],
    ["wenn die Werte nicht geladen werden konnten", () => Promise.reject({ code: "unknown_error", message: "x" }), 1],
  ])("der Dialog behauptet keinen fehlenden Wert, %s", async (_n, restwerte, meldungen) => {
    const { el } = await details({ antworten: { restwerte } });
    const dialog = suche(el, "ccp-dialog")[0];
    expect(suche(dialog, '[role="alert"]')).toHaveLength(meldungen);
    expect(dialogtext(el)).not.toContain("Noch kein Wert eingetragen");
    expect(dialogtext(el)).not.toContain("Geschätzt aus");
  });

  it("ohne Kaufpreis nennt der Dialog nur die eingetragenen Werte", async () => {
    const fahrzeug = benziner(1);
    fahrzeug.besitz.kaufpreis_cent = null;
    const { el } = await details({ fahrzeuge: [fahrzeug], antworten: eintraege(restwert(1, "2026-10-01", 1900000)) });
    expect(dialogtext(el)).toMatch(/19\.000,00/);
    expect(dialogtext(el)).not.toContain("Kaufpreis");
  });
});

describe("Bereiche und Randfälle der Detailansicht", () => {
  it("eine Antwort ohne Liste lässt den Bereich mit einer Meldung ausfallen", async () => {
    const { el } = await detail({ antworten: { verlauf: {} } });
    expect(suche(el, '[role="alert"]').length).toBeGreaterThan(0);
    expect(text(el)).toContain("Aktueller Wert");
  });

  it("verkauft ohne Verkaufspreis zeigt keinen Betrag, nur das Verkaufsdatum", async () => {
    const { el } = await detail({
      fahrzeuge: [benziner(1, {}, { ende: "2026-06-30" })],
      k: kennzahlen("f1", { beendet: true }),
    });
    expect(text(el)).toContain("Verkauft am 30.06.2026");
    expect(text(el)).not.toMatch(/undefined|null|NaN/);
  });

  it("solange die Restwerte laden, steht ein Wartetext im Bereich", async () => {
    const spaet = aufschiebbar();
    const { el } = await detail({ antworten: { restwerte: () => spaet.versprechen } });
    expect(text(el)).toContain("Lädt");
    spaet.aufloesen({ eintraege: [] });
    await ruhe(6);
  });

  it("Fahrzeugdaten nennen die Rate bei Leasing", async () => {
    const { el } = await detail({ fahrzeuge: [benziner(1, {}, { rate_cent: 29900 })] });
    await ruhe(8);
    expect(text(el)).toMatch(/299,00/);
    expect(text(el)).not.toMatch(/undefined|null|NaN/);
  });

  it("noch ohne gefahrene Kilometer erscheint kein Wert je Kilometer", async () => {
    const k = kennzahlen("f1", { km: { ...kennzahlen().km, gefahren: 0 } });
    const { el } = await detail({ k });
    expect(text(el)).not.toMatch(/Infinity|NaN/);
  });
});

// ------------------------------------------------------------------ Pflichtprüfung 10
describe("Maskierung in der Detailansicht", () => {
  it("Freitext, Stammdaten und Kategoriename erscheinen als Text, auch im Diagramm und im title", async () => {
    const auswahl = { ...AUSWAHL, kategorien: [{ schluessel: "wartung", name: SCHAD, aktiv: true }] };
    const { el } = await detail({
      fahrzeuge: [benziner(1, { name: SCHAD, notiz: SCHAD, fin: SCHAD, kennzeichen: SCHAD })],
      antworten: { auswahllisten: auswahl, kalenderjahre: { eintraege: jahreswerte(5) } },
    });
    expect(text(el)).toContain(SCHAD);
    expect(alleElemente(el).filter((e) => e.localName === "img" || e.localName === "script")).toEqual([]);
    expect(window.__ausgefuehrt).toBeUndefined();
    expect(bilder(el).length).toBeGreaterThan(0);
  });
});

describe("Foto, Verbrauch aus dem Füllstand und Wertverlauf", () => {
  const seite = async (opts) => {
    const r = await detail(opts);
    await ruhe(10);
    return r;
  };
  const grafiken = (el, titel) => suche(el, "svg").filter((s) => (s.getAttribute("aria-label") ?? "").startsWith(`${titel}:`));
  const BILD = "data:image/jpeg;base64,AAAA";
  const verlaufOeffnen = async (el) => {
    suche(el, "button").filter((b) => b.textContent.trim() === "Details").at(-1).click();
    await ruhe(8);
  };

  it("test_p07_foto_wird_nur_geholt_wenn_es_eines_gibt", async () => {
    const mit = await seite({ antworten: { fahrzeugbilder_klein: { bilder: { f1: BILD } }, fahrzeugbild: { gross: BILD } } });
    expect(suche(mit.el, "img").map((i) => [i.getAttribute("alt"), i.getAttribute("src")])).toContainEqual(["Testwagen 1", BILD]);
    aufraeumen();
    const ohne = await seite({ antworten: { fahrzeugbilder_klein: { bilder: {} } } });
    expect(suche(ohne.el, "img")).toHaveLength(0);
    expect(aufrufeVon(ohne.aufrufe, "fahrzeugbild")).toHaveLength(0);
  });

  it("test_p07_fehler_beim_foto_laesst_die_ansicht_vollstaendig", async () => {
    const { el } = await seite({ antworten: { fahrzeugbilder_klein: () => wirfFehler("unknown_error", "x") } });
    expect(suche(el, "img")).toHaveLength(0);
    expect(text(el)).toContain("Aktueller Wert");
  });

  it("test_p07_ein_spaetes_foto_des_vorigen_fahrzeugs_wird_verworfen", async () => {
    const ERSTES = "data:image/jpeg;base64,AAAA";
    const ZWEITES = "data:image/jpeg;base64,BBBB";
    const spaet = aufschiebbar();
    const { el } = await seite({
      fahrzeuge: [benziner(1), benziner(2)],
      antworten: {
        kennzahlen: (n) => kennzahlen(n.fahrzeug_id),
        fahrzeugbilder_klein: { bilder: { f1: ERSTES, f2: ZWEITES } },
        fahrzeugbild: (n) => (n.fahrzeug_id === "f1" ? spaet.versprechen : { gross: ZWEITES }),
      },
    });
    setzeRoute(el, adr("fahrzeuge/f2"));
    await ruhe(12);
    spaet.aufloesen({ gross: ERSTES });
    await ruhe(8);
    expect(suche(el, "img").map((i) => i.getAttribute("src"))).toEqual([ZWEITES]);
  });

  it("test_p04_naeherungswerte_stehen_im_verbrauchsdiagramm", async () => {
    const k = kennzahlen("f1");
    k.verbrauch.zwischenstuecke = [{ ende_id: "t2", l_100km: 7.25, aus_fuellstand: true }];
    const tankungen = { eintraege: [{ id: "t2", zeitpunkt: "2026-03-10T09:00:00+01:00", km: 2000, menge_ml: 40000, betrag_cent: 6000 }] };
    const { el } = await seite({ k, antworten: { tankungen } });
    const [grafik] = grafiken(el, "Verbrauch");
    expect(grafik.getAttribute("aria-label")).toContain("7,25 L/100 km");
    expect(grafik.getAttribute("aria-label")).toContain("aus Füllstand berechnet");
    expect(grafik.getAttribute("aria-label")).not.toContain("≈");
    expect(grafik.getAttribute("aria-label")).toContain("10.03.2026");
  });

  it("test_p10_wertverlauf_eines_verkauften_fahrzeugs_endet_beim_verkauf", async () => {
    const verkauft = benziner(1, {}, { beginn: "2025-01-01", kaufpreis_cent: 2500000, ende: "2026-10-01", verkaufspreis_cent: 1500000 });
    const { el } = await seite({ fahrzeuge: [verkauft] });
    await verlaufOeffnen(el);
    const [grafik] = grafiken(el, "Wertverlauf");
    expect(grafik.getAttribute("aria-label")).toContain("15.000 €");
    expect(grafik.getAttribute("aria-label")).toContain("01.10.2026");
  });

  it("test_p10_ohne_zweiten_wert_kein_wertdiagramm", async () => {
    const k = kennzahlen("f1");
    k.kosten.wertverlust.restwert_cent = null;
    const { el } = await seite({ k, fahrzeuge: [benziner(1, {}, { kaufpreis_cent: 2500000 })] });
    await verlaufOeffnen(el);
    expect(suche(el, "ccp-dialog")).toHaveLength(1);
    expect(grafiken(el, "Wertverlauf")).toHaveLength(0);
  });

  it.each([
    ["mit", RECHTE.admin, true],
    ["ohne", RECHTE.nurErfassen ?? { ...RECHTE.admin, verwalten: false }, false],
  ])("test_p10_wertverlauf_dialog_%s_recht_zum_eintragen", async (_, rechte, vorhanden) => {
    const { el } = await seite({ rechte: { ...rechte, verwalten: vorhanden } });
    await verlaufOeffnen(el);
    const dialoge = suche(el, "ccp-dialog");
    expect(dialoge).toHaveLength(1);
    expect(dialoge[0].titel).toBe("Wertverlauf");
    // Der Titel steht sichtbar nur im Kopf des Dialogs.
    const titel = alleElemente(dialoge[0]).filter(
      (e) => !["title", "desc", "style"].includes(e.localName) &&
        [...e.childNodes].some((k) => k.nodeType === 3 && k.textContent.trim() === "Wertverlauf"),
    );
    expect(titel).toHaveLength(1);
    const knoepfe = suche(el, "button").filter((b) => b.textContent.trim() === "Wert eintragen");
    expect(knoepfe.length).toBe(vorhanden ? 2 : 0);
  });
});

describe("Kostenband: Zeilen außerhalb des Balkens", () => {
  it("test_p10_eine_negative_zeile_hat_keinen_balken_und_keinen_unsinnigen_anteil", async () => {
    const k = kennzahlen("f1");
    k.kosten.kategorien.wartung = { gezahlt_cent: -5000, angerechnet_cent: -5000 };
    const { el } = await detail({ k });
    await ruhe(10);
    const zeile = suche(el, "li").find((li) => li.textContent.includes("Wartung"));
    expect(zeile.textContent).toContain("-0,25");
    expect(zeile.textContent).not.toMatch(/NaN|Infinity/);
    expect(alleElemente(zeile).find((e) => e.style?.width)).toBeUndefined();
  });

  it.each([
    ["mit", true],
    ["ohne", false],
  ])("test_p10_%s_einnahmen_steht_die_ueberschrift_%s", async (_n, mit) => {
    const k = kennzahlen("f1");
    if (!mit) delete k.kosten.kategorien.einnahme;
    const { el } = await detail({ k });
    await ruhe(10);
    expect(text(el).includes("Einnahmen (nicht im Balken)")).toBe(mit);
  });
});

const POSTEN_DETAIL = { id: "p1", fahrzeug_id: "f1", datum: "2026-01-10", kategorie: "versicherung", bezeichnung: "Beitrag Muster", betrag_cent: 12345 };
const kopfKnopf = (el, name) => suche(el, "button").find((x) => !x.closest("nav") && x.textContent.trim() === name);

describe("Popups Kosten und Energie mit den eingebetteten Ansichten", () => {
  const POPUPS = [
    ["kosten", "Kosten", "ccp-kosten", "kostenposten"],
    ["tankungen", "Energie", "ccp-tankungen", "tankungen"],
  ];
  const zwei = () => [benziner(1), benziner(2)];
  const antworten = () => ({
    kostenposten: { eintraege: [POSTEN_DETAIL] },
    tankungen: tankungenAntwort([tankungMit(1, 1000, { zeitpunkt: "2026-01-05T08:00:00+01:00" })]),
  });
  const spalten = (v) => suche(v, "th").map((t) => t.textContent.trim()).filter(Boolean);
  const tasten = (v) =>
    [...new Set(suche(v, "button").map((b) => b.textContent.replace(/\s+/g, " ").trim()))].filter((n) => n && !n.includes("Testwagen")).sort();

  it.each(POPUPS)("test_p9_popup_%s_zeigt_die_ansicht_des_reiters_mit_festem_fahrzeug", async (route, name, tag, befehl) => {
    const reiter = await rahmen({ route: adr(route), fahrzeuge: zwei(), antworten: antwortenDetail({ extra: antworten() }) });
    await ruhe(12);
    const imReiter = suche(reiter.el, tag)[0];
    const soll = { spalten: spalten(imReiter), tasten: tasten(imReiter) };
    expect(soll.spalten.length).toBeGreaterThan(2);
    expect(text(imReiter)).toContain("Testwagen 2");
    aufraeumen();
    const { el, aufrufe } = await detail({ fahrzeuge: zwei(), antworten: antworten() });
    kopfKnopf(el, name).click();
    await ruhe(12);
    const popup = suche(el, "ccp-dialog")[0];
    const ansicht = suche(popup, tag)[0];
    expect(ansicht, "eingebettete Ansicht").toBeTruthy();
    expect(spalten(ansicht)).toEqual(soll.spalten);
    expect(tasten(ansicht)).toEqual(soll.tasten);
    expect(text(ansicht)).not.toContain("Testwagen 2");
    // Abrufe mit Status gehören zum Zähler der offenen Posten über alle Fahrzeuge.
    const geladen = aufrufeVon(aufrufe, befehl).filter((a) => !a.status).map((a) => a.fahrzeug_id);
    expect(geladen).toContain("f1");
    expect(geladen).not.toContain("f2");
  });

  it.each(POPUPS)("test_p9_popup_%s_behaelt_beim_erneuten_einhaengen_die_liste_ohne_zweiten_abruf", async (_route, name, tag, befehl) => {
    const { el, aufrufe } = await detail({ fahrzeuge: zwei(), antworten: antworten() });
    kopfKnopf(el, name).click();
    await ruhe(12);
    const ansicht = suche(suche(el, "ccp-dialog")[0], tag)[0];
    const abrufe = () => aufrufeVon(aufrufe, befehl).filter((a) => !a.status).length;
    const vorher = { abrufe: abrufe(), text: text(ansicht) };
    const nach = ansicht.nextSibling;
    const eltern = ansicht.parentNode;
    ansicht.remove();
    eltern.insertBefore(ansicht, nach);
    await ruhe(12);
    expect(abrufe()).toBe(vorher.abrufe);
    expect(text(ansicht)).toBe(vorher.text);
  });

  it("test_p9_nach_loeschen_im_popup_laedt_die_detailansicht_beim_schliessen_neu", async () => {
    const { el, aufrufe } = await detail({ antworten: antworten(), rechte: RECHTE.admin });
    const schliesse = async () => {
      suche(el, "ccp-dialog")[0].dispatchEvent(new CustomEvent("ccp-schliessen", { bubbles: true, composed: true }));
      await ruhe(12);
    };
    const abrufe = () => aufrufeVon(aufrufe, "kennzahlen").length;
    const anfang = abrufe();
    kopfKnopf(el, "Kosten").click();
    await ruhe(12);
    await schliesse();
    expect(abrufe()).toBe(anfang);
    kopfKnopf(el, "Kosten").click();
    await ruhe(12);
    suche(el, "td").find((z) => z.textContent.includes("Beitrag Muster")).click();
    await ruhe(8);
    knopf(el, "Löschen").click();
    await ruhe(8);
    suche(suche(el, "ccp-dialog").at(-1), "button").find((b) => /löschen/i.test(b.textContent)).click();
    await ruhe(12);
    expect(aufrufeVon(aufrufe, "kostenposten_loeschen")).toHaveLength(1);
    await schliesse();
    expect(abrufe()).toBeGreaterThan(anfang);
  });

  it("Kosten: die späte Antwort des alten Fahrzeugs erscheint nach dem Wechsel nicht", async () => {
    const spaet = aufschiebbar();
    const { el } = await rahmen({
      route: adr("fahrzeuge/f1"),
      fahrzeuge: [benziner(1), benziner(2)],
      antworten: antwortenDetail({ extra: { kostenposten: () => spaet.versprechen } }),
    });
    suche(el, "button").find((x) => !x.closest("nav") && x.textContent.trim() === "Kosten").click();
    await ruhe(8);
    setzeRoute(el, "/fahrzeuge/f2");
    await ruhe(8);
    spaet.aufloesen({ eintraege: [{ id: "p1", datum: "2026-01-10", kategorie: "versicherung", betrag_cent: 98765 }] });
    await ruhe(8);
    expect(text(el)).not.toContain("987,65");
  });
});

describe("Stromwerte in der Detailansicht", () => {
  const grafiken = (el, titel) => suche(el, "svg").filter((s) => (s.getAttribute("aria-label") ?? "").startsWith(`${titel}:`));
  const eltern = (e) => e.parentNode ?? e.host;
  const alsTabelle = (e) => e.textContent.includes("Als Tabelle");

  async function seite(felder, k, rest = {}) {
    const r = await detail({ fahrzeuge: [benziner(1, felder)], k, ...rest });
    await ruhe(10);
    return r;
  }
  async function mitRecht(finanzen, felder, k) {
    if (finanzen) return seite(felder, k);
    delete k.kosten;
    return seite(felder, k, { rechte: RECHTE.erfassen });
  }
  const mitEnergie = (k) => {
    k.kosten.je_km.energie = 5.85;
    return k;
  };

  it.each([true, false])("test_p7_Elektro, Finanzdetails %s: Stromverbrauch und Energiekosten", async (finanzen) => {
    const { el } = await mitRecht(finanzen, ELEKTRISCH, mitEnergie(elektroKennzahlen()));
    expect(text(el)).toContain("Verbrauch");
    expect(ohneZusatz(text(el))).toContain("19,5 kWh/100 km");
    expect(text(el)).not.toContain("L/100 km");
    expect(text(el).includes("Energiekosten")).toBe(finanzen);
    expect(ohneZusatz(text(el)).includes("5,85 €/100 km")).toBe(finanzen);
  });

  it.each([true, false])("test_p7_Plug-in-Hybrid, Finanzdetails %s: Paar und Energiekosten", async (finanzen) => {
    const { el } = await mitRecht(finanzen, HYBRID, mitEnergie(hybridKennzahlen()));
    expect(ohneZusatz(text(el))).toContain("2,5 L + 10,0 kWh/100 km");
    expect(text(el).split("Kraftstoffverbrauch"), "nur noch die Überschrift des Diagramms").toHaveLength(2);
    expect(text(el).includes("Energiekosten")).toBe(finanzen);
    expect(ohneZusatz(text(el)).includes("5,85 €/100 km")).toBe(finanzen);
  });

  it("test_p7_Plug-in-Hybrid ohne Paar behält die bisherige Zeile", async () => {
    const { el } = await seite(HYBRID, hybridKennzahlen(null));
    expect(text(el).split("Kraftstoffverbrauch")).toHaveLength(2);
    expect(text(el)).toContain("Energiebedarf");
    expect(text(el)).not.toMatch(/\+ ≈/);
  });

  it.each([
    ["darunter", -1.4, /auf 1\.200 km, [−-]\s?1,4[^,]*gegenüber der Ladung, enthält Ladeverluste/],
    ["darüber", 1.4, /auf 1\.200 km, \+\s?1,4[^,]*gegenüber der Ladung, enthält Ladeverluste/],
  ])("test_p7_Bordcomputer mit Strecke und Abweichung %s", async (_n, abweichung, muster) => {
    const strom = { anzeige_vorhanden: true, anzeige_kwh_100km: 17.6, anzeige_km: 1200, abweichung_kwh_100km: abweichung };
    const { el } = await seite(ELEKTRISCH, elektroKennzahlen(strom));
    expect(text(el)).toContain("Bordcomputer");
    const glatt = text(el).replace(/\s+/g, " ");
    expect(glatt).toContain("17,6 kWh/100 km");
    expect(glatt).toMatch(/[+−-] ?1,4 ?kWh\/100 km/);
    expect(glatt).toMatch(muster);
  });

  it("test_p7_Bordcomputer ohne gedeckten Abschnitt", async () => {
    const { el } = await seite(ELEKTRISCH, elektroKennzahlen({ anzeige_vorhanden: true }));
    expect(text(el)).toContain("Bordcomputer");
    expect(text(el)).toContain("Vergleich ab der nächsten Ladung");
    expect(text(el)).toContain("–");
  });

  it.each([
    ["Elektro ohne Wert", ELEKTRISCH, elektroKennzahlen],
    ["Plug-in-Hybrid", HYBRID, () => hybridKennzahlen()],
    ["Benziner", {}, () => kennzahlen("f1")],
  ])("test_p7_kein „Bordcomputer“: %s", async (_n, felder, k) => {
    const { el } = await seite(felder, k());
    // Die Karte „Abweichung Bordcomputer“ steht immer da (mit Leertext); sonst kommt das Wort nicht vor.
    const ohneKarte = text(el)
      .replace("Abweichung Bordcomputer", "")
      .replace("Noch keine Bordcomputerwerte zum Vergleichen", "");
    expect(ohneKarte).not.toContain("Bordcomputer");
  });

  it("test_p7_„Laden“ in den Balken und in der Tabelle zum Kalenderjahr", async () => {
    const k = elektroKennzahlen();
    k.kosten.kategorien.laden = { gezahlt_cent: 5000, angerechnet_cent: 5000 };
    const jahre = jahreswerte(2);
    for (const j of jahre) j.kategorien.laden = { gezahlt_cent: 5000, angerechnet_cent: 5000 };
    const { el } = await seite(ELEKTRISCH, k, { antworten: { kalenderjahre: { eintraege: jahre } } });
    expect(text(el)).toContain("Laden");
    const dialoge = await tabellenDialoge(el);
    expect(dialoge.some((x) => x.tabellen.includes("Laden"))).toBe(true);
    const diagramm = grafiken(el, "Kosten je Kalenderjahr")[0];
    expect(diagramm).toBeDefined();
    expect(`${diagramm.getAttribute("aria-label")} ${diagramm.textContent} ${text(el)}`).toContain("Laden");
  });

  const ladung = (id, start, km) => ({
    id,
    fahrzeug_id: "f1",
    start,
    km,
    wh_gemessen: 20000,
    betrag_cent: 600,
    soc_vor: null,
    soc_nach: 100,
    anzeige_verbrauch: null,
    anzeige_ab_laden: null,
    anzeige_reset_km: null,
    erstellt_von: "u1",
    tags: [],
  });
  const ladeAntworten = {
    ladungen: { eintraege: [ladung("l1", "2026-03-01T10:00:00+01:00", 13000), ladung("l2", "2026-03-10T10:00:00+01:00", 13200), ladung("l3", "2026-03-20T10:00:00+01:00", 13400), ladung("l4", "2026-03-30T10:00:00+02:00", 13600)] },
    ladungsliste: {
      eintraege: ["l1", "l2", "l3", "l4"].map((id, i) => ({ nummer: i + 1, ladung_id: id, gefahren: 200, wh: 20000, cent_je_kwh: 30, kwh_100km: null, ausgeschlossen: false, abweichung: null })),
    },
  };
  const teilstueck = (von, bis, kwh, ausgeschlossen) => ({ start_id: von, ende_id: bis, km: 200, wh: 36800, kwh_100km: kwh, ausgeschlossen });
  const mitSegmenten = () => elektroKennzahlen({ segmente: [teilstueck("l1", "l2", 18.4, null), teilstueck("l2", "l3", 55, "energie_nicht_positiv"), teilstueck("l3", "l4", 18.4, null)] });
  const beschriftungen = (el) => suche(el, "svg").map((s) => s.getAttribute("aria-label") ?? "");

  it("test_p7_Elektro: „Strompreis“ und „Verbrauch“, ohne ausgeschlossene Teilstücke", async () => {
    const { el } = await seite(ELEKTRISCH, mitSegmenten(), { antworten: ladeAntworten });
    expect(grafiken(el, "Strompreis")).toHaveLength(1);
    expect(grafiken(el, "Strompreis")[0].getAttribute("aria-label")).toContain("0,30");
    expect(grafiken(el, "Verbrauch"), beschriftungen(el).join(" | ")).toHaveLength(1);
    expect(grafiken(el, "Verbrauch")[0].getAttribute("aria-label")).toContain("18,4");
    expect(grafiken(el, "Verbrauch")[0].getAttribute("aria-label")).not.toContain("55");
    expect(grafiken(el, "Kraftstoffpreis")).toHaveLength(0);
  });

  it("test_p7_Plug-in-Hybrid: „Strompreis“ ja, Stromverbrauch-Diagramm nein", async () => {
    const { el } = await seite(HYBRID, hybridKennzahlen(), { antworten: ladeAntworten });
    expect(grafiken(el, "Strompreis")).toHaveLength(1);
    expect(beschriftungen(el).filter((b) => b.includes("kWh/100"))).toEqual([]);
  });

  it("test_p7_Benziner: kein „Strompreis“, Ladungen werden nicht abgefragt", async () => {
    const { el, aufrufe } = await seite({}, kennzahlen("f1"), { antworten: ladeAntworten });
    expect(grafiken(el, "Strompreis")).toHaveLength(0);
    expect(aufrufeVon(aufrufe, "ladungen")).toHaveLength(0);
    expect(aufrufeVon(aufrufe, "ladungsliste")).toHaveLength(0);
  });

  it("test_p7_fällt die Ladeabfrage aus, zeigt nur dieser Bereich den Fehler", async () => {
    const meldungen = (el) => suche(el, "[role=alert]").length;
    const ohne = await seite(ELEKTRISCH, elektroKennzahlen(), { antworten: ladeAntworten });
    const vorher = meldungen(ohne.el);
    aufraeumen();
    vorbereiten();
    const fehler = wirfFehler("nicht_bereit", "Servertext xyz");
    const { el } = await seite(ELEKTRISCH, elektroKennzahlen(), { antworten: { ladungen: fehler, ladungsliste: fehler } });
    expect(meldungen(el)).toBeGreaterThan(vorher);
    expect(grafiken(el, "Strompreis")).toHaveLength(0);
    for (const titel of ueberschriften) expect(text(el), titel).toContain(titel);
    expect(ohneZusatz(text(el))).toContain("19,5 kWh/100 km");
  });

  it("test_p7_ohne Kennzahlen gibt es kein Verbrauchsdiagramm, „Strompreis“ bleibt", async () => {
    const { el } = await seite(ELEKTRISCH, elektroKennzahlen(), { antworten: { ...ladeAntworten, kennzahlen: wirfFehler("nicht_bereit", "Servertext xyz") } });
    expect(grafiken(el, "Strompreis")).toHaveLength(1);
    expect(grafiken(el, "Verbrauch")).toHaveLength(0);
    expect(text(el)).not.toMatch(/NaN|undefined/);
  });

  it("test_p7_„Als Tabelle“ fehlt nur in „Kostenverteilung“", async () => {
    const { el } = await seite(ELEKTRISCH, mitSegmenten(), { antworten: { ...ladeAntworten, kalenderjahre: { eintraege: jahreswerte(2) } } });
    let bereich = suche(el, "h1, h2, h3, h4, [role=heading]").find((e) => e.textContent.includes("Kostenverteilung"));
    expect(bereich).toBeDefined();
    const hatUmschalter = (e) => [...e.querySelectorAll("button, [role=radio], [role=tab]")].some((b) => b.textContent.trim() === "Gesamt");
    while (!hatUmschalter(bereich)) bereich = eltern(bereich);
    expect(alsTabelle(bereich)).toBe(false);
    for (const titel of ["Kosten je Kilometer", "Kosten je Kalenderjahr", "Strompreis", "Verbrauch"]) {
      const [grafik] = grafiken(el, titel);
      expect(grafik, titel).toBeDefined();
      let e = grafik;
      while (e && !alsTabelle(e)) e = eltern(e);
      expect(e?.querySelectorAll("svg[aria-label*=':']"), titel).toHaveLength(1);
    }
  });
});

const jahresElement = (el) => suche(el, "table").find((t) => t.textContent.includes("Gefahren") && /20\d\d|\d\. Jahr/.test(t.textContent));
/** Zeilen der Karte „Jahre im Überblick“ als Text je Zelle; die erste Zeile nennt die Spalten, jede weitere ein Jahr. */
function jahresTabelle(el) {
  const tabelle = jahresElement(el);
  if (!tabelle) return null;
  return [...tabelle.querySelectorAll("tr")].map((tr) =>
    [...tr.querySelectorAll("th, td")].map((z) => z.textContent.replace(/\s+/g, " ").trim()),
  );
}
/** Werte der Spalte, deren Kopf passt; von oben nach unten. */
const spalte = (t, muster) => {
  const i = t[0].findIndex((kopf) => muster.test(kopf));
  return i < 0 ? undefined : t.slice(1).map((z) => z[i]);
};
const jahresZeilen = (t) => t.slice(1).map((z) => z[0]);
const jahreSeite = async (eintraege, rest = {}, k) => (await detail({ ...rest, k, antworten: { kalenderjahre: { eintraege } } })).el;
const GEFAHREN = /^Gefahren\s*km$/;
const ENERGIE = /^Energiekosten\s*€$/;
const GESAMT = /^Kosten gesamt\s*€$/;
const PRO_KM = /pro km\s*(ct|Cent)(\/km)?$/i;
const PRO_MONAT = /pro Monat\s*€(\/Monat)?$/;
const KOSTENSPALTEN = [ENERGIE, GESAMT, PRO_KM, PRO_MONAT];

describe("Jahre im Überblick", () => {
  describe.each([["PC", false], ["Handy", true]])("%s", (_geraet, narrow) => {
    it.each([
      ["Benziner", {}, {}, undefined, [[/^Verbrauch\s*L\/100 km$/, "6,60"]]],
      ["CNG", { kraftstoffart: "cng" }, { real_l_100km: 4.2 }, undefined, [[/^Verbrauch\s*kg\/100 km$/, "4,20"]]],
      ["Elektro", ELEKTRISCH, { real_l_100km: null, real_kwh_100km: 19.5, geladen_wh: 2000000 }, elektroKennzahlen(), [[/^Verbrauch\s*kWh\/100 km$/, "19,5"]]],
      ["Plug-in-Hybrid", HYBRID, { geladen_wh: 1000000, mix: { km: 9000, menge_ml: 230000, wh: 900000, l_100km: 2.5, kwh_100km: 10.4, ladestand_beruecksichtigt: true } }, hybridKennzahlen(), [[/^Kraftstoff\s*L\/100 km$/, "2,5"], [/^Strom\s*kWh\/100 km$/, "10,4"]]],
    ])("test_p08 test_p10 test_p12 %s: Jahre als Zeilen, Einheit einmal im Spaltenkopf", async (_n, fz, werte, k, verbrauch) => {
      const el = await jahreSeite(jahreswerte(2, werte), { narrow, fahrzeuge: [benziner(1, fz)] }, k);
      const t = jahresTabelle(el);
      const muster = [GEFAHREN, ...verbrauch.map(([m]) => m), ...KOSTENSPALTEN];
      // Erste Spalte ist das Jahr, danach genau diese Spalten in dieser Reihenfolge.
      expect(t[0]).toHaveLength(muster.length + 1);
      muster.forEach((m, i) => expect(t[0][i + 1]).toMatch(m));
      expect(jahresZeilen(t)).toEqual(["2026", "2025"]);
      // Der Strom-Mischwert des Plug-in-Hybrids ist immer eine Näherung; der Hinweis steht am Wert.
      for (const [m, wert] of verbrauch) {
        const zellen = spalte(t, m);
        if (_n === "Plug-in-Hybrid" && String(m).includes("Strom")) {
          for (const z of zellen) expect(z).toMatch(/Näherung/);
          expect(zellen.map((z) => z.replace("Näherung", "").trim())).toEqual([wert, wert]);
        } else expect(zellen).toEqual([wert, wert]);
      }
      expect(spalte(t, GEFAHREN)).toEqual(["10.000", "10.000"]);
      expect(spalte(t, ENERGIE)).toEqual(["1.000,00", "1.000,00"]);
      expect(spalte(t, GESAMT)).toEqual(["4.810,00", "4.800,00"]);
      expect(spalte(t, PRO_KM)).toEqual(["48,0", "48,0"]);
      expect(spalte(t, PRO_MONAT)).toEqual(["400,00", "400,00"]);
      expect(t.flat().join(" ")).not.toContain("≈");
      expect(t[0].join(" ")).not.toContain("Näherung");
    });
  });

  it("test_nc_Spalten- und Zeilenbeschriftungen sind als Kopfzellen ausgezeichnet", async () => {
    const tabelle = jahresElement(await jahreSeite(jahreswerte(3)));
    const [kopf, ...zeilen] = tabelle.querySelectorAll("tr");
    expect([...kopf.children].map((z) => [z.tagName, z.getAttribute("scope")])).toEqual([...kopf.children].map(() => ["TH", "col"]));
    expect(zeilen).toHaveLength(3);
    for (const z of zeilen) {
      expect([z.children[0].tagName, z.children[0].getAttribute("scope")]).toEqual(["TH", "row"]);
      expect([...z.children].slice(1).map((c) => c.tagName)).toEqual([...kopf.children].slice(1).map(() => "TD"));
    }
  });

  it("test_p08 ohne Finanzdetails nur „Gefahren“ und Verbrauch", async () => {
    const ohne = jahreswerte(2).map(({ jahr, von, bis, tage, km, liter_ml, real_l_100km, geladen_wh, real_kwh_100km, mix }) =>
      ({ jahr, von, bis, tage, km, liter_ml, real_l_100km, geladen_wh, real_kwh_100km, mix }));
    const el = await jahreSeite(ohne, { rechte: RECHTE.erfassen }, ohneKosten("f1"));
    const t = jahresTabelle(el);
    expect(t[0]).toHaveLength(3);
    expect(t[0][1]).toMatch(GEFAHREN);
    expect(t[0][2]).toMatch(/^Verbrauch/);
  });

  it.each([
    [1, false, ["2026"]],
    [6, false, ["2026", "2025", "2024", "2023", "2022", "2021"]],
    [6, true, ["2026", "2025", "2024", "2023", "2022", "2021"]],
  ])("test_p08 %i Jahre (Handy %s): alle Jahre, neuestes oben", async (anzahl, narrow, jahre) => {
    const el = await jahreSeite(jahreswerte(anzahl), { narrow });
    const t = jahresTabelle(el);
    expect(jahresZeilen(t)).toEqual(jahre);
    expect(spalte(t, GEFAHREN)).toHaveLength(jahre.length);
  });

  it("test_p08 unvollständige Jahre nennen „ab“ und „bis“, volle keines von beiden", async () => {
    const jahre = jahreswerte(3);
    jahre[0] = { ...jahre[0], von: "2024-12-15", tage: 17 };
    jahre[2] = { ...jahre[2], bis: "2026-12-25", tage: 359 };
    const [neuestes, mitte, aeltestes] = jahresZeilen(jahresTabelle(await jahreSeite(jahre)));
    expect(aeltestes).toMatch(/2024\s*ab 15\.12\./);
    expect(mitte).toBe("2025");
    expect(neuestes).toMatch(/2026\s*bis 25\.12\./);
  });

  it("test_p08 test_p10 fehlende Werte stehen als „–“ ohne Einheit", async () => {
    const t = jahresTabelle(await jahreSeite(jahreswerte(1, { real_l_100km: null, je_km: null })));
    expect(spalte(t, /^Verbrauch/)).toEqual(["–"]);
    expect(spalte(t, PRO_KM)).toEqual(["–"]);
  });
});

/** Text der Kästchen aller Diagramme, je nach einem Schritt mit der Pfeiltaste. */
async function kastenTexte(el) {
  const texte = [];
  for (const d of suche(el, '[role="img"][tabindex="0"]')) {
    d.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }));
    await ruhe(3);
    texte.push(suche(el, '[role="tooltip"]').map((t) => t.textContent).join(" ").replace(/\s+/g, " "));
    d.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    await ruhe(3);
  }
  return texte;
}

describe("Schalter „Mit/Ohne Wertverlust“ in der Kopfkarte", () => {
  const waehlen = async (el, name) => {
    knopf(el, name).click();
    await ruhe(10);
  };
  const gedrueckt = (el, name) => knopf(el, name).getAttribute("aria-pressed");
  const seiteMit = async (optionen = {}) => {
    const r = await detail(optionen);
    await ruhe(10);
    return r.el;
  };

  it.each([false, true])("test_na_ein Schalter, unter den Werten der Kopfkarte und vor „Kostenverteilung“, Standard „mit“ (schmal=%s)", async (narrow) => {
    const el = await seiteMit({ narrow });
    const alle = alleElemente(el);
    const stellen = (name) => alle.flatMap((e, i) => (e.tagName === "BUTTON" && e.textContent.trim() === name ? [i] : []));
    const erste = (name) => alle.findIndex((e) => e.textContent.trim() === name);
    expect(stellen("Mit Wertverlust")).toHaveLength(1);
    expect(stellen("Ohne Wertverlust")).toHaveLength(1);
    const [schalter] = stellen("Mit Wertverlust");
    for (const name of ["In Besitz", "Kilometerstand", "Fahrleistung", "Energiebedarf", "Kosten"]) {
      expect(erste(name), name).toBeGreaterThanOrEqual(0);
      expect(erste(name), name).toBeLessThan(schalter);
    }
    expect(erste("Kostenverteilung")).toBeGreaterThan(stellen("Ohne Wertverlust")[0]);
    expect(gedrueckt(el, "Mit Wertverlust")).toBe("true");
    expect(gedrueckt(el, "Ohne Wertverlust")).toBe("false");
  });

  it("test_na_ohne Finanzdetails kein Schalter", async () => {
    const el = await seiteMit({ rechte: RECHTE.erfassen, k: ohneKosten("f1") });
    expect(knopf(el, "Mit Wertverlust")).toBeUndefined();
    expect(knopf(el, "Ohne Wertverlust")).toBeUndefined();
  });

  it("test_na_die Kennzahl „Kosten“ folgt dem Schalter", async () => {
    const el = await seiteMit();
    const mit = /345(,00)? ?€ ?\/ ?Monat/;
    const ohne = /123(,00)? ?€ ?\/ ?Monat/;
    expect(text(el)).toMatch(mit);
    await waehlen(el, "Ohne Wertverlust");
    expect(text(el)).toMatch(ohne);
    expect(text(el)).not.toMatch(mit);
    expect(gedrueckt(el, "Ohne Wertverlust")).toBe("true");
    await waehlen(el, "Mit Wertverlust");
    expect(text(el)).toMatch(mit);
  });

  it.each([["Kalenderjahr"], ["Besitzjahr"]])("test_na_„Jahre im Überblick“ je %s folgt dem Schalter", async (art) => {
    const eintraege = jahreswerte(2);
    const besitz = eintraege.map((e, i) => ({ ...e, jahr: i + 1 }));
    const el = await seiteMit({ antworten: { kalenderjahre: { eintraege }, besitzjahre: { eintraege: besitz } } });
    if (art === "Besitzjahr") await waehlen(el, art);
    const vorher = jahresTabelle(el);
    await waehlen(el, "Ohne Wertverlust");
    const ohne = jahresTabelle(el);
    expect(spalte(ohne, GESAMT)).toEqual(["1.810,00", "1.800,00"]);
    expect(spalte(ohne, PRO_KM)).toEqual(["18,0", "18,0"]);
    expect(spalte(ohne, PRO_MONAT)).toEqual(["150,00", "150,00"]);
    for (const m of [GEFAHREN, /^Verbrauch/, ENERGIE]) expect(spalte(ohne, m)).toEqual(spalte(vorher, m));
    expect(ohne[0]).toEqual(vorher[0]);
    await waehlen(el, "Mit Wertverlust");
    expect(jahresTabelle(el)).toEqual(vorher);
  });

  it("test_na_„Kosten je Kalenderjahr“: Kästchen und Tabelle folgen dem Schalter", async () => {
    const el = await seiteMit({ antworten: { kalenderjahre: { eintraege: jahreswerte(2) } } });
    const kasten = async () => (await kastenTexte(el)).filter((t) => t.includes("Versicherung") && t.includes("Gesamt:"));
    const tabelle = async () => (await tabellenDialoge(el)).map((d) => d.tabellen.replace(/\s+/g, " ")).filter((t) => t.includes("Versicherung"));
    const [mitKasten] = await kasten();
    expect(mitKasten).toMatch(/Wertverlust/);
    expect(mitKasten).toMatch(/Gesamt: 4\.8[01]0(,00)? €/);
    await waehlen(el, "Ohne Wertverlust");
    const ohneKasten = await kasten();
    expect(ohneKasten).toHaveLength(1);
    expect(ohneKasten[0]).not.toMatch(/Wertverlust/);
    expect(ohneKasten[0]).toMatch(/Gesamt: 1\.8[01]0(,00)? €/);
    const ohneTabelle = await tabelle();
    expect(ohneTabelle.length).toBeGreaterThan(0);
    for (const t of ohneTabelle) {
      expect(t).not.toMatch(/Wertverlust/);
      expect(t).not.toMatch(/3\.000|4\.8[01]0/);
      expect(t).toMatch(/1\.8[01]0/);
    }
  });
});

const ueberschriftHinweise = (el) => suche(el, "h1, h2, h3, h4").filter((h) => h.textContent.trim() === "Hinweise");
const anzahlVon = (t, teil) => t.split(teil).length - 1;
const seiteMitHinweisen = async (hinweise, antworten = {}, rest = {}) =>
  (await detail({ k: kennzahlen("f1", { hinweise }), antworten, ...rest })).el;
const MAERZ = "2026-03-12";
const QUELLEN = {
  tankungen: { tankungen: { eintraege: [tankungMit(1, 1, { zeitpunkt: `${MAERZ}T08:00:00` })] } },
  ladungen: { ladungen: { eintraege: [{ id: "l1", fahrzeug_id: "f1", start: `${MAERZ}T18:00:00`, km: 50000, wh_gemessen: 20000, betrag_cent: 600, soc_vor: null, soc_nach: null }] }, ladungsliste: { eintraege: [] } },
  posten: { kostenposten: kostenAntwort([posten(1, { datum: MAERZ, kategorie: "einnahme" })]) },
  wert: { restwerte: { eintraege: [restwert(1, MAERZ, 1900000)] } },
};

describe("Karte „Hinweise“", () => {
  it.each([
    ["segment_km_ungueltig", "t1", "tankungen", "Tankung", "Das Teilstück zählt nicht im Verbrauch"],
    ["tankung_vor_referenz", "t1", "tankungen", "Tankung", "Vor der ersten Volltankung"],
    ["ladung_km_ungueltig", "l1", "ladungen", "Ladung", "Sein Teilstück zählt nicht im Verbrauch"],
    ["einnahme_positiv", "k1", "posten", "Kostenposten", "Eine Einnahme ist mit positivem Betrag erfasst"],
    ["restwert_ignoriert", "r1", "wert", "\\S+", "außerhalb des Besitzzeitraums"],
    ["restwert_doppelt", "r1", "wert", "\\S+", "gibt es eine neuere Wertangabe"],
  ])("test_p09 %s nennt den Bezug mit Datum", async (code, bezug_id, quelle, art, satz) => {
    // Ladungen gibt es nur bei Fahrzeugen, die Strom laden.
    const hinweise = [{ code, bezug_id }];
    const strom = quelle === "ladungen" ? { fahrzeuge: [benziner(1, ELEKTRISCH)], k: elektroKennzahlen({}, { hinweise }) } : {};
    const el = await seiteMitHinweisen(hinweise, QUELLEN[quelle], strom);
    expect(ueberschriftHinweise(el)).toHaveLength(1);
    expect(text(el).replace(/\s+/g, " ")).toMatch(new RegExp(`${art} vom 12\\.03\\.2026: [^:]*${satz}`));
  });

  it.each([
    ["ohne Bezug", null],
    ["Bezug nicht mehr vorhanden", "weg"],
  ])("test_p09 %s: Text ohne Datum", async (_n, bezug_id) => {
    const el = await seiteMitHinweisen([{ code: "segment_km_ungueltig", bezug_id }], QUELLEN.tankungen);
    const t = text(el).replace(/\s+/g, " ");
    expect(t).toContain("Das Teilstück zählt nicht im Verbrauch");
    expect(t).not.toContain("Tankung vom");
    expect(t).not.toMatch(/undefined|null|NaN|Invalid/);
  });

  it("test_p09 steht zwischen Kennzahlen und Diagrammen und fehlt ohne Hinweise", async () => {
    const t = text(await seiteMitHinweisen([{ code: "tankvolumen_fehlt", bezug_id: null }]));
    expect(t.indexOf("Das Tankvolumen fehlt")).toBeGreaterThan(-1);
    expect(t.indexOf("Das Tankvolumen fehlt")).toBeLessThan(t.indexOf("Kostenverteilung"));
    aufraeumen();
    expect(ueberschriftHinweise(await seiteMitHinweisen([]))).toHaveLength(0);
  });

  it.each([
    [3, 3, null],
    [4, 3, "und 1 weitere"],
    [5, 3, "und 2 weitere"],
  ])("test_p09 %i gleiche Kennungen: %i Zeilen, Rest zusammengefasst", async (anzahl, zeilen, rest) => {
    const hinweise = Array.from({ length: anzahl }, () => ({ code: "km_nicht_monoton", bezug_id: null }));
    const el = await seiteMitHinweisen(hinweise);
    const einzeln = suche(el, "li").filter((li) => li.textContent.includes("liegt unter einem früheren Stand") && !li.textContent.includes("weitere"));
    expect(einzeln).toHaveLength(zeilen);
    const t = text(el).replace(/\s+/g, " ");
    if (rest) expect(t).toContain(rest);
    else expect(t).not.toMatch(/und \d+ weitere/);
  });

  it.each([
    ["restwert_fehlt", "Ohne Wertverlust, aktueller Wert fehlt"],
    ["restwert_veraltet", "Letzter Eintrag ist älter als zwölf Monate"],
    ["ladungen_fehlen", "Noch keine Ladevorgänge erfasst, Stromkosten fehlen"],
    ["nachzahlung_nicht_berechnet", "Ohne erwartete Nachzahlung für Mehr- oder Minderkilometer"],
  ])("test_p09 %s bleibt an seiner Stelle und steht nicht doppelt", async (code, satz) => {
    const el = await seiteMitHinweisen([{ code, bezug_id: null }]);
    expect(ueberschriftHinweise(el)).toHaveLength(0);
    expect(anzahlVon(text(el), satz)).toBeLessThanOrEqual(1);
  });

  it("test_p09 ladung_km_ungueltig steht genau einmal, in der Karte", async () => {
    const el = await seiteMitHinweisen([{ code: "ladung_km_ungueltig", bezug_id: null }]);
    expect(ueberschriftHinweise(el)).toHaveLength(1);
    expect(anzahlVon(text(el), "Sein Teilstück zählt nicht im Verbrauch")).toBe(1);
  });
});

describe("Fahrzeug aus der Detailansicht bearbeiten", () => {
  const antworten = { fahrzeug_speichern: { id: "f1" }, besitz_speichern: { id: "b1" }, fahrzeug_loeschen: {}, fahrzeugbild_speichern: {} };
  const druecke = async (el, name) => {
    const b = knopf(el, name);
    expect(b, name).toBeTruthy();
    b.click();
    await ruhe(12);
  };
  async function oeffne() {
    const r = await detail({ fahrzeuge: [benziner(1, {}, { art: "kauf" })], antworten, rechte: RECHTE.admin });
    window.history.replaceState(null, "", adr("fahrzeuge/f1"));
    kopfKnopf(r.el, "Bearbeiten").click();
    await ruhe(12);
    expect(window.location.pathname, "Adresse beim Öffnen").toBe(adr("fahrzeuge/f1"));
    expect(suche(r.el, "ccp-verwaltung-fahrzeuge")).toHaveLength(1);
    expect(feld(r.el, "Name").value).toBe("Testwagen 1");
    return r;
  }
  const detailSteht = (el) => {
    expect(feld(el, "Hersteller"), "Dialog geschlossen").toBeFalsy();
    expect(kopfKnopf(el, "Bearbeiten")).toBeTruthy();
    expect(window.location.pathname).toBe(adr("fahrzeuge/f1"));
  };
  const abrufe = (aufrufe) => aufrufeVon(aufrufe, "kennzahlen").length;

  it.each([
    ["admin", true],
    ["beides", false],
    ["erfassen", false],
    ["finanz", false],
  ])("test_p07_Schaltfläche Bearbeiten mit Profil %s: %s", async (profil, sichtbar) => {
    const { el } = await detail({ rechte: RECHTE[profil] });
    expect(Boolean(kopfKnopf(el, "Bearbeiten")), text(el).replace(/\s+/g, " ").slice(0, 300)).toBe(sichtbar);
    if (sichtbar) expect(text(el)).toContain("Testwagen 1");
  });

  it("test_p07_Speichern führt mit neu geladenen Werten in die Detailansicht zurück", async () => {
    const { el, aufrufe } = await oeffne();
    const vorher = abrufe(aufrufe);
    setze(el, "Name", "Testwagen 9");
    await druecke(el, "Speichern");
    expect(aufrufeVon(aufrufe, "fahrzeug_speichern")).toHaveLength(1);
    detailSteht(el);
    expect(abrufe(aufrufe)).toBeGreaterThan(vorher);
  });

  it.each(["Abbrechen", "×"])("test_p07_%s führt ohne Speichern in die Detailansicht zurück", async (weg) => {
    const { el, aufrufe } = await oeffne();
    if (weg === "Abbrechen") await druecke(el, weg);
    else {
      suche(el, "ccp-dialog").at(-1).dispatchEvent(new CustomEvent("ccp-schliessen", { bubbles: true, composed: true }));
      await ruhe(12);
    }
    detailSteht(el);
    expect(aufrufeVon(aufrufe, "fahrzeug_speichern")).toHaveLength(0);
  });

  it("test_p07_aktiv umschalten: danach ist die Detailansicht neu geladen", async () => {
    const { el, aufrufe } = await oeffne();
    const vorher = abrufe(aufrufe);
    umschalten(schalter(el, "Fahrzeug ist aktiv"));
    await ruhe(8);
    await druecke(el, "Inaktiv setzen");
    expect(aufrufeVon(aufrufe, "besitz_speichern")).toHaveLength(1);
    if (knopf(el, "Abbrechen")) await druecke(el, "Abbrechen");
    detailSteht(el);
    expect(abrufe(aufrufe)).toBeGreaterThan(vorher);
  });

  it("test_p07_Fahrzeug löschen führt zur Liste Fahrzeuge", async () => {
    const { el, aufrufe } = await oeffne();
    await druecke(el, "Fahrzeug löschen");
    await druecke(el, "Ja, in den Papierkorb");
    expect(aufrufeVon(aufrufe, "fahrzeug_loeschen")).toHaveLength(1);
    expect(window.location.pathname).toBe(adr("fahrzeuge"));
  });
});

describe("Werte mit Einheit", () => {
  const glatt = (s) => s.replace(/\s+/g, " ").trim();

  it("test_p12_Kennzahlen nennen die Einheit an jedem Wert", async () => {
    const { el } = await detail({ rechte: RECHTE.admin });
    await ruhe(10);
    const t = glatt(text(el));
    for (const muster of [/62\.000 ?km/, /20\.000 ?km/, /9\.900 ?km\/Jahr/, /6,60 ?L\/100 km/, /345(,00)? ?€ ?\/ ?Monat/]) expect(t).toMatch(muster);
    expect(t).not.toContain("≈");
  });

  it("test_p12_Diagrammtitel nennen die Einheit", async () => {
    const tankungen = tankungenAntwort([tankungMit(1, 1), tankungMit(2, 20), tankungMit(3, 40)]);
    const teilstueck = (start_id, ende_id, l_100km) => ({ start_id, ende_id, km: 700, menge_ml: 40000, betrag_cent: 6900, l_100km, anzeige: null });
    const k = kennzahlen("f1", { verbrauch: { ...kennzahlen().verbrauch, segmente: [teilstueck("t1", "t2", 6.4), teilstueck("t2", "t3", 6.8)] } });
    const { el } = await detail({ rechte: RECHTE.admin, k, antworten: { tankungen } });
    await ruhe(10);
    const titel = suche(el, "h1, h2, h3, h4").map((h) => glatt(h.textContent));
    for (const muster of [/^Kosten je Kilometer ?ct\/km$/, /^Kosten je Kalenderjahr ?€$/, /^Kraftstoffpreis ?€\/L$/, /^Verbrauch ?L\/100 km$/])
      expect(titel.filter((x) => muster.test(x)), `${muster} in ${titel.join(" | ")}`).toHaveLength(1);
  });
});

const eng = (s) => s.replace(/\s+/g, " ").trim();
const titel = (el) => suche(el, "h1, h2, h3, h4").map((h) => eng(h.textContent));
const stelle = (el, anfang) => titel(el).findIndex((t) => t.startsWith(anfang));
const TANKEN3 = { tankungen: tankungenAntwort([tankungMit(1, 1), tankungMit(2, 20), tankungMit(3, 40)]) };
const antriebe = () => [
  ["Benziner", [benziner(1)], kennzahlen("f1")],
  ["Elektro", [benziner(1, ELEKTRISCH)], elektroKennzahlen()],
  ["Plug-in-Hybrid", [benziner(1, HYBRID)], hybridKennzahlen()],
];
const seite = async (optionen) => {
  const r = await detail(optionen);
  await ruhe(10);
  return r;
};

describe("Karte „Kilometerstand“", () => {
  const km_verlauf = { eintraege: [{ datum: "2025-01-10", km: 12000 }, { datum: "2026-02-10", km: 24000 }] };

  it.each(antriebe())("test_p7_%s: nach den Jahreskosten, auch ohne Finanzdetails", async (_n, fahrzeuge, k) => {
    const { el, aufrufe } = await seite({ fahrzeuge, k, antworten: { km_verlauf, ...TANKEN3 } });
    expect(stelle(el, "Kilometerstand")).toBeGreaterThan(stelle(el, "Kosten je Kalenderjahr"));
    for (const preis of ["Kraftstoffpreis", "Strompreis"]) if (stelle(el, preis) >= 0) expect(stelle(el, "Kilometerstand")).toBeLessThan(stelle(el, preis));
    expect(aufrufeVon(aufrufe, "km_verlauf")).toMatchObject([{ fahrzeug_id: "f1" }]);
    aufraeumen();
    const ohne = await seite({ fahrzeuge, k: ohneKosten("f1"), rechte: RECHTE.erfassen, antworten: { km_verlauf } });
    expect(stelle(ohne.el, "Kilometerstand")).toBeGreaterThanOrEqual(0);
  });

  it("test_p7_ein Fehler bleibt in der Karte", async () => {
    const { el } = await seite({ antworten: { km_verlauf: wirfFehler("nicht_bereit", "x") } });
    expect(stelle(el, "Kilometerstand")).toBeGreaterThanOrEqual(0);
    expect(stelle(el, "Kosten je Kalenderjahr")).toBeGreaterThanOrEqual(0);
    expect(stelle(el, "Aktueller Wert")).toBeGreaterThanOrEqual(0);
  });
});

describe("Karte „Abweichung Bordcomputer“", () => {
  const mitSchnitt = (abw) => {
    const k = kennzahlen("f1");
    return { ...k, verbrauch: { ...k.verbrauch, abweichung_l_100km: abw } };
  };
  const zeilen = (...werte) => ({ eintraege: werte.map(([abweichung, gemerkt], i) => ({ tankung_id: `t${i + 1}`, nummer: i + 1, abweichung, gemerkt: !!gemerkt })) });

  it.each(antriebe())("test_p8_%s ohne Werte: Karte nach dem Verbrauch mit Hinweis", async (_n, fahrzeuge, k) => {
    const { el } = await seite({ fahrzeuge, k });
    const i = stelle(el, "Abweichung Bordcomputer");
    expect(i).toBeGreaterThan(0);
    expect(titel(el)[i - 1]).toMatch(/^(Verbrauch|Kraftstoffverbrauch)/);
    expect(text(el)).toContain("Noch keine Bordcomputerwerte zum Vergleichen");
  });

  it("test_p8_Werte mit Vorzeichen und zwei Stellen, gemerkte Teilstücke fehlen, Schnitt darunter", async () => {
    const tankungsliste = zeilen([null], [-0.35], [0.5]);
    tankungsliste.eintraege.push({ tankung_id: "t4", nummer: 4, abweichung: 7.77, gemerkt: true });
    const tankungen = tankungenAntwort([...TANKEN3.tankungen.eintraege, tankungMit(4, 60)]);
    const { el } = await seite({ k: mitSchnitt(-0.2), antworten: { tankungen, tankungsliste } });
    const t = eng(text(el));
    expect(t).toContain("Unter 0 zeigt der Bordcomputer weniger an als berechnet.");
    expect(t).toMatch(/Im Durchschnitt −0,2 L\/100 km/);
    const inhalte = (await tabellenDialoge(el)).map((d) => d.tabellen).join(" ");
    expect(inhalte).toContain("−0,35");
    expect(inhalte).toContain("+0,50");
    expect(inhalte).not.toContain("7,77");
  });

  it("test_p8_ohne Schnitt fehlt der zweite Satz", async () => {
    const { el } = await seite({ k: mitSchnitt(null), antworten: { ...TANKEN3, tankungsliste: zeilen([null], [-0.35], [0.5]) } });
    expect(text(el)).toContain("Unter 0 zeigt");
    // „Im Durchschnitt“ allein steht auch unter „Kraftstoffpreis“; gemeint ist der Satz der Abweichung.
    expect(eng(text(el))).not.toMatch(/Im Durchschnitt [^€]{0,12}L\/100 km/);
  });

  it.each([
    ["beide", -1.2, 0.8, true, true],
    ["nur ab Laden", -1.2, null, true, false],
    ["keine", null, null, false, false],
  ])("test_p8_Elektro, Linien: %s", async (_n, laden, reset, mitLaden, mitReset) => {
    const ladungen = [1, 2].map((n) => ({ id: `l${n}`, fahrzeug_id: "f1", start: `2026-0${n}-10T10:00:00`, km: 1000 * n, wh_gemessen: 20000, betrag_cent: 600, soc_vor: null, soc_nach: null }));
    const ladungsliste = { eintraege: ladungen.map((l) => ({ ladung_id: l.id, abweichung: laden, abweichung_ab_reset: reset })) };
    const { el } = await seite({ fahrzeuge: [benziner(1, ELEKTRISCH)], k: elektroKennzahlen(), antworten: { ladungen: { eintraege: ladungen }, ladungsliste } });
    expect(text(el).includes("ab Laden")).toBe(mitLaden);
    expect(text(el).includes("ab Reset")).toBe(mitReset);
    expect(text(el).includes("Enthält Ladeverluste.")).toBe(mitLaden || mitReset);
  });

  it("test_p8_Elektro, jede Linie nur mit ihren Werten: fehlende bleiben leer statt 0", async () => {
    const ladungen = [1, 2].map((n) => ({ id: `l${n}`, fahrzeug_id: "f1", start: `2026-0${n}-10T10:00:00`, km: 1000 * n, wh_gemessen: 20000, betrag_cent: 600, soc_vor: null, soc_nach: null }));
    const ladungsliste = {
      eintraege: [
        { ladung_id: "l1", abweichung: -1.2, abweichung_ab_reset: null },
        { ladung_id: "l2", abweichung: null, abweichung_ab_reset: 0.8 },
      ],
    };
    const { el } = await seite({ fahrzeuge: [benziner(1, ELEKTRISCH)], k: elektroKennzahlen(), antworten: { ladungen: { eintraege: ladungen }, ladungsliste } });
    const tabelle = (await tabellenDialoge(el)).map((d) => d.tabellen).find((t) => t.includes("ab Reset"));
    expect(eng(tabelle)).toContain("−1,2");
    expect(eng(tabelle)).toContain("+0,8");
    expect(tabelle).toContain("–");
    expect(tabelle).not.toMatch(/NaN|null|undefined|[+−-]0,0/);
  });

  async function diagramm(werte, extra) {
    const d = document.createElement("ccp-diagramm");
    d.sprache = "de";
    d.konfig = {
      art: "linien", titel: "Abweichung", kopf: "Datum", einheit: "L/100 km", stellen: 1,
      punkte: werte.map((w, i) => ({ datum: `2026-0${i + 1}-10`, text: `0${i + 1}`, werte: [w], quelle: "Quelle" })),
      reihen: [{ name: "Abweichung", farbe: "--ccp-akzent" }], quelle: "Quelle", ...extra,
    };
    document.body.appendChild(d);
    await ruhe(3);
    return d;
  }
  const achse = (d) => suche(d, "svg text").map((t) => eng(t.textContent));
  const NULL = /^0(,0+)?( .*)?$/;

  it.each([[[5.1, 5.4]], [[-5.4, -5.1]], [[-5.1, 5.4]]])("test_p8_Nulllinie: 0 liegt im Bereich bei %j", async (werte) => {
    expect(achse(await diagramm(werte, { nulllinie: true })).some((t) => NULL.test(t))).toBe(true);
  });

  it("test_p8_Vorzeichen in Tabelle und Kästchen; ohne die Angaben unverändert", async () => {
    const mit = await diagramm([-5.4, 5.1], { vorzeichen: true });
    suche(mit, "svg")[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await ruhe(3);
    expect(text(suche(mit, "[role=tooltip]")[0])).toContain("−5,4");
    suche(mit, "button").find((b) => b.textContent.trim() === "Als Tabelle").click();
    await ruhe(3);
    expect(text(mit)).toContain("+5,1");
    const ohne = await diagramm([5.1, 5.4]);
    expect(achse(ohne).some((t) => NULL.test(t))).toBe(false);
    expect(text(ohne)).not.toContain("+5");
  });
});

describe("y-Achse „Abweichung Bordcomputer“", () => {
  // Nur die Werteachse: Zahlen; Marken, die zu dritt oder mehr auf einer Höhe stehen, gehören zur x-Achse.
  const ZAHL = /^([+−-]?\d+(?:,(\d+))?)(?: (?:L|kWh)\/100 km)?$/;
  function pruefeAchse(grafik) {
    const texte = suche(grafik, "text");
    const hoehe = (t) => t.getAttribute("y");
    const marken = texte
      .filter((t) => texte.filter((u) => hoehe(u) === hoehe(t)).length < 3)
      .map((t) => eng(t.textContent).match(ZAHL))
      .filter(Boolean)
      .map((m) => ({ text: m[1], wert: Number(m[1].replace("−", "-").replace(",", ".")), stellen: m[2]?.length ?? 0 }))
      .sort((a, b) => a.wert - b.wert);
    const liste = marken.map((m) => m.text).join(" | ");
    expect(marken.length, liste).toBeGreaterThanOrEqual(4);
    expect(marken.length, liste).toBeLessThanOrEqual(6);
    expect(marken.some((m) => m.wert === 0), liste).toBe(true);
    const schritt = marken[1].wert - marken[0].wert;
    expect(schritt, liste).toBeGreaterThan(0);
    for (let i = 1; i < marken.length; i++) expect(marken[i].wert - marken[i - 1].wert, liste).toBeCloseTo(schritt, 8);
    const potenz = Math.floor(Math.log10(schritt) + 1e-9);
    expect([1, 2, 5], liste).toContain(Number((schritt / 10 ** potenz).toFixed(6)));
    for (const m of marken.filter((x) => x.wert !== 0)) expect(m.stellen, liste).toBe(Math.max(0, -potenz));
  }

  it.each([
    [-0.35, 0.5],
    [0.04, 0.09],
    [-0.03, 0.02],
    [-0.9, -0.2],
    [-3.1, 4.2],
    [-12, 18],
    [-4.5, 4.5],
  ])("test_nb_Kraftstoff, Werte von %s bis %s: Stufen 1, 2, 5 mit 0 und 4 bis 6 Marken", async (min, max) => {
    const tankungsliste = { eintraege: [min, max, max].map((abweichung, i) => ({ tankung_id: `t${i + 1}`, nummer: i + 1, abweichung, gemerkt: false })) };
    const { el } = await seite({ antworten: { ...TANKEN3, tankungsliste } });
    const [grafik] = suche(el, "svg").filter((s) => (s.getAttribute("aria-label") ?? "").startsWith("Abweichung Bordcomputer"));
    expect(grafik).toBeDefined();
    pruefeAchse(grafik);
  });

  it("test_nb_alle Abweichungen 0: die 0 ist eine Marke, keine doppelte Beschriftung", async () => {
    const tankungsliste = { eintraege: [1, 2, 3].map((n) => ({ tankung_id: `t${n}`, nummer: n, abweichung: 0, gemerkt: false })) };
    const { el } = await seite({ antworten: { ...TANKEN3, tankungsliste } });
    const [grafik] = suche(el, "svg").filter((s) => (s.getAttribute("aria-label") ?? "").startsWith("Abweichung Bordcomputer"));
    expect(grafik).toBeDefined();
    const texte = suche(grafik, "text");
    const marken = texte
      .filter((t) => texte.filter((u) => u.getAttribute("y") === t.getAttribute("y")).length < 3)
      .map((t) => eng(t.textContent).match(ZAHL))
      .filter(Boolean)
      .map((m) => m[1]);
    expect(marken.filter((m) => Number(m.replace("−", "-").replace(",", ".")) === 0)).toHaveLength(1);
    expect(new Set(marken).size).toBe(marken.length);
    expect(marken.length).toBeGreaterThanOrEqual(2);
    expect(grafik.outerHTML).not.toContain("NaN");
  });

  it("test_nb_Elektro, kleiner Wertebereich", async () => {
    const ladungen = [1, 2].map((n) => ({ id: `l${n}`, fahrzeug_id: "f1", start: `2026-0${n}-10T10:00:00`, km: 1000 * n, wh_gemessen: 20000, betrag_cent: 600, soc_vor: null, soc_nach: null }));
    const ladungsliste = { eintraege: [{ ladung_id: "l1", abweichung: -0.3, abweichung_ab_reset: null }, { ladung_id: "l2", abweichung: 0.7, abweichung_ab_reset: 0.2 }] };
    const { el } = await seite({ fahrzeuge: [benziner(1, ELEKTRISCH)], k: elektroKennzahlen(), antworten: { ladungen: { eintraege: ladungen }, ladungsliste } });
    const [grafik] = suche(el, "svg").filter((s) => (s.getAttribute("aria-label") ?? "").startsWith("Abweichung Bordcomputer"));
    expect(grafik).toBeDefined();
    pruefeAchse(grafik);
  });
});

describe("Alle Jahre und Gesamtbetrag im Jahresdiagramm", () => {
  const kaestchen = async (el) => {
    const texte = [];
    for (const d of suche(el, '[role="img"][tabindex="0"]')) {
      d.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }));
      await ruhe(3);
      texte.push(eng(suche(el, '[role="tooltip"]').map((t) => t.textContent).join(" ")));
      d.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
      await ruhe(3);
    }
    return texte;
  };

  it.each([[1, true], [5, false], [10, true], [25, true], [25, false]])("test_p9_%i Jahre (schmal=%s): alle in Tabelle und Überblick", async (n, narrow) => {
    const eintraege = jahreswerte(n, { gesamt_cent: 999900 });
    const { el } = await seite({ narrow, antworten: { kalenderjahre: { eintraege } } });
    const jahre = eintraege.map((e) => String(e.jahr));
    const tabellen = [...suche(el, "table").map((t) => t.textContent), ...(await tabellenDialoge(el)).map((d) => d.tabellen)].filter((t) => t.includes("999") || t.includes("9.999"));
    expect(tabellen.length).toBeGreaterThanOrEqual(2);
    for (const t of tabellen) for (const j of jahre) expect(t).toContain(j);
    expect(suche(el, "svg text").map((t) => t.textContent.trim()).some((t) => t === "2026" || t === "26")).toBe(true);
    const saeulen = (await kaestchen(el)).filter((t) => t.includes("Gesamt"));
    expect(saeulen).toHaveLength(1);
    expect(saeulen[0]).toContain(jahre[0]);
    expect(saeulen[0]).toMatch(/Gesamt: 9\.999(,00)? €$/);
  });

  it("test_p9_Säulen ohne Angabe „gesamt“: Zeile „Gesamt“ ist die Summe der Werte", async () => {
    const d = document.createElement("ccp-diagramm");
    d.sprache = "de";
    d.konfig = {
      art: "saeulen", titel: "Kosten", kopf: "Jahr", einheit: "€", stellen: 0,
      punkte: [{ datum: "2025-01-01", text: "2025", werte: [1200, 345], quelle: "Quelle" }],
      reihen: [{ name: "Tanken", farbe: "--ccp-akzent" }, { name: "Werkstatt", farbe: "--ccp-leise" }],
      quelle: "Quelle",
    };
    document.body.appendChild(d);
    await ruhe(3);
    const [kasten] = await kaestchen(d);
    expect(kasten).toMatch(/Gesamt: 1\.545 €$/);
  });

  it("test_p9_Einnahmen als eigene Zeile mit Minus in Kästchen und Tabelle, die Säule zeigt nur die Kosten", async () => {
    const jahre = (einnahme) => {
      const eintraege = jahreswerte(2, { gesamt_cent: 455000 });
      if (einnahme) {
        eintraege.forEach((e, i) => {
          e.kategorien = { ...e.kategorien, einnahme: { ...e.kategorien.tanken, angerechnet_cent: i === 0 ? -25000 : 0 } };
        });
      }
      return eintraege;
    };
    const zeigen = async (einnahme) => {
      const { el } = await seite({ antworten: { kalenderjahre: { eintraege: jahre(einnahme) } } });
      const grafik = suche(el, '[role="img"][tabindex="0"]').at(-1);
      const saeulen = [...grafik.querySelectorAll("rect"), ...suche(grafik, "rect")].map((r) => `${r.getAttribute("y")}/${r.getAttribute("height")}`);
      return { el, saeulen };
    };
    const ohne = await zeigen(false);
    const leer = (await kaestchen(ohne.el)).filter((t) => t.includes("Gesamt"));
    expect(leer).toHaveLength(1);
    expect(leer[0]).not.toContain("Einnahme");
    aufraeumen();
    const mit = await zeigen(true);
    expect(ohne.saeulen.length).toBeGreaterThan(0);
    expect(mit.saeulen).toEqual(ohne.saeulen);
    const saeulen = (await kaestchen(mit.el)).filter((t) => t.includes("Gesamt"));
    expect(saeulen).toHaveLength(1);
    expect(saeulen[0]).toMatch(/Einnahmen?\D*[−-]250/);
    expect(saeulen[0]).toContain("Gesamt: 4.550");
    const tabelle = (await tabellenDialoge(mit.el)).map((d) => d.tabellen).find((t) => t.includes("Einnahme"));
    expect(eng(tabelle)).toMatch(/[−-]250/);
    expect(eng(tabelle)).not.toMatch(/[−-]0(,00)? €/);
  });
});

describe("Umschalter Kalenderjahr und Besitzjahr", () => {
  const heute = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const besitzjahre = () => {
    const [a, b] = jahreswerte(2);
    return { eintraege: [{ ...a, jahr: 1, von: "2024-12-15", bis: "2025-12-14" }, { ...b, jahr: 2, von: "2025-12-15", bis: heute }] };
  };
  const ueberblick = (el) => eng(suche(el, "table").find((t) => t.textContent.includes("Gefahren"))?.textContent ?? "");
  const waehlen = async (el, name) => {
    knopf(el, name).click();
    await ruhe(10);
  };

  it.each([false, true])("test_p11_Umschalten, einmal geladen (schmal=%s)", async (narrow) => {
    const { el, aufrufe } = await seite({ narrow, antworten: { besitzjahre: besitzjahre() } });
    expect(knopf(el, "Kalenderjahr").getAttribute("aria-pressed")).toBe("true");
    expect(aufrufeVon(aufrufe, "besitzjahre")).toHaveLength(0);
    await waehlen(el, "Besitzjahr");
    for (const teil of ["1. Jahr", "15.12.24 bis 14.12.25", "15.12.25 bis heute"]) expect(ueberblick(el)).toContain(teil);
    const [zweites, erstes] = jahresZeilen(jahresTabelle(el));
    expect(zweites).toMatch(/^2\. Jahr\s*15\.12\.25 bis heute$/);
    expect(erstes).toMatch(/^1\. Jahr\s*15\.12\.24 bis 14\.12\.25$/);
    await waehlen(el, "Kalenderjahr");
    expect(ueberblick(el)).not.toContain("1. Jahr");
    await waehlen(el, "Besitzjahr");
    expect(aufrufeVon(aufrufe, "besitzjahre")).toMatchObject([{ fahrzeug_id: "f1" }]);
  });

  it("test_p11_die Wahl gilt für das nächste Fahrzeug", async () => {
    const { el, aufrufe } = await seite({ fahrzeuge: [benziner(1), benziner(2)], antworten: { besitzjahre: besitzjahre() } });
    await waehlen(el, "Besitzjahr");
    setzeRoute(el, "/fahrzeuge/f2");
    await ruhe(12);
    expect(knopf(el, "Besitzjahr").getAttribute("aria-pressed")).toBe("true");
    expect(aufrufeVon(aufrufe, "besitzjahre").map((a) => a.fahrzeug_id)).toEqual(["f1", "f2"]);
  });

  it("test_p11_während des Ladens „Lädt …“, ein Fehler bleibt in der Karte", async () => {
    const offen = aufschiebbar();
    const { el } = await seite({ antworten: { besitzjahre: () => offen.versprechen } });
    await waehlen(el, "Besitzjahr");
    expect(text(el)).toContain("Lädt …");
    offen.aufloesen({ eintraege: besitzjahre().eintraege });
    await ruhe(10);
    expect(text(el)).not.toContain("Lädt …");
    aufraeumen();
    const fehler = await seite({ antworten: { besitzjahre: wirfFehler("nicht_bereit", "x") } });
    await waehlen(fehler.el, "Besitzjahr");
    expect(stelle(fehler.el, "Jahre im Überblick")).toBeGreaterThanOrEqual(0);
    expect(stelle(fehler.el, "Kosten je Kalenderjahr")).toBeGreaterThanOrEqual(0);
    expect(suche(fehler.el, '[role="alert"]').map((e) => e.textContent.trim()).join("")).not.toBe("");
  });
});

describe("Dialog „Wertverlauf“: wie es weitergeht", () => {
  it.each([
    ["2026-10-01", "Danach rechnet die App mit dem Verlust seit 01.10.2026 weiter."],
    [null, "Danach bleibt der Wert gleich."],
  ])("test_p13_rate_seit %s", async (rate_seit, satz) => {
    const k = kennzahlen("f1");
    k.kosten = { ...k.kosten, wertverlust: { ...k.kosten.wertverlust, rate_seit } };
    const { el } = await seite({ k, antworten: { restwerte: { eintraege: [restwert(1, "2026-10-01", 1900000)] } } });
    knopf(el, "Details").click();
    await ruhe(8);
    expect(eng(text(suche(el, "ccp-dialog")[0]))).toContain(satz);
  });
});

describe("Checkheft und Excel-Bericht in der Detailansicht", () => {
  const URL_BERICHT = "/api/car_cost_pilot/excel?sig=erfunden";
  const fertig = { url: URL_BERICHT, gueltig_bis: "2026-12-30T12:00:00Z" };
  let downloads;
  beforeEach(() => {
    downloads = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
      downloads.push(this.getAttribute("href"));
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const checkheftLink = (el) => suche(el, "a").find((a) => a.textContent.trim() === "Checkheft");
  const bericht = (el) => suche(el, "button").find((b) => ["Excel-Bericht", "Wird erstellt …"].includes(b.textContent.trim()));
  const oeffnenMit = (excel_vorbereiten, rest = {}) =>
    detail({ ...rest, antworten: { ...antwortenDetail({}), auswahllisten: AUSWAHL, excel_vorbereiten, ...rest.antworten } });

  it.each([
    ["admin", true, true],
    ["erfassen", false, false],
    ["finanz", true, false],
    ["beides", true, false],
  ])("test_p8_Profil %s: Checkheft, Excel-Bericht und Bearbeiten", async (profil, excel, bearbeiten) => {
    const { el } = await oeffnenMit(fertig, { rechte: RECHTE[profil] });
    expect(checkheftLink(el).getAttribute("href")).toBe("/car_cost_pilot/checkheft/f1");
    expect(Boolean(bericht(el))).toBe(excel);
    expect(kopfLinks(el).includes("Bearbeiten")).toBe(bearbeiten);
  });

  it("test_p8_ohne Kennzahlen kein Excel-Bericht, das Checkheft bleibt", async () => {
    const { el } = await oeffnenMit(fertig, { antworten: { kennzahlen: wirfFehler("nicht_bereit", "x") } });
    expect(checkheftLink(el)).toBeTruthy();
    expect(bericht(el)).toBeUndefined();
  });

  it("test_p8_Doppelklick sendet genau einen Befehl und lädt genau eine Datei", async () => {
    const offen = aufschiebbar();
    const { el, aufrufe } = await oeffnenMit(() => offen.versprechen);
    const knopfBericht = bericht(el);
    knopfBericht.click();
    knopfBericht.click();
    await ruhe(6);
    expect(bericht(el).textContent.trim()).toBe("Wird erstellt …");
    expect(bericht(el).disabled).toBe(true);
    offen.aufloesen(fertig);
    await ruhe(8);
    const gesendet = aufrufeVon(aufrufe, "excel_vorbereiten");
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0].fahrzeug_id).toBe("f1");
    expect(Object.keys(gesendet[0].texte).sort()).toEqual([...SCHLUESSEL].sort());
    expect(downloads).toEqual([URL_BERICHT]);
    expect(bericht(el).disabled).toBe(false);
  });

  it("test_p8_Fehler wird gemeldet, danach wieder bedienbar", async () => {
    const { el } = await oeffnenMit(wirfFehler("sicherung_laeuft", "x"));
    bericht(el).click();
    await ruhe(8);
    expect(downloads).toEqual([]);
    expect(suche(el, '[role="alert"]').map((e) => e.textContent.trim()).join(" ")).not.toBe("");
    expect(bericht(el).textContent.trim()).toBe("Excel-Bericht");
    expect(bericht(el).disabled).toBe(false);
  });

  it.each([
    ["de", "Tuning/Nachrüstung"],
    ["en", "Tuning/Retrofits"],
  ])("test_am04_Excel-Bericht und Oberfläche in %s nennen die Kategorie „%s“", (sprache, name) => {
    const t = texte(sprache);
    expect(excelTexte(t, AUSWAHL.kategorien).kat_tuning).toBe(name);
    expect(t.kat.tuning).toBe(name);
  });

  it.each(["de", "en"])("test_p8_Überschriften in %s: Schlüssel wie im Server, Längen und Blattnamen nach A4", (sprache) => {
    for (const kategorien of [AUSWAHL.kategorien, AUSWAHL.kategorien.map((k) => ({ ...k, name: "x".repeat(200) }))]) {
      const t = excelTexte(texte(sprache), kategorien);
      expect(Object.keys(t).sort()).toEqual([...SCHLUESSEL].sort());
      const falsch = Object.entries(t).filter(([, w]) => typeof w !== "string" || w.length < 1 || w.length > 60);
      expect(falsch).toEqual([]);
      const blaetter = Object.keys(t).filter((k) => k.startsWith("blatt_")).map((k) => t[k]);
      for (const name of blaetter) expect(name).toMatch(/^(?!')[^\[\]:*?\/\\]{1,31}(?<!')$/);
      expect(new Set(blaetter.map((n) => n.toLowerCase())).size).toBe(blaetter.length);
    }
  });
});

import { JAHRE_AN, jahre } from "./hilfen-jahre.js";

describe("Fenster „Kosten“ und „Energie“: Suche und Jahresgruppen", () => {
  const offen = async (name, antworten) => {
    const { el } = await detail({ fahrzeuge: [benziner(1)], antworten });
    kopfKnopf(el, name).click();
    await ruhe(12);
    return { el, fenster: suche(el, "ccp-dialog")[0] };
  };
  const KOSTEN = () => kostenAntwort([posten(1, { bezeichnung: "Zielposten" }), posten(2, { bezeichnung: "Gegenprobe" })]);

  it("test_p1_Suche im Fenster „Kosten“ der Fahrzeugansicht", async () => {
    const { fenster } = await offen("Kosten", { kostenposten: KOSTEN() });
    const feldSuche = suche(fenster, "input").find((i) => i.getAttribute("aria-label") === "Suche");
    feldSuche.value = "zielp";
    feldSuche.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await ruhe(8);
    expect(text(fenster)).toContain("Zielposten");
    expect(text(fenster)).not.toContain("Gegenprobe");
  });

  it.each([
    ["Kosten", { kostenposten: KOSTEN() }],
    ["Energie", { tankungen: tankungenAntwort([tankungMit(1, 1)]) }],
  ])("test_p2_Jahresbalken im Fenster „%s“ der Fahrzeugansicht", async (name, antworten) => {
    const { fenster } = await offen(name, { ...JAHRE_AN, ...antworten });
    expect(jahre(fenster)).toHaveLength(1);
  });
});

describe("Wertverlauf: Vergleichspunkt bei Schätzung von heute", () => {
  it("test_p4_liegt der letzte Messpunkt heute, nennt der Dialog trotzdem das Datum des Vergleichspunkts", async () => {
    const k = kennzahlen("f1");
    k.kosten = { ...k.kosten, wertverlust: { ...k.kosten.wertverlust, rate_seit: "2025-05-04" } };
    const { el } = await seite({ k, antworten: { restwerte: { eintraege: [restwert(1, "2026-12-15", 1500000)] } } });
    knopf(el, "Details").click();
    await ruhe(8);
    expect(eng(text(suche(el, "ccp-dialog")[0]))).toContain("Danach rechnet die App mit dem Verlust seit 04.05.2025 weiter.");
  });
});

describe("Diagramme nehmen den Tag der Zeitzone von Home Assistant", () => {
  const hass = (zone) => ({ config: { time_zone: zone } });
  const tank = (nr, zeitpunkt, extra = {}) => tankungMit(nr, 1, { zeitpunkt, ...extra });
  const lade = (nr, start, extra = {}) => ({
    id: `l${nr}`, fahrzeug_id: "f1", start, km: 1000 * nr, wh_gemessen: 20000, betrag_cent: 900, cent_je_kwh: 45,
    soc_vor: null, soc_nach: null, erstellt_von: "u1", tags: [], ...extra,
  });
  const inTabellen = async (el) => (await tabellenDialoge(el)).map((t) => t.tabellen).join(" ");
  const anzahl = (s, teil) => s.split(teil).length - 1;
  const segment = { start_id: "t1", ende_id: "t2", l_100km: 6.5, anzeige: null, ausgeschlossen: null };

  it.each([
    ["Europe/Berlin", "23:30", ["2026-01-10T23:30:00+00:00", "2026-02-01T23:30:00+00:00"], "02.02.2026", "01.02.2026"],
    ["America/New_York", "02:00", ["2026-01-10T12:00:00+00:00", "2026-02-02T02:00:00+00:00"], "01.02.2026", "02.02.2026"],
  ])("test_p6_Benzin in %s (%s UTC): Preis, Verbrauch und Abweichung", async (zone, _z, zeiten, tag, falsch) => {
    const { el } = await detail({
      hass: hass(zone),
      k: kennzahlen("f1", { verbrauch: { segmente: [segment], real_l_100km: 6.5, anzeige_l_100km: null, preis_je_liter_cent: 170 } }),
      antworten: {
        tankungen: tankungenAntwort(zeiten.map((z, i) => tank(i + 1, z))),
        tankungsliste: { eintraege: [{ tankung_id: "t2", nummer: 1, abweichung: 0.4, gemerkt: false }] },
      },
    });
    const tabellen = await inTabellen(el);
    expect(anzahl(tabellen, tag)).toBeGreaterThanOrEqual(3);
    expect(tabellen).not.toContain(falsch);
  });

  it("test_p6_Strom: Preis, Verbrauch und Abweichung", async () => {
    const { el } = await detail({
      hass: hass("Europe/Berlin"),
      fahrzeuge: [benziner(1, ELEKTRISCH)],
      k: elektroKennzahlen({ segmente: [{ start_id: "l1", ende_id: "l2", km: 200, wh: 36000, kwh_100km: 18, ausgeschlossen: null }] }),
      antworten: {
        ladungen: { eintraege: [lade(1, "2026-01-10T23:30:00+00:00"), lade(2, "2026-02-01T23:30:00+00:00")] },
        ladungsliste: { eintraege: [{ ladung_id: "l2", abweichung: 0.4, abweichung_ab_reset: 0.4 }] },
      },
    });
    const tabellen = await inTabellen(el);
    expect(anzahl(tabellen, "02.02.2026")).toBeGreaterThanOrEqual(3);
    expect(tabellen).not.toContain("01.02.2026");
  });

  it.each([
    ["tankung_vor_referenz", "Tankung vom 02.02.2026"],
    ["segment_km_ungueltig", "Tankung vom 02.02.2026"],
    ["ladung_km_ungueltig", "Ladung vom 02.02.2026"],
  ])("test_p6_Hinweis %s nennt den Tag wie die Liste", async (code, erwartet) => {
    const strom = code.startsWith("ladung");
    const extra = { hinweise: [{ code, bezug_id: strom ? "l1" : "t1" }] };
    const { el } = await detail({
      hass: hass("Europe/Berlin"),
      fahrzeuge: [benziner(1, strom ? ELEKTRISCH : {})],
      k: strom ? elektroKennzahlen({}, extra) : kennzahlen("f1", extra),
      antworten: strom
        ? { ladungen: { eintraege: [lade(1, "2026-02-01T23:30:00+00:00")] } }
        : { tankungen: tankungenAntwort([tank(1, "2026-02-01T23:30:00+00:00")]) },
    });
    expect(eng(text(el))).toContain(erwartet);
  });

  it("test_p6_zwei Tankungen am selben Tag stehen in der Reihenfolge ihrer Uhrzeit", async () => {
    const { el } = await detail({
      hass: hass("Europe/Berlin"),
      antworten: {
        tankungen: tankungenAntwort([
          tank(2, "2026-02-01T22:40:00+00:00", { betrag_cent: 8000, menge_ml: 40000 }),
          tank(1, "2026-02-01T22:10:00+00:00", { betrag_cent: 4000, menge_ml: 40000 }),
        ]),
      },
    });
    const tabellen = await inTabellen(el);
    expect(tabellen).toContain("1,000");
    expect(tabellen.indexOf("1,000")).toBeLessThan(tabellen.indexOf("2,000"));
  });
});

describe("Kopfkarte: Energiebedarf und Kilometer seit Übernahme", () => {
  const glatt = (el) => text(el).replace(/\s+/g, " ");
  const kopf = async ({ fz = {}, besitzExtra = {}, jahre = {}, k, antworten = {} } = {}) => {
    const r = await detail({
      fahrzeuge: [benziner(1, fz, besitzExtra)],
      k,
      antworten: { kalenderjahre: { eintraege: jahreswerte(2, jahre) }, ...antworten },
    });
    await ruhe(10);
    return r.el;
  };
  const STROM = { liter_ml: 0, geladen_wh: 1566000 };

  it.each([
    ["Benzin", {}, { liter_ml: 617000 }, undefined, [/1\.234 L getankt/], [/geladen/]],
    ["Erdgas", { kraftstoffart: "cng" }, { liter_ml: 617000 }, undefined, [/1\.234 kg getankt/], [/1\.234 L/]],
    ["Elektro", ELEKTRISCH, STROM, () => elektroKennzahlen(), [/3\.132 kWh geladen/], [/getankt/]],
    ["Plug-in-Hybrid", HYBRID, { liter_ml: 617000, geladen_wh: 1566000 }, () => hybridKennzahlen(), [/1\.234 L getankt/, /3\.132 kWh geladen/], [/Kraftstoffverbrauch\s*\d/]],
  ])("test_p5_%s: Energiebedarf mit Gesamtmenge seit Übernahme", async (_n, fz, jahre, k, da, fehlt) => {
    const el = await kopf({ fz, jahre, k: k?.() });
    expect(glatt(el)).toContain("Energiebedarf");
    for (const muster of da) expect(glatt(el)).toMatch(muster);
    for (const muster of fehlt) expect(glatt(el)).not.toMatch(muster);
  });

  it("test_p5_ein Jahr ohne Mengenangabe zählt nicht mit", async () => {
    const eintraege = jahreswerte(2, { liter_ml: 617000 }).map((j, i) => (i ? { ...j, liter_ml: null } : j));
    const el = await kopf({ antworten: { kalenderjahre: { eintraege } } });
    expect(glatt(el)).toContain("617 L getankt");
  });

  it("test_p5_Menge ohne Verbrauch: groß steht ein Strich", async () => {
    const el = await kopf({ fz: ELEKTRISCH, jahre: STROM, k: elektroKennzahlen({ real_kwh_100km: null }) });
    expect(glatt(el)).toMatch(/Energiebedarf ?–/);
    expect(glatt(el)).toContain("3.132 kWh geladen");
  });

  it.each([
    ["Fehler", () => wirfFehler("unbekannt", "x")],
    ["ausstehende Antwort", () => () => aufschiebbar().versprechen],
  ])("test_p5_%s bei den Kalenderjahren: nur die Mengenzeile fehlt", async (_n, antwort) => {
    const el = await kopf({ antworten: { kalenderjahre: antwort() } });
    expect(glatt(el)).toContain("Energiebedarf");
    expect(glatt(el)).toContain("6,60");
    expect(glatt(el)).not.toContain("getankt");
  });

  it.each([
    [0, false],
    [19, false],
    [20, true],
  ])("test_p5_km bei Übernahme %i: „km seit Übernahme“ vorhanden = %s", async (km_beginn, da) => {
    const el = await kopf({ besitzExtra: { km_beginn } });
    expect(glatt(el).includes("km seit Übernahme")).toBe(da);
  });
});

// ------------------------------------------------------------------ Kostenverteilung mit Unterarten (AP12a P7)
const anteilKat = (cent) => ({ gezahlt_cent: cent, angerechnet_cent: cent });
const artenVon = (werte) => Object.fromEntries(Object.entries(werte).map(([name, cent]) => [name, anteilKat(cent)]));

/** Gesamtausgaben 10.000 €, 20.000 km; Versicherung und Wartung mit benannten Unterarten, Pflege nur „ohne Unterart“. */
function verteilung({ versicherung = { "": 60000, Assistance: 40000, Zusatzschutz: 100000 }, kosten = {}, km = {} } = {}) {
  const basis = kennzahlen();
  return kennzahlen("f1", {
    km: { ...basis.km, ...km },
    kosten: {
      ...basis.kosten,
      kategorien: artenVon({ tanken: 250000, versicherung: 200000, wartung: 100000, pflege: 50000, einnahme: -50000 }),
      unterarten: {
        versicherung: artenVon(versicherung),
        wartung: artenVon({ Inspektion: 70000, Reifen: 30000 }),
        pflege: artenVon({ "": 50000 }),
        einnahme: artenVon({ "": -50000 }),
      },
      wertverlust: { ...basis.kosten.wertverlust, wertverlust_cent: 400000 },
      unterhalt_cent: 600000,
      unterhalt_ohne_wertverlust_cent: 600000,
      energie_cent: 250000,
      gesamt_cent: 1000000,
      gesamt_ohne_wertverlust_cent: 600000,
      je_km: { gesamt: 50, gesamt_ohne_wertverlust: 30 },
      ...kosten,
    },
  });
}

describe("Kostenverteilung: Unterarten (P7)", () => {
  const AUFKLAPPBAR = ["Versicherung", "Wartung"];
  const schalterVon = (el, name) => suche(el, "button[aria-expanded]").find((b) => text(b).includes(name));
  const zustaende = (el) => AUFKLAPPBAR.map((n) => schalterVon(el, n).getAttribute("aria-expanded"));
  /** Die kleinste Listenzeile mit diesem Wortlaut. */
  const zeileMit = (el, name) =>
    suche(el, "li")
      .filter((li) => text(li).includes(name))
      .sort((a, b) => text(a).length - text(b).length)[0];
  const balken = (e) => alleElemente(e).find((x) => x.style?.width);
  const breite = (e) => parseFloat(balken(e).style.width);
  const anteil = (e) => Number(/(\d+(?:,\d+)?)\s*%/.exec(text(e))[1].replace(",", "."));
  const klick = async (ziel) => {
    ziel.click();
    await ruhe(6);
  };
  const offen = async (opts = {}) => {
    const r = await detail({ k: verteilung(), ...opts });
    await ruhe(8);
    return r;
  };

  it("test_p7_am Anfang zu; Schaltfläche nur bei benannten Unterarten, ganze Zeile, per Tastatur erreichbar", async () => {
    const { el } = await offen();
    expect(zustaende(el)).toEqual(["false", "false"]);
    for (const name of ["Kraftstoff", "Pflege", "Wertverlust", "Einnahme"]) {
      expect(suche(el, "li button[aria-expanded]").filter((b) => text(b).includes(name)), name).toEqual([]);
    }
    for (const name of AUFKLAPPBAR) {
      const b = schalterVon(el, name);
      expect(b.localName).toBe("button");
      expect(b.getAttribute("tabindex")).not.toBe("-1");
    }
    for (const teil of ["Zusatzschutz", "Assistance", "Ohne Unterart", "Inspektion"]) expect(text(el)).not.toContain(teil);
  });

  it("test_p7_Aufklappen und Zuklappen einer Kategorie", async () => {
    const { el } = await offen();
    await klick(schalterVon(el, "Versicherung"));
    expect(zustaende(el)).toEqual(["true", "false"]);
    expect(text(el)).toContain("Zusatzschutz");
    expect(text(el)).not.toContain("Inspektion");
    await klick(schalterVon(el, "Versicherung"));
    expect(zustaende(el)).toEqual(["false", "false"]);
    expect(text(el)).not.toContain("Zusatzschutz");
  });

  it("test_p7_„Alle aufklappen“ und „Alle zuklappen“", async () => {
    const { el } = await offen();
    await klick(knopf(el, "Alle aufklappen"));
    expect(zustaende(el)).toEqual(["true", "true"]);
    for (const teil of ["Zusatzschutz", "Inspektion", "Reifen"]) expect(text(el)).toContain(teil);
    await klick(knopf(el, "Alle zuklappen"));
    expect(zustaende(el)).toEqual(["false", "false"]);
    expect(knopf(el, "Alle aufklappen")).toBeTruthy();
  });

  it("test_p7_Reihenfolge nach Betrag, „Ohne Unterart“ zuletzt; Anteile an den Gesamtausgaben; Balken im selben Maßstab", async () => {
    const { el } = await offen();
    const zeileVon = (name) => schalterVon(el, name).closest("li");
    const versicherung = breite(zeileVon("Versicherung"));
    const wartung = breite(zeileVon("Wartung"));
    expect(versicherung / wartung).toBeCloseTo(2, 1);
    await klick(schalterVon(el, "Versicherung"));
    const t = text(el);
    const stellen = ["Zusatzschutz", "Assistance", "Ohne Unterart"].map((n) => t.indexOf(n));
    expect(stellen.every((s) => s >= 0)).toBe(true);
    expect([...stellen].sort((a, b) => a - b)).toEqual(stellen);
    for (const [name, prozent, teil] of [["Zusatzschutz", 10, 0.5], ["Assistance", 4, 0.2], ["Ohne Unterart", 6, 0.3]]) {
      const zeile = zeileMit(el, name);
      expect(anteil(zeile), name).toBe(prozent);
      expect(breite(zeile) / versicherung, name).toBeCloseTo(teil, 1);
    }
  });

  it("test_p7_„Je km | Gesamt“ wirkt auf die Unterarten, der Zustand bleibt dabei erhalten", async () => {
    const { el } = await offen();
    await klick(schalterVon(el, "Versicherung"));
    await klick(knopf(el, "Gesamt"));
    expect(text(zeileMit(el, "Zusatzschutz"))).toMatch(/1\.000(,00)?\s*€/);
    expect(text(zeileMit(el, "Ohne Unterart"))).toMatch(/600(,00)?\s*€/);
    await klick(knopf(el, "Je km"));
    expect(text(zeileMit(el, "Zusatzschutz"))).toMatch(/(^|[^\d.,])5,0/);
    expect(text(zeileMit(el, "Zusatzschutz"))).not.toMatch(/1\.000(,00)?\s*€/);
    await klick(knopf(el, "Ohne Wertverlust"));
    expect(zustaende(el)).toEqual(["true", "false"]);
  });

  it("test_p7_negative Unterart ohne Balken und Anteil", async () => {
    const { el } = await offen({ k: verteilung({ versicherung: { Zusatzschutz: 220000, Gutschrift: -20000 } }) });
    await klick(schalterVon(el, "Versicherung"));
    const zeile = zeileMit(el, "Gutschrift");
    expect(balken(zeile)).toBeUndefined();
    expect(text(zeile)).not.toContain("%");
    expect(balken(zeileMit(el, "Zusatzschutz"))).toBeTruthy();
  });

  it("test_p7_ohne Strecke lässt sich aufklappen, ohne unsinnige Zahlen", async () => {
    const k = verteilung({ km: { gefahren: 0 }, kosten: { je_km: { gesamt: null, gesamt_ohne_wertverlust: null } } });
    const { el } = await offen({ k });
    await klick(schalterVon(el, "Versicherung"));
    expect(text(el)).toContain("Zusatzschutz");
    expect(text(el)).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("test_p7_Name einer Unterart erscheint als Text", async () => {
    const { el } = await offen({ k: verteilung({ versicherung: { "<b>fett</b>": 200000 } }) });
    await klick(schalterVon(el, "Versicherung"));
    expect(text(el)).toContain("<b>fett</b>");
    expect(suche(el, "b").filter((b) => b.textContent === "fett")).toEqual([]);
  });

  it.each([
    ["anderes Fahrzeug", ["fahrzeuge/f2"]],
    ["Verlassen der Ansicht", ["fahrzeuge", "fahrzeuge/f1"]],
  ])("test_p7_%s: wieder alles zugeklappt", async (_n, wege) => {
    const { el } = await offen({ fahrzeuge: [benziner(1), benziner(2, { name: "Zweitwagen" })] });
    await klick(knopf(el, "Alle aufklappen"));
    for (const weg of wege) {
      setzeRoute(el, `/${weg}`);
      await ruhe(12);
    }
    expect(zustaende(el)).toEqual(["false", "false"]);
    expect(text(el)).not.toContain("Zusatzschutz");
  });
});

// ------------------------------------------------------------------ Durchschnittlicher Energiepreis (AP12a P11)
describe("Durchschnittlicher Energiepreis (P11)", () => {
  const mitPreis = (k, liter, kwh) => ({
    ...k,
    verbrauch: { ...k.verbrauch, preis_je_liter_cent: liter },
    ...(k.strom ? { strom: { ...k.strom, preis_je_kwh_cent: kwh } } : {}),
  });
  const seiteMit = async (kraftstoff, k, hass) => {
    const r = await detail({
      fahrzeuge: [benziner(1, kraftstoff)],
      k,
      antworten: TANKEN3,
      ...(hass ? { hass: { ...hass, config: { time_zone: "Europe/Berlin" } } } : {}),
    });
    await ruhe(10);
    return eng(text(r.el));
  };

  it.each([
    ["Benzin", {}, () => mitPreis(kennzahlen(), 174.2), [["Kraftstoffpreis", "1,742 €/L"]]],
    ["Erdgas", { kraftstoffart: "cng" }, () => mitPreis(kennzahlen(), 117.9), [["Kraftstoffpreis", "1,179 €/kg"]]],
    ["Elektro", ELEKTRISCH, () => mitPreis(elektroKennzahlen(), null, 31.2), [["Strompreis", "0,312 €/kWh"]]],
    ["Elektro, Ladungen zu 0 €", ELEKTRISCH, () => mitPreis(elektroKennzahlen(), null, 0), [["Strompreis", "0,000 €/kWh"]]],
    ["Plug-in-Hybrid", HYBRID, () => mitPreis(hybridKennzahlen(), 174.2, 31.2), [["Kraftstoffpreis", "1,742 €/L"], ["Strompreis", "0,312 €/kWh"]]],
  ])("test_p11_%s: Satz unter dem Preis", async (_n, fz, k, soll) => {
    const t = await seiteMit(fz, k());
    for (const [titel, wert] of soll) {
      expect(t).toContain(`Im Durchschnitt ${wert}`);
      expect(t.indexOf(`Im Durchschnitt ${wert}`)).toBeGreaterThan(t.indexOf(titel));
    }
    expect(t.match(/Im Durchschnitt [\d,]+ €/g)).toHaveLength(soll.length);
  });

  it.each([
    ["Benzin", {}, () => mitPreis(kennzahlen(), null)],
    ["Elektro", ELEKTRISCH, () => mitPreis(elektroKennzahlen(), null, null)],
    ["Plug-in-Hybrid", HYBRID, () => mitPreis(hybridKennzahlen(), null, null)],
  ])("test_p11_%s ohne Werte: kein Satz", async (_n, fz, k) => {
    expect(await seiteMit(fz, k())).not.toMatch(/Im Durchschnitt [\d,]+ €/);
  });

  it("test_p11_englisch: Wert mit Dezimalpunkt und ohne deutschen Wortlaut", async () => {
    const t = await seiteMit(HYBRID, mitPreis(hybridKennzahlen(), 174.2, 31.2), { language: "en" });
    expect(t).toMatch(/1\.742 ?€\/L/);
    expect(t).toMatch(/0\.312 ?€\/kWh/);
    expect(t).not.toContain("Im Durchschnitt");
  });
});
