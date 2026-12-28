// Karte „Haushalt“ (Prüfung 5) und Startseite „Fahrzeuge“ (Prüfung 6). Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alleElemente, aufraeumen, aufschiebbar, RECHTE, ruhe, suche, text, wirfFehler } from "./hilfen.js";
import { benziner, feld, istGewaehlt, knopf, uhr, uhrZurueck } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";
import { haushaltAntwort, kennzahlen, vergleich } from "./hilfen-fahrzeuge.js";

beforeEach(() => {
  vorbereiten();
  window.history.pushState({}, "", "/car_cost_pilot");
  uhr("2026-12-25T10:00:00Z");
});
afterEach(() => {
  aufraeumen();
  uhrZurueck();
});

const ALPHA = benziner(1, { name: "Alpha" });
const BRAVO = benziner(2, { name: "Bravo" });
const ECHO = benziner(3, { name: "Echo" }, { ende: "2025-03-01" });

const kacheln = (liste) => vergleich(liste.map((f) => kennzahlen(f.id)));
const haushaltAufrufe = (aufrufe) => aufrufe.filter((a) => a.type === "car_cost_pilot/haushalt");
const gesendet = (aufrufe) => haushaltAufrufe(aufrufe).map(({ type: _type, ...rest }) => rest);
const ueberschrift = (el) => suche(el, "h2").find((h) => text(h).trim() === "Haushalt");
const karte = (el) => ueberschrift(el)?.closest("section");
const karteText = (el) => text(karte(el));

async function start({ fahrzeuge = [ALPHA, BRAVO], route = "fahrzeuge", antwort = haushaltAntwort(), antworten = {}, ...rest } = {}) {
  const r = await rahmen({
    route: adr(route),
    fahrzeuge,
    antworten: { vergleich: kacheln(fahrzeuge), haushalt: antwort, ...antworten },
    ...rest,
  });
  await ruhe(6);
  return r;
}

async function klick(ziel) {
  ziel.click();
  await ruhe(6);
}
const inaktive = (el) => klick(feld(el, "Inaktive Fahrzeuge anzeigen") ?? knopf(el, "Inaktive Fahrzeuge anzeigen"));

/** Die vier Werte der Karte in der vorgegebenen Reihenfolge. */
const werte = (kosten, energie, km, monat) =>
  new RegExp(`Kosten im Zeitraum ${kosten} € davon Energiekosten ${energie} € Gefahren ${km} km Ø Kosten pro Monat ${monat}`);

describe.each([
  ["Fahrzeuge", "fahrzeuge"],
  ["Vergleich", "vergleich"],
])("Karte „Haushalt“ in „%s“", (_n, route) => {
  it("test_p05 aktive und alle: vier Werte, Fußzeile mit Tagen und Mehrzahl, ohne inaktive", async () => {
    const { el } = await start({ route, fahrzeuge: [ALPHA, BRAVO, ECHO] });
    expect(karteText(el)).toMatch(werte("39\\.461,95", "8\\.011,80", "95\\.944", "1\\.620,95 €"));
    expect(karteText(el)).toContain("15.12.2024 bis 25.12.2026, 5 Fahrzeuge, ohne 1 inaktives");
    expect(karteText(el)).not.toContain("Durchschnitt ab");
    await inaktive(el);
    expect(karteText(el)).toMatch(werte("44\\.904,27", "9\\.644,12", "111\\.450", "979,06 €"));
    expect(karteText(el)).toContain("01.03.2023 bis 25.12.2026, 6 Fahrzeuge");
    expect(karteText(el)).not.toContain("ohne");
  });
});

describe("Karte „Haushalt“: Fußzeile und Sonderfälle", () => {
  it.each([
    ["mehrere fehlende inaktive", haushaltAntwort({ fahrzeuge: 2 }, { fahrzeuge: 4 }), "2 Fahrzeuge, ohne 2 inaktive"],
    ["ein Fahrzeug", haushaltAntwort({ fahrzeuge: 1 }, { fahrzeuge: 1 }), "25.12.2026, 1 Fahrzeug"],
  ])("test_p05 %s", async (_n, antwort, fuss) => {
    const { el } = await start({ antwort });
    expect(karteText(el)).toContain(fuss);
    expect(karteText(el)).not.toContain("1 Fahrzeuge");
  });

  it("test_p05 unter 28 Tagen steht beim Durchschnitt ein Strich mit Begründung", async () => {
    const kurz = { fahrzeuge: 2, je_monat: null, je_monat_ohne_wertverlust: null };
    const { el } = await start({ antwort: haushaltAntwort(kurz, kurz) });
    expect(karteText(el)).toMatch(/Ø Kosten pro Monat – Durchschnitt ab 28 Tagen/);
    expect(karteText(el)).toContain("39.461,95");
  });

  it.each([
    ["ohne jedes Fahrzeug", haushaltAntwort(null, null), ""],
    ["nur inaktive im Zeitraum", haushaltAntwort(null, { fahrzeuge: 1 }), ", ohne 1 inaktives"],
  ])("test_p05 keine Daten im Zeitraum, %s", async (_n, antwort, zusatz) => {
    const { el } = await start({ antwort });
    expect(karteText(el).trim()).toContain(`keine Daten im Zeitraum${zusatz}`);
    for (const teil of ["Kosten im Zeitraum", "Ø Kosten pro Monat", "€"]) expect(karteText(el)).not.toContain(teil);
    if (!zusatz) expect(karteText(el)).not.toContain("ohne");
  });

  it("test_p05 ohne Wertverlust wechseln Kosten und Durchschnitt, Energie und km bleiben", async () => {
    const { el } = await start({ route: "vergleich" });
    await klick(knopf(el, "Ohne Wertverlust"));
    expect(karteText(el)).toMatch(werte("22\\.854,63", "8\\.011,80", "95\\.944", "930,00 €"));
  });
});

describe("Startseite: Haushalt", () => {
  it.each(["admin", "beides", "finanz"])("test_p06 Profil %s: Karte über den Kacheln, „Aktuelles Jahr“ vorgewählt", async (profil) => {
    const { el, aufrufe } = await start({ rechte: RECHTE[profil] });
    const alle = alleElemente(el);
    const ersteKachel = suche(el, "a").find((a) => text(a).includes("Alpha"));
    expect(alle.indexOf(ueberschrift(el))).toBeGreaterThan(-1);
    expect(alle.indexOf(ueberschrift(el))).toBeLessThan(alle.indexOf(ersteKachel));
    expect(istGewaehlt(knopf(el, "Aktuelles Jahr"))).toBe(true);
    expect(istGewaehlt(knopf(el, "Letzte 365 Tage"))).toBe(false);
    expect(karteText(el)).toContain("39.461,95");
    expect(gesendet(aufrufe)).toEqual([{ von: "2026-01-01" }]);
  });

  it.each(["erfassen", "verwalten", "ohne"])("test_p06 Profil %s: keine Karte und kein Befehl", async (profil) => {
    const { el, aufrufe } = await start({ rechte: RECHTE[profil] });
    if (profil === "erfassen") expect(text(el)).toContain("Alpha");
    expect(ueberschrift(el)).toBeUndefined();
    expect(knopf(el, "Letzte 365 Tage")).toBeUndefined();
    expect(haushaltAufrufe(aufrufe)).toEqual([]);
  });

  it.each([
    ["mitten im Jahr", "2026-12-25T10:00:00Z", "2026-01-01", "2025-12-26"],
    ["am 01.01. nach der Zeitzone von Home Assistant", "2026-12-31T23:30:00Z", "2027-01-01", "2026-01-02"],
    ["am 29.02.", "2028-02-29T10:00:00Z", "2028-01-01", "2027-03-02"],
  ])("test_p06 Umschalter %s sendet nur „von“ und lädt nur den Haushalt", async (_n, jetzt, jahr, tage) => {
    uhr(jetzt);
    const { el, aufrufe } = await start();
    const andere = () => aufrufe.length - haushaltAufrufe(aufrufe).length;
    const vorher = andere();
    await klick(knopf(el, "Letzte 365 Tage"));
    expect(istGewaehlt(knopf(el, "Letzte 365 Tage"))).toBe(true);
    await klick(knopf(el, "Aktuelles Jahr"));
    expect(gesendet(aufrufe)).toEqual([{ von: jahr }, { von: tage }, { von: jahr }]);
    expect(andere()).toBe(vorher);
  });

  it("test_p06 die Kacheln warten nicht; eine überholte Antwort wird verworfen", async () => {
    const jahr = aufschiebbar();
    const antwort = (msg) => (msg.von === "2026-01-01" ? jahr.versprechen : haushaltAntwort({ gesamt_cent: 1234500 }));
    const { el } = await start({ antwort });
    expect(text(el)).toContain("Alpha");
    expect(text(el)).toContain("43,3");
    await klick(knopf(el, "Letzte 365 Tage"));
    expect(karteText(el)).toContain("12.345,00");
    jahr.aufloesen(haushaltAntwort({ gesamt_cent: 9876500 }));
    await ruhe(8);
    expect(karteText(el)).toContain("12.345,00");
    expect(karteText(el)).not.toContain("98.765,00");
  });

  it("test_p06 fällt der Haushalt aus, meldet es nur die Karte und die Kacheln bleiben", async () => {
    const { el } = await start({ antwort: wirfFehler("unbekannt", "Servertext") });
    const meldungen = suche(el, '[role="alert"]');
    expect(meldungen).toHaveLength(1);
    expect(karte(el).contains(meldungen[0])).toBe(true);
    for (const teil of ["Alpha", "Bravo", "43,3"]) expect(text(el)).toContain(teil);
    expect(text(el)).not.toContain("Servertext");
  });

  it("test_p06 ohne Fahrzeug keine Karte", async () => {
    const { el } = await start({ fahrzeuge: [] });
    expect(ueberschrift(el)).toBeUndefined();
  });

  it("test_p06 der Schalter für inaktive Fahrzeuge fragt die Summen nicht neu ab", async () => {
    const { el, aufrufe } = await start({ fahrzeuge: [ALPHA, BRAVO, ECHO] });
    await inaktive(el);
    expect(karteText(el)).toContain("44.904,27");
    await inaktive(el);
    expect(karteText(el)).toContain("39.461,95");
    expect(haushaltAufrufe(aufrufe)).toHaveLength(1);
  });
});

describe("Startseite: Namen der Kosten wie im Vergleich", () => {
  it.each([
    ["de", "am PC", false, "davon Energiekosten", "Ø Kosten pro Monat"],
    ["de", "am Handy", true, "davon Energiekosten", "Ø Kosten pro Monat"],
    ["en", "am PC", false, "of which energy costs", "Ø cost per month"],
    ["en", "am Handy", true, "of which energy costs", "Ø cost per month"],
  ])("test_k3_1 Haushaltskarte %s %s: Energiekosten und Kosten pro Monat", async (language, _n, narrow, energie, monat) => {
    const { el } = await start({ narrow, hass: { language } });
    const titel = language === "de" ? "Haushalt" : "Household";
    const inhalt = text(suche(el, "h2").find((h) => text(h).trim() === titel)?.closest("section"));
    expect(inhalt).toContain(energie);
    expect(inhalt).toContain(monat);
  });
});

describe("Startseite: gesamter Zeitraum", () => {
  it("test_k1_1 dritter Wert nach „Letzte 365 Tage“, sendet weder „von“ noch „bis“", async () => {
    const { el, aufrufe } = await start();
    const gesamt = () => knopf(el, "Gesamter Zeitraum");
    expect(gesamt()).toBeTruthy();
    const alle = alleElemente(el);
    expect(alle.indexOf(knopf(el, "Letzte 365 Tage"))).toBeLessThan(alle.indexOf(gesamt()));
    expect(istGewaehlt(gesamt())).toBe(false);
    expect(istGewaehlt(knopf(el, "Aktuelles Jahr"))).toBe(true);
    await klick(gesamt());
    expect(istGewaehlt(gesamt())).toBe(true);
    expect(istGewaehlt(knopf(el, "Aktuelles Jahr"))).toBe(false);
    expect(gesendet(aufrufe)).toEqual([{ von: "2026-01-01" }, {}]);
  });
});

describe("Karte „Haushalt“ mit angekreuzten Fahrzeugen", () => {
  const mitAuswahl = (msg) =>
    msg.fahrzeuge
      ? haushaltAntwort({ gesamt_cent: 111100, fahrzeuge: 1 }, { gesamt_cent: 222200, fahrzeuge: msg.fahrzeuge.length })
      : haushaltAntwort();
  const haken = (el, name) => suche(suche(el, "tr").find((tr) => text(tr).includes(name)), 'input[type="checkbox"]')[0];
  const letzte = (aufrufe) => {
    const msg = gesendet(aufrufe).at(-1);
    return msg.fahrzeuge ? { ...msg, fahrzeuge: [...msg.fahrzeuge].sort() } : msg;
  };

  it("test_k1_3 die Karte rechnet nur mit der Auswahl, ohne Haken wieder wie bisher", async () => {
    const { el, aufrufe } = await start({ route: "vergleich", fahrzeuge: [ALPHA, BRAVO, ECHO], antwort: mitAuswahl });
    const andere = () => aufrufe.length - haushaltAufrufe(aufrufe).length;
    const vorher = andere();
    await klick(haken(el, "Alpha"));
    expect(letzte(aufrufe)).toEqual({ fahrzeuge: ["f1"] });
    expect(karteText(el)).toContain("2.222,00");
    expect(karteText(el)).not.toContain("1.111,00");
    expect(karteText(el)).toContain("01.03.2023 bis 25.12.2026, 1 ");
    expect(karteText(el)).toContain("ausgewählt");
    expect(karteText(el)).not.toContain("1 ausgewählte Fahrzeuge");
    expect(karteText(el)).not.toContain("inaktiv");
    await klick(haken(el, "Bravo"));
    expect(letzte(aufrufe)).toEqual({ fahrzeuge: ["f1", "f2"] });
    expect(karteText(el)).toContain("01.03.2023 bis 25.12.2026, 2 ausgewählte Fahrzeuge");
    expect(karteText(el)).not.toContain("inaktiv");
    expect(andere()).toBe(vorher);
    await klick(haken(el, "Alpha"));
    await klick(haken(el, "Bravo"));
    expect(letzte(aufrufe)).toEqual({});
    expect(karteText(el)).toContain("39.461,95");
    expect(karteText(el)).toContain("5 Fahrzeuge, ohne 1 inaktives");
    expect(karteText(el)).not.toContain("ausgewählt");
  });

  it("test_k1_3 ein ausgeblendetes inaktives Fahrzeug zählt nicht mehr", async () => {
    const { el, aufrufe } = await start({ route: "vergleich", fahrzeuge: [ALPHA, BRAVO, ECHO], antwort: mitAuswahl });
    await inaktive(el);
    await klick(haken(el, "Alpha"));
    await klick(haken(el, "Echo"));
    expect(letzte(aufrufe)).toEqual({ fahrzeuge: ["f1", "f3"] });
    await inaktive(el);
    expect(letzte(aufrufe)).toEqual({ fahrzeuge: ["f1"] });
  });

  it("test_k1_3 eine überholte Antwort zur Auswahl wird verworfen", async () => {
    const erste = aufschiebbar();
    const antwort = (msg) => (msg.fahrzeuge?.length === 1 ? erste.versprechen : mitAuswahl(msg));
    const { el } = await start({ route: "vergleich", antwort });
    await klick(haken(el, "Alpha"));
    await klick(haken(el, "Bravo"));
    expect(karteText(el)).toContain("2.222,00");
    erste.aufloesen(haushaltAntwort({}, { gesamt_cent: 9876500 }));
    await ruhe(8);
    expect(karteText(el)).toContain("2.222,00");
    expect(karteText(el)).not.toContain("98.765,00");
  });
});
