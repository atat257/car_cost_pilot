// AB-53: Ladevorgang erfassen. Alle Daten sind erfunden. Die Ansicht wird über ihre Adresse
// erreicht, Felder über ihre Beschriftung, Schaltflächen über ihren Text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aufraeumen, aufrufeVon, aufschiebbar, RECHTE, ruhe, suche, text, wirfFehler, wirfOhneCode, energieEintrag } from "./hilfen.js";
import { benziner, feld, knopf, schalter, setze, uhr, uhrZurueck, tiefsterFokus, umschalten, ungueltig } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";
import { ELEKTRISCH, HYBRID } from "./hilfen-fahrzeuge.js";

beforeEach(() => {
  vorbereiten();
  uhr();
});
afterEach(() => {
  uhrZurueck();
  aufraeumen();
});

const HYBRID_OHNE_STECKER = { antrieb: "hev", kraftstoffart: "benzin", akku_netto_wh: null };
const FELDER = ["Menge", "Gesamtpreis", "Ladeart", "Datum", "Kilometerstand", "Kommentar"];

async function erfassen(fahrzeug, antworten = {}) {
  const r = await rahmen({
    route: adr("tanken"),
    rechte: RECHTE.erfassen,
    fahrzeuge: [fahrzeug],
    antworten,
    warteAuf: "Testwagen 1",
  });
  await ruhe(10);
  return r;
}

async function ladevorgangWaehlen(el) {
  knopf(el, "Ladevorgang").click();
  await ruhe(10);
}

async function fuellen(el) {
  setze(el, "Menge", "30,125");
  setze(el, "Gesamtpreis", "12,34");
  setze(el, "Kilometerstand", "12500");
  setze(el, "Kommentar", "Wallbox");
  await ruhe(4);
}

const speichernKnopf = (el) => knopf(el, "Ladevorgang speichern") ?? knopf(el, "Speichern");

describe("Bordcomputer im Ladeformular", () => {
  const vollgeladen = async (el) => {
    umschalten(schalter(el, "Vollgeladen"));
    await ruhe(4);
  };
  const gesendet = (aufrufe) => aufrufeVon(aufrufe, "ladung_speichern");
  async function absenden(el) {
    speichernKnopf(el).click();
    await ruhe(10);
  }
  async function phev(antworten) {
    const r = await erfassen(benziner(1, HYBRID), antworten);
    await ladevorgangWaehlen(r.el);
    return r;
  }

  it("test_p13_Elektro hat zwei Felder in beiden Stellungen, Umschalten behält die Werte", async () => {
    const { el } = await erfassen(benziner(1, ELEKTRISCH));
    expect(feld(el, "Ladestand vorher")).toBeDefined();
    setze(el, "Ab Reset", "17,8");
    setze(el, "Ab Laden", "18,1");
    for (const an of [true, false]) {
      await vollgeladen(el);
      expect(feld(el, "Ab Reset").value, `Vollgeladen ${an}`).toBe("17,8");
      expect(feld(el, "Ab Laden").value, `Vollgeladen ${an}`).toBe("18,1");
      expect(feld(el, "Ladestand vorher") === undefined).toBe(an);
    }
    expect(text(el)).toContain("Bordcomputer, kWh/100 km");
  });

  it.each([
    ["aus", false],
    ["an", true],
  ])("test_p13_Elektro sendet beide Werte bei Vollgeladen %s", async (_n, an) => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    setze(el, "Ab Reset", "17,8");
    setze(el, "Ab Laden", "18,1");
    if (an) await vollgeladen(el);
    await absenden(el);
    expect(gesendet(aufrufe)[0].werte).toMatchObject({ anzeige_verbrauch: "17.8", anzeige_ab_laden: "18.1" });
  });

  it.each([
    ["aus", false],
    ["an", true],
  ])("test_p13_Plug-in-Hybrid hat ein Feld und sendet es bei Vollgeladen %s", async (_n, an) => {
    const { el, aufrufe } = await phev({ ladung_speichern: { id: "l1" } });
    for (const n of ["Ab Reset", "Ab Laden", "Zähler zurückgesetzt bei"]) expect(feld(el, n), n).toBeUndefined();
    await fuellen(el);
    setze(el, "Menge", "8"); // innerhalb der Akkukapazität von 12 kWh
    setze(el, "Bordcomputer", "16,5");
    if (an) await vollgeladen(el);
    expect(feld(el, "Bordcomputer").value).toBe("16,5");
    await absenden(el);
    expect(gesendet(aufrufe)[0].werte.anzeige_verbrauch).toBe("16.5");
  });

  async function hinweisTexte(el) {
    const infos = suche(el, "button, summary, [tabindex]").filter((e) =>
      /ⓘ|Hinweis|Info/.test(`${e.textContent} ${e.getAttribute("aria-label") ?? ""}`),
    );
    for (const i of infos) i.click();
    await ruhe(4);
    const attribute = suche(el, "[aria-label], [title]").map((e) => `${e.getAttribute("aria-label") ?? ""} ${e.getAttribute("title") ?? ""}`);
    return `${text(el)} ${attribute.join(" ")}`.replace(/\s+/g, " ");
  }

  it("test_p13_Text am ⓘ beim Elektrofahrzeug, „Volltanken“ kommt nicht vor", async () => {
    const { el } = await erfassen(benziner(1, ELEKTRISCH));
    const t = await hinweisTexte(el);
    expect(t).toContain("Ab Reset: Langzeitwert, den Zähler nicht zurücksetzen.");
    expect(t).toContain("Ab Laden: Verbrauch seit der letzten Ladung, vor dem Anstecken ablesen.");
    expect(t).toContain("Einer von beiden genügt, sie dürfen sich abwechseln.");
    expect(t).toMatch(/Wurde der Zähler doch zurückgesetzt, unten .Zähler zurückgesetzt bei. ausfüllen\./);
    expect(t).not.toContain("Volltanken");
  });

  it("test_p13_Text am ⓘ beim Plug-in-Hybrid, „Volltanken“ kommt nicht vor", async () => {
    const { el } = await phev();
    const t = await hinweisTexte(el);
    expect(t).toContain("Nur einen sicher richtigen Wert eintragen, im Zweifel leer lassen. Er wird nur angezeigt.");
    expect(t).not.toContain("Volltanken");
  });

  it("test_p13_Zähler-Reset steht zuerst im aufklappbaren Bereich und wird gesendet", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    const bereich = suche(el, "details").find((d) => d.textContent.includes("Zähler-Reset, Land, Währung, Tags, Kommentar"));
    expect(bereich).toBeDefined();
    expect(bereich.querySelector("input, select, textarea")).toBe(feld(el, "Zähler zurückgesetzt bei"));
    expect(text(el)).toContain("Nur einmal nach einem Reset eintragen");
    await fuellen(el);
    setze(el, "Zähler zurückgesetzt bei", "12400");
    await absenden(el);
    expect(gesendet(aufrufe)[0].werte.anzeige_reset_km).toBe(12400);
  });

  it("test_p13_Reset über dem Kilometerstand ist ein Fehler am Feld", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    setze(el, "Zähler zurückgesetzt bei", "12501");
    await absenden(el);
    expect(ungueltig(el)).toEqual([feld(el, "Zähler zurückgesetzt bei")]);
    expect(gesendet(aufrufe)).toHaveLength(0);
  });

  const HINWEIS = /Ab Reset. passt nicht zum letzten Eintrag\. Wurde der Zähler zurückgesetzt\?/;
  const vorher = (extra = {}) => ({
    id: "l0",
    fahrzeug_id: "f1",
    start: "2026-11-05T10:00:00+01:00",
    km: 17676,
    wh_gemessen: 30000,
    betrag_cent: 900,
    soc_vor: null,
    soc_nach: null,
    anzeige_verbrauch: "17.8",
    anzeige_ab_laden: null,
    anzeige_reset_km: null,
    erstellt_von: "u1",
    tags: [],
    ...extra,
  });

  it.each([
    ["17,5 passt", {}, "17916", { "Ab Reset": "17,5" }, false],
    ["18,3 passt", {}, "17916", { "Ab Reset": "18,3" }, false],
    ["17,0 passt nicht", {}, "17916", { "Ab Reset": "17,0" }, true],
    ["19,0 passt nicht", {}, "17916", { "Ab Reset": "19,0" }, true],
    ["22,0 passt nicht", {}, "17916", { "Ab Reset": "22,0" }, true],
    ["nur „ab Laden“", {}, "17916", { "Ab Laden": "45" }, false],
    ["voriger Eintrag nur „ab Laden“", { anzeige_verbrauch: null, anzeige_ab_laden: "17.8" }, "17916", { "Ab Reset": "22" }, false],
    ["Kilometerstand nicht größer", {}, "17676", { "Ab Reset": "22" }, false],
    ["Zählerstart aus eingetragenem Reset", { anzeige_reset_km: 12000 }, "17916", { "Ab Reset": "19,0" }, false],
    ["Reset ab dem vorigen Stand eingetragen", {}, "17916", { "Ab Reset": "22", "Zähler zurückgesetzt bei": "17700" }, false],
  ])("test_p13_Hinweis auf vergessenen Reset: %s", async (_n, eintrag, km, eingaben, erwartet) => {
    const { el } = await erfassen(benziner(1, ELEKTRISCH, { km_beginn: 12 }), { ladungen: { eintraege: [vorher(eintrag)] } });
    setze(el, "Kilometerstand", km);
    for (const [name, wert] of Object.entries(eingaben)) setze(el, name, wert);
    await ruhe(6);
    expect(HINWEIS.test(text(el))).toBe(erwartet);
  });

  const aelter = () => vorher({ id: "l-alt", start: "2026-10-05T10:00:00+02:00", km: 17200, anzeige_verbrauch: "30" });

  it.each([
    ["jüngster zuerst", [vorher(), aelter()]],
    ["ältester zuerst", [aelter(), vorher()]],
  ])("test_p13_verglichen wird mit dem jüngsten Wert „ab Reset“ (%s)", async (_n, eintraege) => {
    const { el } = await erfassen(benziner(1, ELEKTRISCH, { km_beginn: 12 }), { ladungen: { eintraege } });
    setze(el, "Kilometerstand", "17916");
    setze(el, "Ab Reset", "17,5");
    await ruhe(6);
    expect(text(el)).not.toMatch(HINWEIS);
  });

  it.each([
    ["ein Feld", ["Ab Reset"]],
    ["beide Felder", ["Ab Reset", "Ab Laden"]],
  ])("test_p13_ungültige Eingabe wird am Feld gemeldet und nicht gesendet: %s", async (_n, namen) => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    for (const name of namen) setze(el, name, "abc");
    await absenden(el);
    expect(ungueltig(el)).toEqual(namen.map((n) => feld(el, n)));
    for (const name of namen) expect(feld(el, name).getAttribute("aria-describedby"), name).toBeTruthy();
    expect(gesendet(aufrufe)).toHaveLength(0);
  });

  it.each([
    ["mit beiden Werten", { anzeige_ab_laden: "45.0", anzeige_reset_km: 1800 }, "45.0", "1.800"],
    ["ohne beide Werte", {}, "", ""],
  ])("test_p13_Bearbeiten übernimmt „Ab Laden“ und den Zähler-Reset: %s", async (_n, extra, laden, reset) => {
    const eintraege = [vorher(extra)];
    const { el } = await rahmen({
      route: adr("tankungen"),
      rechte: RECHTE.beides,
      fahrzeuge: [benziner(1, ELEKTRISCH)],
      antworten: { ladungen: { eintraege } },
      warteAuf: "Testwagen 1",
    });
    await ruhe(8);
    energieEintrag(el).click();
    await ruhe(6);
    knopf(el, "Bearbeiten").click();
    await ruhe(8);
    expect(feld(el, "Ab Laden").value.replace(",", ".")).toBe(laden);
    expect(feld(el, "Zähler zurückgesetzt bei").value).toBe(reset);
  });

  it("test_p13_ungültiger Zähler-Reset ist ein Fehler am Feld", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    setze(el, "Zähler zurückgesetzt bei", "abc");
    await absenden(el);
    expect(ungueltig(el)).toEqual([feld(el, "Zähler zurückgesetzt bei")]);
    expect(gesendet(aufrufe)).toHaveLength(0);
  });

  it("test_p13_der Hinweis sperrt das Speichern nicht", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH, { km_beginn: 12 }), {
      ladungen: { eintraege: [vorher()] },
      ladung_speichern: { id: "l1" },
    });
    await fuellen(el);
    setze(el, "Kilometerstand", "17916");
    setze(el, "Ab Reset", "22");
    await ruhe(6);
    expect(text(el)).toMatch(HINWEIS);
    await absenden(el);
    expect(gesendet(aufrufe)).toHaveLength(1);
  });
});

describe("AB-53 Ladeformular", () => {
  it("test_ab53 Elektro zeigt das Ladeformular statt des Hinweistextes", async () => {
    const { el } = await erfassen(benziner(1, ELEKTRISCH));
    for (const name of FELDER) expect(feld(el, name), name).toBeDefined();
    expect(speichernKnopf(el)).toBeDefined();
  });

  it("test_ab53 Plug-in-Hybrid zeigt das Ladeformular nach Wahl von Ladevorgang", async () => {
    const { el } = await erfassen(benziner(1, HYBRID));
    await ladevorgangWaehlen(el);
    for (const name of FELDER) expect(feld(el, name), name).toBeDefined();
    expect(schalter(el, "Vollgeladen")).toBeDefined();
  });

  it("test_ab53 Plug-in-Hybrid zeigt bei Tankung kein Ladeformular", async () => {
    const { el } = await erfassen(benziner(1, HYBRID));
    expect(feld(el, "Ladeart")).toBeUndefined();
    expect(schalter(el, "Vollgetankt")).toBeDefined();
  });

  it("test_ab53 Hybrid ohne Stecker bekommt weder Auswahl noch Ladeformular", async () => {
    const { el } = await erfassen(benziner(1, HYBRID_OHNE_STECKER));
    expect(text(el)).not.toContain("Ladevorgang");
    expect(feld(el, "Ladeart")).toBeUndefined();
    expect(feld(el, "Menge")).toBeDefined();
  });

  it("test_ab53 Verbrenner bekommt kein Ladeformular", async () => {
    const { el } = await erfassen(benziner(1));
    expect(feld(el, "Ladeart")).toBeUndefined();
  });
});

describe("AB-53 Speichern", () => {
  it("test_ab53 Speichern ruft ladung_speichern mit kWh in Wh und Gesamtpreis in Cent", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    speichernKnopf(el).click();
    await ruhe(8);
    const aufruf = aufrufeVon(aufrufe, "ladung_speichern");
    expect(aufruf).toHaveLength(1);
    const werte = aufruf[0].werte;
    expect(werte.fahrzeug_id).toBe("f1");
    expect(werte.wh_gemessen).toBe(30125);
    expect(werte.betrag_cent).toBe(1234);
    expect(werte.km).toBe(12500);
    expect(werte.kommentar).toBe("Wallbox");
    expect(werte.start).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("test_ab53 ein Plug-in-Hybrid sendet denselben Befehl, keine Tankung", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, HYBRID), { ladung_speichern: { id: "l1" } });
    await ladevorgangWaehlen(el);
    await fuellen(el);
    setze(el, "Menge", "8");
    speichernKnopf(el).click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "ladung_speichern")).toHaveLength(1);
    expect(aufrufeVon(aufrufe, "tankung_speichern")).toHaveLength(0);
  });

  it("test_ab53 nach dem Speichern erscheint eine Bestätigung und das Formular ist leer", async () => {
    const { el } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    speichernKnopf(el).click();
    await ruhe(8);
    expect(suche(el, '[role="status"]').length).toBeGreaterThan(0);
    expect(feld(el, "Menge").value).toBe("");
    expect(feld(el, "Gesamtpreis").value).toBe("");
  });
});

describe("AB-53 Fehlergründe", () => {
  it.each([
    ["ungueltige_daten", "Ungültige Angabe: start."],
    ["ungueltige_daten", "Ungültige Angabe: wh_gemessen."],
    ["unauthorized", "Keine Berechtigung."],
    ["unknown_error", "Unbekannter Fehler."],
  ])("test_ab53 Fehlergrund %s wird gezeigt, die Eingaben bleiben", async (code, meldung) => {
    const { el } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: wirfFehler(code, meldung) });
    await fuellen(el);
    speichernKnopf(el).click();
    await ruhe(8);
    expect(suche(el, '[role="alert"], [role="status"]').length).toBeGreaterThan(0);
    expect(feld(el, "Menge").value).toBe("30,125");
    expect(feld(el, "Gesamtpreis").value).toBe("12,34");
  });

  it("test_ab53 kostenloses Laden: Gesamtpreis 0 wird gesendet", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    setze(el, "Gesamtpreis", "0");
    await ruhe(3);
    speichernKnopf(el).click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "ladung_speichern")[0].werte.betrag_cent).toBe(0);
  });

  it("test_ab53 ohne Eingaben wird kein Befehl gesendet", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH));
    speichernKnopf(el).click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "ladung_speichern")).toHaveLength(0);
  });
});

describe("AB-53 Eingabeprüfung", () => {
  async function pruefe(aenderung) {
    const r = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(r.el);
    for (const [name, wert] of Object.entries(aenderung)) setze(r.el, name, wert);
    await ruhe(3);
    speichernKnopf(r.el).click();
    await ruhe(8);
    return r;
  }

  it.each([
    [{ Menge: "0" }, "Energiemenge"],
    [{ Menge: "1000" }, "Energiemenge"],
    [{ Menge: "abc" }, "Energiemenge"],
    [{ Menge: "" }, "Pflicht"],
    [{ Gesamtpreis: "" }, "Pflicht"],
    [{ Kilometerstand: "-5" }, "ganze Zahl"],
    [{ Kilometerstand: "" }, "Pflicht"],
    [{ Datum: "2027-01-02" }, "in der Zukunft"],
    [{ Datum: "" }, "Pflicht"],
    [{ Uhrzeit: "" }, "Pflicht"],
    [{ Kommentar: "x".repeat(2001) }, "2000 Zeichen"],
  ])("test_ab53 ungültige Eingabe %j wird abgewiesen", async (aenderung, teil) => {
    const { el, aufrufe } = await pruefe(aenderung);
    expect(aufrufeVon(aufrufe, "ladung_speichern")).toHaveLength(0);
    const meldungen = suche(el, '[aria-invalid="true"]');
    expect(meldungen.length).toBeGreaterThan(0);
    if (teil !== "Pflicht") expect(text(el)).toContain(teil);
  });

  it("test_ab53 Datum, Uhrzeit und Kommentar gehen in den Befehl ein", async () => {
    const { aufrufe } = await pruefe({ Datum: "2026-12-14", Uhrzeit: "08:15", Kommentar: "  " });
    const werte = aufrufeVon(aufrufe, "ladung_speichern")[0].werte;
    expect(werte.start).toBe("2026-12-14T08:15:00+01:00");
    expect(werte.kommentar).toBeUndefined();
  });

  it("test_ab53 Kommentar mit Text wird gesendet", async () => {
    const { aufrufe } = await pruefe({ Kommentar: "Hotel" });
    expect(aufrufeVon(aufrufe, "ladung_speichern")[0].werte.kommentar).toBe("Hotel");
  });

  it("test_ab53 ein Fehler verschwindet, sobald das Feld geändert wird", async () => {
    const { el } = await pruefe({ Menge: "0" });
    expect(ungueltig(el).length).toBeGreaterThan(0);
    setze(el, "Menge", "5");
    await ruhe(4);
    expect(ungueltig(el)).toHaveLength(0);
  });
});

describe("AB-53 Sonderfälle", () => {
  it("test_ab53 eine nicht existierende Ortszeit (Zeitumstellung) wird abgewiesen", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    setze(el, "Datum", "2026-03-29");
    setze(el, "Uhrzeit", "02:30");
    await ruhe(3);
    speichernKnopf(el).click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "ladung_speichern")).toHaveLength(0);
    expect(text(el)).toContain("gültige Uhrzeit");
  });

  it("test_ab53 ein Verbindungsfehler ohne Grund zeigt den internen Fehler und behält die Eingaben", async () => {
    const { el } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: wirfOhneCode() });
    await fuellen(el);
    speichernKnopf(el).click();
    await ruhe(8);
    expect(suche(el, '[role="alert"]').length).toBeGreaterThan(0);
    expect(feld(el, "Menge").value).toBe("30,125");
  });

  it("test_ab53 ein zweiter Klick während des Speicherns sendet nicht doppelt", async () => {
    const offen = aufschiebbar();
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: () => offen.versprechen });
    await fuellen(el);
    speichernKnopf(el).click();
    await ruhe(4);
    speichernKnopf(el).click();
    await ruhe(4);
    offen.aufloesen({ id: "l1" });
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "ladung_speichern")).toHaveLength(1);
  });
});

describe("AB-53 Absenden per Eingabetaste", () => {
  it("test_ab53 ein Absenden des Formulars lädt die Seite nicht neu", async () => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH));
    const ereignis = new Event("submit", { bubbles: true, cancelable: true });
    feld(el, "Menge").form.dispatchEvent(ereignis);
    expect(ereignis.defaultPrevented).toBe(true);
    expect(aufrufeVon(aufrufe, "ladung_speichern")).toHaveLength(0);
  });
});

describe("Ladung unter dem Stand bei der Übernahme", () => {
  // benziner(1): Übernahme am 04.05.2020 mit 12.345 km.
  const UEBERNAHME = "Der Kilometerstand liegt unter dem bei der Übernahme (12.345 km).";
  const beleg = { id: "l0", fahrzeug_id: "f1", start: "2026-11-05T10:00:00+01:00", km: 1000, wh_gemessen: 30000, betrag_cent: 900, soc_vor: null, soc_nach: null, anzeige_verbrauch: null, anzeige_ab_laden: null, anzeige_reset_km: null, erstellt_von: "u1", tags: [] };

  async function eingeben(km, { datum, eintraege = [] } = {}) {
    const r = await erfassen(benziner(1, ELEKTRISCH), { ladungen: { eintraege }, ladung_speichern: { id: "l1" } });
    await fuellen(r.el);
    if (datum) {
      setze(r.el, "Datum", datum);
      setze(r.el, "Uhrzeit", "12:00");
    }
    setze(r.el, "Kilometerstand", km);
    await ruhe(4);
    return r;
  }

  it.each([
    ["darunter", "12344", undefined, true],
    ["gleich", "12345", undefined, false],
    ["darunter am Tag der Übernahme", "100", "2020-05-04", true],
    ["darunter vor der Übernahme", "100", "2020-05-03", false],
  ])("test_p8_ladung_%s", async (_n, km, datum, erwartet) => {
    const { el } = await eingeben(km, { datum });
    expect(text(el).includes(UEBERNAHME)).toBe(erwartet);
  });

  it("test_p8_ladung_mit_frueherem_beleg_ohne_uebernahmehinweis", async () => {
    const { el } = await eingeben("500", { eintraege: [beleg] });
    expect(text(el)).not.toContain(UEBERNAHME);
    expect(text(el)).toContain("Kilometerstand liegt unter dem des vorherigen Ladevorgangs.");
  });

  it("test_p8_ladung_der_uebernahmehinweis_sperrt_das_speichern_nicht", async () => {
    const { el, aufrufe } = await eingeben("100");
    expect(text(el)).toContain(UEBERNAHME);
    speichernKnopf(el).click();
    await ruhe(10);
    expect(aufrufeVon(aufrufe, "ladung_speichern")[0].werte).toMatchObject({ km: 100 });
  });
});

// AP7c-K2 B4: Ladeart ist eine Auswahl zwischen AC und DC.
describe("Ladeart", () => {
  it.each(["AC", "DC"])("test_p16_gewaehlte_ladeart_%s_wird_gespeichert", async (art) => {
    const { el, aufrufe } = await erfassen(benziner(1, ELEKTRISCH), { ladung_speichern: { id: "l1" } });
    await fuellen(el);
    setze(el, "Ladeart", art.toLowerCase());
    await ruhe(4);
    speichernKnopf(el).click();
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "ladung_speichern")[0].werte.ladeart).toBe(art.toLowerCase());
  });
});

describe("Ladevorgang: Akkukapazität und Kilometerstand", () => {
  const WARNUNG = "Mehr als die Akkukapazität (12,8 kWh). Bitte prüfen.";
  const ABLEHNUNG = "Mehr als 125 % der Akkukapazität des Fahrzeugs.";

  async function plugin(antworten = {}) {
    const r = await erfassen(benziner(1, { ...HYBRID, akku_netto_wh: 12800 }), antworten);
    await ladevorgangWaehlen(r.el);
    await fuellen(r.el);
    setze(r.el, "Menge", "12");
    await ruhe(4);
    return r;
  }
  async function absenden(el) {
    speichernKnopf(el).click();
    await ruhe(10);
  }

  it.each([
    ["12,8", false, false],
    ["12,801", true, false],
    ["16", true, false],
    ["16,001", false, true],
  ])("test_p4_Menge %s kWh bei 12,8 kWh Kapazität: Warnung %s, Ablehnung %s", async (menge, warnung, abgelehnt) => {
    const { el, aufrufe } = await plugin({ ladung_speichern: { id: "l1" } });
    setze(el, "Menge", menge);
    await ruhe(4);
    expect(text(el).includes(WARNUNG)).toBe(warnung);
    await absenden(el);
    expect(text(el).includes(ABLEHNUNG)).toBe(abgelehnt);
    expect(aufrufeVon(aufrufe, "ladung_speichern")).toHaveLength(abgelehnt ? 0 : 1);
  });

  const beleg = (art) => ({ km: 13000, datum: "2026-12-01", art });
  it.each([
    ["schon", "uebernahme", { unten: beleg("uebernahme"), oben: null }],
    ["erst", "ladung", { unten: null, oben: { ...beleg("ladung"), km: 12000 } }],
  ])("test_p4_abgelehnter Kilometerstand: Meldung „waren es %s“ (%s), Eingaben bleiben", async (wort, _art, rahmenAntwort) => {
    const { el, aufrufe } = await plugin({
      ladung_speichern: wirfFehler("ungueltige_daten", "km_folge"),
      km_rahmen: rahmenAntwort,
    });
    await absenden(el);
    expect(aufrufeVon(aufrufe, "km_rahmen")).toMatchObject([{ fahrzeug_id: "f1" }]);
    expect(text(el)).toMatch(new RegExp(`Am 01\\.12\\.2026 waren es ${wort} 1[23]\\.000 km \\(.+\\)\\. Bitte Kilometerstand oder Datum ändern\\.`));
    expect(feld(el, "Kilometerstand").value).toBe("12500");
    expect(feld(el, "Menge").value).toBe("12");
    expect(feld(el, "Kommentar").value).toBe("Wallbox");
    expect(tiefsterFokus()).toBe(feld(el, "Kilometerstand"));
    setze(el, "Kilometerstand", "13100");
    await ruhe(4);
    expect(text(el)).not.toContain(`waren es ${wort}`);
  });

  it("test_p4_Bearbeiten nennt den eigenen Ladevorgang bei der Frage nach dem Rahmen", async () => {
    const eintraege = [{ id: "l0", fahrzeug_id: "f1", start: "2026-11-05T10:00:00+01:00", km: 1000, wh_gemessen: 30000, betrag_cent: 900, soc_vor: null, soc_nach: null, anzeige_verbrauch: null, anzeige_ab_laden: null, anzeige_reset_km: null, erstellt_von: "u1", tags: [] }];
    const { el, aufrufe } = await rahmen({
      route: adr("tankungen"),
      rechte: RECHTE.beides,
      fahrzeuge: [benziner(1, ELEKTRISCH)],
      antworten: {
        ladungen: { eintraege },
        ladung_speichern: wirfFehler("ungueltige_daten", "km_folge"),
        km_rahmen: { unten: beleg("ladung"), oben: null },
      },
      warteAuf: "Testwagen 1",
    });
    await ruhe(8);
    energieEintrag(el).click();
    await ruhe(6);
    knopf(el, "Bearbeiten").click();
    await ruhe(8);
    setze(el, "Kilometerstand", "900");
    await ruhe(4);
    knopf(el, "Speichern").click();
    await ruhe(10);
    expect(aufrufeVon(aufrufe, "km_rahmen")).toMatchObject([{ fahrzeug_id: "f1", tabelle: "ladung", eintrag_id: eintraege[0].id }]);
    expect(text(el)).toContain("waren es schon 13.000 km");
    expect(tiefsterFokus()).toBe(feld(el, "Kilometerstand"));
  });

  it("test_p4_ohne Antwort von km_rahmen steht die allgemeine Meldung", async () => {
    const { el } = await plugin({
      ladung_speichern: wirfFehler("ungueltige_daten", "km_folge"),
      km_rahmen: wirfFehler("unbekannt", "x"),
    });
    await absenden(el);
    expect(text(el)).toContain("Der Kilometerstand passt nicht zum Datum.");
    expect(feld(el, "Kilometerstand").value).toBe("12500");
  });
});
