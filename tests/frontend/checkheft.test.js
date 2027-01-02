// Checkheft: Ansicht und Druckansicht. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RECHTE, aufraeumen, aufrufeVon, navLinks, ruhe, setzeRoute, suche, text, wirfFehler } from "./hilfen.js";
import { benziner, knopf, schalter, setze, umschalten } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";

let drucke;

beforeEach(() => {
  vorbereiten();
  drucke = [];
  const fenster = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow").get;
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function () {
    const w = fenster.call(this);
    if (w && !w.ersetzt) {
      w.ersetzt = true;
      w.print = () => drucke.push(this);
      w.focus = () => {};
    }
    return w;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.querySelectorAll("iframe").forEach((r) => r.remove());
  aufraeumen();
});

const eintrag = (id, datum, extra = {}) => ({
  id, datum, km: 20000, unterart: "Inspektion", bezeichnung: `Arbeit ${id}`, durchgefuehrt_von: null,
  material: null, bemerkung: null, positionen: [], betrag_cent: 1000, ...extra,
});
// Übernahme am 04.05.2020: e1 liegt davor, e2 genau auf dem Tag.
const EINTRAEGE = [
  eintrag("e1", "2019-03-10", { km: 8000, betrag_cent: 21000 }),
  eintrag("e2", "2020-05-04", {
    km: 12345,
    unterart: "Reifen",
    material: "Winterreifen 205",
    bemerkung: "mit Auswuchten",
    betrag_cent: 26300,
    positionen: [
      { bezeichnung: "Arbeitszeit", material: null, betrag_cent: 14500 },
      { bezeichnung: "Scheiben", material: "MW-4711", betrag_cent: 11800 },
    ],
  }),
  eintrag("e3", "2021-06-15", { unterart: "Hauptuntersuchung", durchgefuehrt_von: "Prüfstelle Nord", betrag_cent: 12000 }),
  eintrag("e4", "2023-01-20", { km: null, unterart: null, betrag_cent: 8000 }),
];
const DATEN = { e1: "10.03.2019", e2: "04.05.2020", e3: "15.06.2021", e4: "20.01.2023" };

/** Wie der Server: Beträge nur mit Recht auf Finanzdetails. */
const antwort = (rechte, liste = EINTRAEGE) => () => ({
  eintraege: rechte.finanzdetails
    ? structuredClone(liste)
    : liste.map(({ betrag_cent, positionen, ...e }) => ({ ...e, positionen: positionen.map(({ betrag_cent: b, ...p }) => p) })),
});

async function oeffnen({ rechte = RECHTE.admin, eintraege, fahrzeuge, id = "f1", narrow = false, language, einstellungen } = {}) {
  return rahmen({
    route: adr(`checkheft/${id}`),
    rechte,
    narrow,
    fahrzeuge: fahrzeuge ?? [benziner(1), benziner(2)],
    antworten: {
      checkheft: antwort(rechte, eintraege),
      ...(einstellungen === undefined ? {} : { eigene_einstellungen: einstellungen }),
    },
    hass: language ? { language } : {},
  });
}

const gezeigt = (el) => Object.keys(DATEN).filter((id) => text(el).includes(DATEN[id]));
const reihenfolge = (t) => Object.keys(DATEN).filter((id) => t.includes(DATEN[id])).sort((a, b) => t.indexOf(DATEN[a]) - t.indexOf(DATEN[b]));
const zaehle = (t, wort) => t.split(wort).length - 1;
const druckknopf = (el) => knopf(el, "Drucken oder als PDF speichern");

describe("Checkheft, Ansicht", () => {
  it.each(["admin", "erfassen", "finanz", "beides"])("test_p6_Profil %s: Einträge, Kostenschalter nur mit Finanzdetails", async (profil) => {
    const rechte = RECHTE[profil];
    const { el, aufrufe } = await oeffnen({ rechte });
    expect(aufrufeVon(aufrufe, "checkheft").map((a) => a.fahrzeug_id)).toEqual(["f1"]);
    expect(reihenfolge(text(el))).toEqual(["e1", "e2", "e3", "e4"]);
    expect(text(el)).toContain("Checkheft Testwagen 1");
    for (const teil of ["Arbeit e2", "Reifen", "Winterreifen 205", "Arbeitszeit", "Scheiben", "MW-4711", "mit Auswuchten", "Prüfstelle Nord", "Maßnahme", "Durchgeführt von"]) {
      expect(text(el)).toContain(teil);
    }
    expect(text(el)).not.toMatch(/€|Summe seit|NaN|undefined|null/);
    expect(schalter(el, "Kosten zeigen") !== undefined && schalter(el, "Kosten zeigen") !== null).toBe(rechte.finanzdetails);
  });

  it.each(["verwalten", "ohne"])("test_p6_Profil %s: wie bei Fahrzeugen kein Zugriff, kein Abruf", async (profil) => {
    const { el, aufrufe } = await oeffnen({ rechte: RECHTE[profil] });
    expect(aufrufeVon(aufrufe, "checkheft")).toHaveLength(0);
    expect(text(el)).not.toMatch(/Arbeit e\d/);
  });

  it("test_p6_Marke „Vorbesitzer“ nur vor der Übernahme", async () => {
    const { el } = await oeffnen();
    expect(zaehle(text(el), "Vorbesitzer")).toBe(1);
    expect(text(el)).toMatch(/10\.03\.2019\s*Vorbesitzer/);
  });

  it("test_p6_Schalter zeigt Beträge und die Summe ohne Vorbesitzer", async () => {
    const { el } = await oeffnen();
    umschalten(schalter(el, "Kosten zeigen"));
    await ruhe(4);
    for (const teil of ["210,00 €", "263,00 €", "145,00 €", "120,00 €", "80,00 €"]) expect(text(el)).toContain(teil);
    expect(text(el)).toMatch(/Summe seit Übernahme\s*463,00\s*€/);
    umschalten(schalter(el, "Kosten zeigen"));
    await ruhe(4);
    expect(text(el)).not.toContain("€");
  });

  it.each([
    ["Von", "2021-06-15", "", ["e3", "e4"], "200,00"],
    ["Bis", "", "2020-05-04", ["e1", "e2"], "263,00"],
    ["Von und Bis", "2021-01-01", "2022-12-31", ["e3"], "120,00"],
  ])("test_p6_Zeitraum %s grenzt Liste und Summe ein", async (_, von, bis, ids, summe) => {
    const { el } = await oeffnen();
    umschalten(schalter(el, "Kosten zeigen"));
    if (von) setze(el, "Von", von);
    if (bis) setze(el, "Bis", bis);
    await ruhe(4);
    expect(gezeigt(el)).toEqual(ids);
    expect(text(el)).toMatch(new RegExp(`Summe seit Übernahme\\s*${summe}\\s*€`));
  });

  it("test_p6_drei leere Fälle haben je einen eigenen Hinweis", async () => {
    const hinweise = [];
    const leer = await oeffnen({ eintraege: [] });
    expect(druckknopf(leer.el)?.disabled ?? true).toBe(true);
    hinweise.push(text(leer.el));
    aufraeumen();
    const zeitraum = await oeffnen();
    setze(zeitraum.el, "Von", "2030-01-01");
    await ruhe(4);
    expect(gezeigt(zeitraum.el)).toEqual([]);
    expect(druckknopf(zeitraum.el).disabled).toBe(true);
    expect(text(zeitraum.el)).toContain("Zeitraum");
    hinweise.push(text(zeitraum.el));
    aufraeumen();
    const unbekannt = await oeffnen({ id: "gibtesnicht" });
    expect(aufrufeVon(unbekannt.aufrufe, "checkheft")).toHaveLength(0);
    hinweise.push(text(unbekannt.el));
    expect(new Set(hinweise).size).toBe(3);
    expect(hinweise[0]).toContain("Noch nichts");
    expect(hinweise[2]).toMatch(/nicht gefunden/i);
    for (const h of hinweise) expect(h).not.toMatch(/\d{2}\.\d{2}\.\d{4}|undefined/);
  });

  it("test_p6_Handy: Beträge und Summe seit Übernahme mit dem Schalter", async () => {
    const { el } = await oeffnen({ narrow: true });
    expect(text(el)).not.toContain("€");
    umschalten(schalter(el, "Kosten zeigen"));
    await ruhe(4);
    for (const teil of ["210,00 €", "263,00 €", "120,00 €", "80,00 €"]) expect(text(el)).toContain(teil);
    expect(text(el)).toMatch(/Summe seit Übernahme\s*463,00\s*€/);
  });

  it("test_p6_gleiches Datum: nach Kilometerstand, Einträge ohne Kilometerstand bleiben", async () => {
    const tag = (id, km) => eintrag(id, "2021-06-15", { km });
    const { el } = await oeffnen({ eintraege: [tag("o1", null), tag("hoch", 30000), tag("o2", null), tag("tief", 20000)] });
    const t = text(el);
    for (const id of ["o1", "o2", "hoch", "tief"]) expect(t).toContain(`Arbeit ${id}`);
    expect(t.indexOf("Arbeit tief")).toBeLessThan(t.indexOf("Arbeit hoch"));
    expect(t).not.toMatch(/NaN|undefined|null/);
  });

  it.each([[false, true], [true, false]])("test_p6_schmal=%s: Druckschaltfläche nur in der PC-Darstellung", async (narrow, da) => {
    const { el } = await oeffnen({ narrow });
    expect(gezeigt(el)).toEqual(["e1", "e2", "e3", "e4"]);
    expect(Boolean(druckknopf(el))).toBe(da);
  });

  it("test_p6_direkte Adresse, „Zurück“, Navigation und Wechsel des Fahrzeugs", async () => {
    const { el, aufrufe } = await oeffnen();
    const zurueck = suche(el, "a").find((a) => a.getAttribute("aria-label") === "Zurück");
    expect(zurueck.getAttribute("href")).toBe("/car_cost_pilot/fahrzeuge/f1");
    const marken = navLinks(el).filter((a) => a.getAttribute("aria-current") === "page");
    expect(marken.map((a) => a.textContent.trim())).toContain("Fahrzeuge");
    expect(marken.every((a) => a.textContent.trim() === "Fahrzeuge")).toBe(true);
    expect(navLinks(el).some((a) => a.textContent.includes("Checkheft"))).toBe(false);
    setzeRoute(el, "/checkheft/f2");
    await ruhe(8);
    expect(aufrufeVon(aufrufe, "checkheft").at(-1).fahrzeug_id).toBe("f2");
    expect(text(el)).toContain("Checkheft Testwagen 2");
  });
});

/** Drückt die Schaltfläche und liefert den Rahmen der Druckansicht. */
async function drucke1(el) {
  druckknopf(el).click();
  await ruhe(6);
  const alle = document.querySelectorAll("iframe");
  expect(alle).toHaveLength(1);
  return alle[0];
}
// Nur die Liste: die Kopfdaten nennen auch den Tag der Übernahme.
const listentext = (r) => [...r.contentDocument.querySelectorAll("tbody")].map((b) => b.textContent).join(" ");
const seitentext = (r) => r.contentDocument.body.textContent.replace(/\s+/g, " ").trim();
const heute = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

describe("Checkheft, Druckansicht", () => {
  it.each([
    ["ohne Kosten", false, ""],
    ["mit Kosten", true, ""],
    ["mit Zeitraum", false, "2021-01-01"],
    ["mit Kosten und Zeitraum", true, "2021-01-01"],
  ])("test_p7_%s: gleiche Einträge wie die Ansicht, ein Druckaufruf", async (_, kosten, von) => {
    const { el } = await oeffnen();
    if (kosten) umschalten(schalter(el, "Kosten zeigen"));
    if (von) setze(el, "Von", von);
    await ruhe(4);
    const r = await drucke1(el);
    const t = seitentext(r);
    expect(reihenfolge(listentext(r))).toEqual(gezeigt(el));
    expect(drucke).toEqual([r]);
    expect(t.includes("€")).toBe(kosten);
    if (kosten) expect(t).toMatch(new RegExp(`Summe seit Übernahme\\s*${von ? "200,00" : "463,00"}\\s*€`));
    expect(zaehle(t, "Vorbesitzer")).toBe(von ? 0 : 1);
    for (const teil of ["Testwagen 1", "Maßnahme", "Durchgeführt von"]) expect(t).toContain(teil);
    expect(r.contentDocument.title).toBe(`Checkheft Testwagen 1 ${heute()}`);
    expect(r.contentDocument.documentElement.lang).toBe("de");
  });

  it.each([
    ["Von und Bis", "2021-01-01", "2022-12-31", ["01.01.2021", "31.12.2022"]],
    ["nur Bis", "", "2020-12-31", ["31.12.2020"]],
  ])("test_p7_Zeitraum %s steht auf dem Ausdruck", async (_, von, bis, angaben) => {
    const { el } = await oeffnen();
    if (von) setze(el, "Von", von);
    setze(el, "Bis", bis);
    await ruhe(4);
    const r = await drucke1(el);
    expect(reihenfolge(listentext(r))).toEqual(gezeigt(el));
    for (const angabe of angaben) expect(seitentext(r)).toContain(angabe);
    expect(seitentext(r)).not.toMatch(/\{|undefined/);
  });

  it("test_p7_Sprache des Dokuments folgt der Oberfläche", async () => {
    const { el } = await oeffnen({ language: "en" });
    suche(el, "button").find((b) => /PDF/.test(b.textContent)).click();
    await ruhe(6);
    const r = document.querySelector("iframe");
    expect(r.contentDocument.documentElement.lang).toBe("en");
    expect(r.contentDocument.title).toMatch(new RegExp(`Testwagen 1 ${heute()}$`));
    expect(r.contentDocument.title).not.toContain("Checkheft");
    expect(seitentext(r)).not.toMatch(/Maßnahme|Durchgeführt|Vorbesitzer/);
  });

  it("test_p7_HTML in Namen und Einträgen bleibt Text", async () => {
    const boese = "<img src=x onerror=window.__ausgefuehrt=1>";
    const { el } = await oeffnen({
      fahrzeuge: [benziner(1, { name: boese })],
      eintraege: [eintrag("e3", "2021-06-15", { bezeichnung: `<b>x</b>${boese}`, material: boese })],
    });
    const r = await drucke1(el);
    expect(r.contentDocument.querySelectorAll("img")).toHaveLength(0);
    expect(r.contentDocument.title).toContain(boese);
    expect(seitentext(r)).toContain(`<b>x</b>${boese}`);
    expect(window.__ausgefuehrt).toBeUndefined();
  });

  it("test_p7_Rahmen wird nach dem Drucken entfernt; ein zweites Drucken ersetzt ihn", async () => {
    const { el } = await oeffnen();
    const erster = await drucke1(el);
    const zweiter = await drucke1(el);
    expect(zweiter).not.toBe(erster);
    expect(erster.isConnected).toBe(false);
    expect(drucke).toHaveLength(2);
    zweiter.contentWindow.dispatchEvent(new zweiter.contentWindow.Event("afterprint"));
    expect(document.querySelectorAll("iframe")).toHaveLength(0);
  });
});

const schilder = (el, wert) => suche(el, "*").filter((e) => e.childElementCount === 0 && e.textContent.trim() === wert);

describe("Checkheft, Materialien als Schilder", () => {
  const LISTE = [
    eintrag("e1", "2022-01-10", {
      material: "Mahle OC 47, 10W-40, mahle oc 47",
      positionen: [{ bezeichnung: "Dichtsatz", material: "4,5 L,<b>Ring</b>", betrag_cent: 1000 }],
    }),
  ];

  it.each([
    ["admin", false],
    ["erfassen", true],
  ])("test_p19_jedes Material steht als eigenes Schild (%s, schmal: %s)", async (profil, narrow) => {
    const { el } = await oeffnen({ rechte: RECHTE[profil], narrow, eintraege: LISTE });
    for (const teil of ["Mahle OC 47", "10W-40", "4,5 L", "<b>Ring</b>"]) expect(schilder(el, teil), teil).toHaveLength(1);
    expect(schilder(el, "mahle oc 47")).toHaveLength(0);
    expect(suche(el, "b").filter((b) => b.textContent === "Ring")).toHaveLength(0);
  });

  it("test_p19_im Druck bleibt das Material Text", async () => {
    const { el } = await oeffnen({ eintraege: LISTE });
    const r = await drucke1(el);
    expect(seitentext(r)).toContain("Mahle OC 47, 10W-40, mahle oc 47");
    expect(seitentext(r)).toContain("4,5 L,<b>Ring</b>");
    expect([...r.contentDocument.querySelectorAll("b")].map((b) => b.textContent)).not.toContain("Ring");
  });
});

const ALT = ["e1", "e2", "e3", "e4"];
const NEU = ["e4", "e3", "e2", "e1"];
const gespeichert = (wert) => ({ darstellung: "auto", checkheft_sortierung: wert });

describe("Checkheft, Sortierung", () => {
  it.each([
    ["ohne den Schlüssel", { darstellung: "auto" }, ALT],
    ["Abruf schlägt fehl", wirfFehler("unbekannt", "x"), ALT],
    ["alt_neu", gespeichert("alt_neu"), ALT],
    ["neu_alt", gespeichert("neu_alt"), NEU],
  ])("test_p20_%s: Reihenfolge am PC, am Handy und im Druck", async (_, einstellungen, erwartet) => {
    for (const narrow of [false, true]) {
      const { el } = await oeffnen({ narrow, einstellungen });
      expect(reihenfolge(text(el)), `schmal: ${narrow}`).toEqual(erwartet);
      // Gedruckt wird nur in der PC-Darstellung.
      if (!narrow) {
        const r = await drucke1(el);
        expect(reihenfolge(listentext(r)), "Druck").toEqual(erwartet);
        r.remove();
      }
      aufraeumen();
    }
  });

  it.each([
    ["alt_neu", ["Lauf A", "Lauf B", "Lauf C"]],
    ["neu_alt", ["Lauf C", "Lauf B", "Lauf A"]],
  ])("test_p20_%s: Einträge vom gleichen Tag folgen dem Kilometerstand", async (wert, erwartet) => {
    const liste = [
      eintrag("a", "2022-03-01", { km: 100, bezeichnung: "Lauf A" }),
      eintrag("b", "2022-03-01", { km: 200, bezeichnung: "Lauf B" }),
      eintrag("c", "2023-03-01", { km: 300, bezeichnung: "Lauf C" }),
    ];
    const folge = (t) => [...t.matchAll(/Lauf [ABC]/g)].map((m) => m[0]);
    const { el } = await oeffnen({ eintraege: liste, einstellungen: gespeichert(wert) });
    expect(folge(text(el))).toEqual(erwartet);
    const r = await drucke1(el);
    expect(folge(listentext(r))).toEqual(erwartet);
  });

  it.each([
    ["ohne Filter", "", NEU, "463,00", 1],
    ["mit Zeitraum", "2021-01-01", ["e4", "e3"], "200,00", 0],
  ])("test_p20_neueste zuerst %s: Summe und Kennzeichen bleiben", async (_, von, erwartet, summe, vorbesitzer) => {
    const { el } = await oeffnen({ einstellungen: gespeichert("neu_alt") });
    umschalten(schalter(el, "Kosten zeigen"));
    if (von) setze(el, "Von", von);
    await ruhe(4);
    const muster = new RegExp(`Summe seit Übernahme\\s*${summe}\\s*€`);
    expect(reihenfolge(text(el))).toEqual(erwartet);
    expect(text(el)).toMatch(muster);
    expect(zaehle(text(el), "Vorbesitzer")).toBe(vorbesitzer);
    if (vorbesitzer) expect(text(el)).toMatch(/10\.03\.2019\s*Vorbesitzer/);
    const r = await drucke1(el);
    expect(reihenfolge(listentext(r))).toEqual(erwartet);
    expect(seitentext(r)).toMatch(muster);
    expect(zaehle(seitentext(r), "Vorbesitzer")).toBe(vorbesitzer);
  });
});

describe("Darstellung: Karte Checkheft", () => {
  const auswahl = (el) =>
    suche(el, "select").find((s) => [...s.options].some((o) => /Älteste zuerst|Oldest first/i.test(o.textContent)));
  const optionsTexte = (s) => [...s.options].map((o) => o.textContent.trim());

  async function darstellung({ wert, speichern, language } = {}) {
    let stand = wert;
    const r = await rahmen({
      route: adr("verwaltung/darstellung"),
      rechte: RECHTE.admin,
      fahrzeuge: [benziner(1)],
      antworten: {
        checkheft: antwort(RECHTE.admin),
        eigene_einstellungen: () => (stand === undefined ? { darstellung: "auto" } : gespeichert(stand)),
        eigene_einstellung_speichern:
          speichern ??
          ((n) => {
            if (n.schluessel === "checkheft_sortierung") stand = n.wert;
            return {};
          }),
      },
      hass: language ? { language } : {},
    });
    await ruhe(8);
    return r;
  }
  async function waehleText(el, beschriftung) {
    const s = auswahl(el);
    s.value = [...s.options].find((o) => o.textContent.trim() === beschriftung).value;
    s.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    s.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await ruhe(8);
  }
  const gewaehlt = (el) => auswahl(el).selectedOptions[0].textContent.trim();

  it.each([
    [undefined, "Älteste zuerst"],
    ["neu_alt", "Neueste zuerst"],
  ])("test_p20_die Karte zeigt den gespeicherten Wert %s", async (wert, erwartet) => {
    const { el } = await darstellung({ wert });
    expect(suche(el, "h2, h3").map((h) => h.textContent.trim())).toContain("Checkheft");
    expect(optionsTexte(auswahl(el))).toEqual(["Älteste zuerst", "Neueste zuerst"]);
    expect(gewaehlt(el)).toBe(erwartet);
  });

  it("test_p20_die Wahl wird sofort gespeichert und wirkt im Checkheft", async () => {
    const { el, aufrufe } = await darstellung();
    await waehleText(el, "Neueste zuerst");
    expect(aufrufeVon(aufrufe, "eigene_einstellung_speichern").map(({ schluessel, wert }) => [schluessel, wert])).toEqual([
      ["checkheft_sortierung", "neu_alt"],
    ]);
    setzeRoute(el, "/checkheft/f1");
    await ruhe(12);
    expect(reihenfolge(text(el))).toEqual(NEU);
  });

  it("test_p20_scheitert das Speichern, steht wieder der alte Wert da", async () => {
    const { el, aufrufe } = await darstellung({ wert: "alt_neu", speichern: wirfFehler("unbekannt", "x") });
    await waehleText(el, "Neueste zuerst");
    expect(aufrufeVon(aufrufe, "eigene_einstellung_speichern")).toHaveLength(1);
    expect(gewaehlt(el)).toBe("Älteste zuerst");
  });

  it("test_p20_die Auswahl ist auf Englisch beschriftet", async () => {
    const { el } = await darstellung({ language: "en" });
    expect(optionsTexte(auswahl(el))).toEqual(["Oldest first", "Newest first"]);
  });
});
