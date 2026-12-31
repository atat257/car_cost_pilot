// AP7b C3, C4 (mit AP7a C3, C7): Ansicht "Tankungen" mit Liste, Details, Bearbeiten und Löschen.
// Ersetzt tankungen.test.js und luecken-tankungen.test.js.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alleElemente, aufraeumen, aufrufeVon, aufschiebbar, RECHTE, ruhe, suche, text, warte, wirfFehler, energieEintrag, oeffneEintrag } from "./hilfen.js";
import {
  AUSWAHL,
  benziner,
  feld,
  istAn,
  knopf,
  ruecklauf,
  schalter,
  schreibt,
  setze,
  tankung,
  uhr,
  uhrZurueck,
  umschalten,
  chip,
  tippeUndVerlasse,
  waehle,
} from "./hilfen-erfassung.js";
import { abgelehnt, FAELLE, pruefeMeldung } from "./hilfen-kilometer.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";

beforeEach(() => {
  vorbereiten();
  uhr();
});
afterEach(() => {
  uhrZurueck();
  aufraeumen();
});

const tagN = (n) => new Date(Date.UTC(2026, 0, 1 + n, 9, 0)).toISOString().replace(".000Z", "+00:00");
const tasten = (el, name) => suche(el, "button").filter((b) => b.textContent.replace(/\s+/g, " ").trim() === name);
const speicherKnopf = (el) => suche(el, "button").filter((b) => /speichern/i.test(b.textContent)).at(-1);
const labels = (el, name) => suche(el, "label").filter((l) => l.textContent.includes(name));

async function liste(eintraege, { zeilen = [], rechte = RECHTE.admin, antworten = {}, narrow = false, fahrzeuge = [benziner(1)], warteAuf = null } = {}) {
  const r = await rahmen({
    route: adr("tankungen"),
    rechte,
    narrow,
    fahrzeuge,
    antworten: { tankungen: { eintraege }, tankungsliste: { eintraege: zeilen }, ...antworten },
    warteAuf: warteAuf ?? fahrzeuge[0].name ?? "Testwagen 1",
  });
  await ruhe(8);
  return r;
}
async function klick(ziel) {
  ziel.click();
  await ruhe(6);
}

describe("Fahrzeugauswahl", () => {
  it("blendet inaktive Fahrzeuge aus, bietet auch Elektrofahrzeuge an und wählt das erste aktive vor", async () => {
    const fahrzeuge = [
      benziner(2, {}, { ende: "2025-01-01" }),
      benziner(1),
      benziner(3, { kraftstoffart: "strom", antrieb: "elektro" }),
    ];
    const { el, aufrufe } = await liste([], { fahrzeuge, warteAuf: "Testwagen 1" });
    expect(knopf(el, "Testwagen 2")).toBeUndefined();
    expect(knopf(el, "Testwagen 1")).toBeTruthy();
    expect(knopf(el, "Testwagen 3")).toBeTruthy();
    expect(aufrufeVon(aufrufe, "tankungen").map((a) => a.fahrzeug_id)).toEqual(["f1"]);
    expect(aufrufeVon(aufrufe, "tankungsliste").map((a) => a.fahrzeug_id)).toEqual(["f1"]);
  });

  it("eine späte Antwort nach dem Fahrzeugwechsel wird verworfen", async () => {
    const spaet = aufschiebbar();
    const { el } = await liste([], {
      fahrzeuge: [benziner(1), benziner(2)],
      antworten: {
        tankungen: (n) =>
          n.fahrzeug_id === "f1" ? spaet.versprechen : { eintraege: [tankung(2, { id: "z", fahrzeug_id: "f2", kraftstoffsorte: "SORTE-ZWEI" })] },
      },
    });
    await klick(knopf(el, "Testwagen 2"));
    await warte(el, (t) => t.includes("SORTE-ZWEI"));
    spaet.aufloesen({ eintraege: [tankung(1, { kraftstoffsorte: "SORTE-EINS" })] });
    await ruhe(8);
    expect(text(el)).toContain("SORTE-ZWEI");
    expect(text(el)).not.toContain("SORTE-EINS");
  });
});

describe("Liste", () => {
  const viele = Array.from({ length: 120 }, (_, i) =>
    tankung(i + 1, { id: `t${i + 1}`, zeitpunkt: tagN(i + 1), km: 100 + i, kraftstoffsorte: `Eintrag-${String(i + 1).padStart(3, "0")}` }),
  );

  it("zeigt die neuesten 50 zuerst, Weitere anzeigen ergänzt je 50", async () => {
    const { el } = await liste(viele);
    const t = text(el);
    expect(t.indexOf("Eintrag-120")).toBeLessThan(t.indexOf("Eintrag-119"));
    expect(t).toContain("Eintrag-071");
    expect(t).not.toContain("Eintrag-070");
    await klick(knopf(el, "Weitere anzeigen"));
    expect(text(el)).toContain("Eintrag-021");
    expect(text(el)).not.toContain("Eintrag-020");
    await klick(knopf(el, "Weitere anzeigen"));
    expect(text(el)).toContain("Eintrag-001");
    expect(knopf(el, "Weitere anzeigen")).toBeUndefined();
  });

  it("bei genau 50 Einträgen gibt es kein Weitere anzeigen", async () => {
    const { el } = await liste(viele.slice(0, 50));
    expect(text(el)).toContain("Eintrag-050");
    expect(knopf(el, "Weitere anzeigen")).toBeUndefined();
  });

  it("schmal zeigt Einträge ohne Tabelle, PC eine Tabelle mit Spaltenköpfen", async () => {
    const eintraege = [tankung(1, { kraftstoffsorte: "Karte" })];
    const handy = await liste(eintraege, { narrow: true });
    expect(suche(handy.el, "table")).toHaveLength(0);
    expect(text(handy.el)).toContain("Karte");
    aufraeumen();
    const pc = await liste(eintraege, { narrow: false });
    expect(suche(pc.el, "table")).toHaveLength(1);
    const kopf = suche(pc.el, "th").map((h) => h.textContent.replace(/\s+/g, " ").trim().toLowerCase());
    expect(kopf.length).toBeGreaterThanOrEqual(7);
    expect(kopf.join("|")).toContain("bordcomputer");
  });

  it("zeigt die Angaben der Tabelle in der Reihenfolge der Spezifikation", async () => {
    const eintrag = tankung(3, {
      zeitpunkt: "2026-11-20T09:15:00+01:00",
      km: 12345,
      menge_ml: 42100,
      betrag_cent: 6145,
      voll: 0,
      fuellstand_prozent: 60,
      kraftstoffsorte: "Sorte-X",
      land: "CZ",
      waehrung: "CZK",
      original_betrag_cent: 150000,
      kurs_eur: "0.0402",
      anzeige_verbrauch: "7.5",
      tags: ["Tag-Y"],
      merker: ["reset"],
      kommentar: "Kommentar-Z",
    });
    const zeile = ruecklauf({ tankung_id: "t3", nummer: 3, gefahren: 411, cent_je_liter: "146.0", l_100km: "7.20", abweichung: "0.15" });
    const { el } = await liste([eintrag], { zeilen: [zeile] });
    const t = text(el);
    let letzte = -1;
    for (const teil of ["20.11.2026", "12.345", "411", "42,10", "1,46", "61,45", "7,20", "7,5", "0,15", "Sorte-X"]) {
      const stelle = t.indexOf(teil, letzte + 1);
      expect(stelle, `${teil} nach Position ${letzte}`).toBeGreaterThan(letzte);
      letzte = stelle;
    }
    for (const teil of ["Teilbetankung", "Tag-Y", "CZK"]) expect(t, teil).toContain(teil);
  });

  it("Tabelle: Bordcomputer mit Abweichung in eigener Spalte, Füllstand an der Marke, Strich bei fehlenden Werten", async () => {
    const teil = tankung(3, { id: "t3", voll: 0, fuellstand_prozent: 60, anzeige_verbrauch: "7.5" });
    const leer = tankung(2, { id: "t2", voll: 1, fuellstand_prozent: null, anzeige_verbrauch: null });
    const zeilen = [ruecklauf({ tankung_id: "t3", nummer: 3, gefahren: 411, l_100km: "7.20", abweichung: "0.15" }), ruecklauf({ tankung_id: "t2", nummer: 2, gefahren: 300, l_100km: null, abweichung: null })];
    const { el } = await liste([teil, leer], { zeilen });
    const kopf = suche(el, "th").map((h) => h.textContent.replace(/\s+/g, " ").trim().toLowerCase());
    const spalte = (name) => kopf.findIndex((k) => k.includes(name));
    const zellen = suche(el, "tbody tr").map((tr) => suche(tr, "td").map((z) => z.textContent.replace(/\s+/g, " ").trim()));
    const mitTeil = zellen.find((z) => z.join(" ").includes("Teilbetankung"));
    const ohne = zellen.find((z) => !z.join(" ").includes("Teilbetankung"));
    expect(spalte("bordcomputer")).toBeGreaterThan(-1);
    expect(spalte("verbrauch")).toBeGreaterThan(-1);
    expect(mitTeil[spalte("bordcomputer")]).toMatch(/7,50? ?L\/100 km/);
    expect(mitTeil[spalte("bordcomputer")]).toMatch(/0,15 ?L\/100 km/);
    expect(mitTeil.join(" ")).toMatch(/Teilbetankung,?\s*60\s*%/);
    expect(ohne.join(" ")).not.toContain("Teilbetankung");
    expect(ohne[spalte("verbrauch")]).toBe("–");
    expect(ohne[spalte("bordcomputer")]).toBe("–");
  });

  it("der Dialog zeigt alle Werte eines Eintrags, auch Kommentar, Land und Originalbetrag", async () => {
    const eintrag = tankung(3, {
      land: "CZ",
      waehrung: "CZK",
      original_betrag_cent: 150000,
      kurs_eur: "0.0402",
      tags: ["Tag-Y"],
      merker: ["reset"],
      kommentar: "Kommentar-Z",
    });
    const { el } = await liste([eintrag]);
    await oeffneEintrag(el, 0);
    const t = text(el);
    for (const w of ["1.500,00", "CZK", "CZ", "Tag-Y", "Kommentar-Z"]) expect(t, w).toContain(w);
  });

  it.each([true, false])("ein Klick auf die Zeile bzw. den Eintrag öffnet die Details (schmal=%s)", async (narrow) => {
    const { el } = await liste([tankung(1, { kommentar: "Kommentar-Q", kraftstoffsorte: "Sorte-Q" })], { narrow });
    expect(text(el)).not.toContain("Kommentar-Q");
    const ziel = suche(el, narrow ? "span, b" : "td").find((z) => z.textContent.includes("Sorte-Q"));
    await klick(ziel);
    expect(text(el)).toContain("Kommentar-Q");
  });

  it("lässt Leeres weg und zeigt nie null, undefined oder NaN", async () => {
    const { el } = await liste([tankung(1, { kommentar: null, tags: [], merker: [], kraftstoffsorte: null, land: null })]);
    const t = text(el);
    expect(t).not.toMatch(/null|undefined|NaN/);
    expect(t).not.toContain("Teilbetankung");
  });

  it("ordnet berechnete Werte über tankung_id zu, unabhängig von der Reihenfolge", async () => {
    const eintraege = [
      tankung(1, { id: "tA", zeitpunkt: tagN(1) }),
      tankung(2, { id: "tB", zeitpunkt: tagN(2) }),
      tankung(3, { id: "tC", zeitpunkt: tagN(3) }),
    ];
    const zeilen = [
      ruecklauf({ tankung_id: "tA", nummer: 1, gefahren: 311 }),
      ruecklauf({ tankung_id: "tC", nummer: 3, gefahren: 533 }),
      ruecklauf({ tankung_id: "tB", nummer: 2, gefahren: 422 }),
    ];
    const { el } = await liste(eintraege, { zeilen });
    const t = text(el);
    expect(t.indexOf("533")).toBeGreaterThan(-1);
    expect(t.indexOf("533")).toBeLessThan(t.indexOf("422"));
    expect(t.indexOf("422")).toBeLessThan(t.indexOf("311"));
  });

  it.each([
    ["ungueltige_daten", { tankungsliste: wirfFehler("ungueltige_daten") }],
    ["fehlende Zeile", { tankungsliste: { eintraege: [] } }],
  ])("%s: der Beleg erscheint ohne berechnete Werte", async (_n, antworten) => {
    const { el } = await liste([tankung(1, { kraftstoffsorte: "OhneWerte" })], { antworten });
    const t = text(el);
    expect(t).toContain("OhneWerte");
    expect(t).not.toMatch(/null|undefined|NaN/);
  });
});

describe("Spalten und Breite (C4)", () => {
  function stile(el) {
    const teile = [];
    for (const e of alleElemente(el)) {
      if (e.localName === "style") teile.push(e.textContent);
      for (const s of e.shadowRoot?.adoptedStyleSheets ?? []) teile.push([...s.cssRules].map((r) => r.cssText).join("\n"));
    }
    return teile.join("\n");
  }

  it("die Spalte Bordcomputer entfällt unter 1000 px per Container-Abfrage, die Werte stehen im Dialog", async () => {
    const { el } = await liste([tankung(1, { anzeige_verbrauch: "7.5" })]);
    const css = stile(el);
    expect(css).toMatch(/@container[^{]*1000px/);
    await oeffneEintrag(el, 0);
    expect(text(el)).toContain("7,5");
  });

  it("die Tabelle schreibt keine feste Mindestbreite über 700 px vor", async () => {
    const { el } = await liste([tankung(1)]);
    const css = stile(el);
    for (const m of css.matchAll(/min-width:\s*(\d+)px/g)) expect(Number(m[1]), m[0]).toBeLessThanOrEqual(700);
    // Waagerecht rollen darf nur der Bereich einer Tabelle im Dialog; in der Liste kommt er nicht vor.
    expect(css.replace(/\.rollt\s*\{[^}]*\}/g, "")).not.toMatch(/overflow-x:\s*(scroll|auto)/);
    expect(alleElemente(el).filter((e) => e.matches(".rollt, [data-rollt]"))).toEqual([]);
  });
});

describe("Rechte für Bearbeiten und Löschen (eigene und fremde Einträge)", () => {
  const eintraege = [
    tankung(1, { id: "tEigen", zeitpunkt: tagN(1), erstellt_von: "u1" }),
    tankung(2, { id: "tFremd", zeitpunkt: tagN(2), erstellt_von: "u2" }),
  ];
  const VERWALTEN_UND_FINANZ = { verwalten: true, erfassen: false, finanzdetails: true, admin: false };

  // Reihenfolge: neueste zuerst, also zuerst der fremde, dann der eigene Eintrag.
  it.each([
    ["admin", RECHTE.admin, [true, true]],
    ["erfassen", RECHTE.erfassen, [false, true]],
    ["erfassen und finanzdetails", RECHTE.beides, [false, true]],
    ["nur finanzdetails", RECHTE.finanz, [false, false]],
    ["verwalten und finanzdetails", VERWALTEN_UND_FINANZ, [true, true]],
  ])("%s: Bearbeiten und Löschen für fremd/eigen = %j", async (_n, rechte, erwartet) => {
    const { el } = await liste(eintraege, { rechte });
    for (const [i, soll] of erwartet.entries()) {
      await oeffneEintrag(el, i);
      expect(tasten(el, "Bearbeiten").length > 0, `Bearbeiten ${i}`).toBe(soll);
      expect(tasten(el, "Löschen").length > 0, `Löschen ${i}`).toBe(soll);
      const zu = tasten(el, "Schließen")[0] ?? tasten(el, "Abbrechen")[0];
      if (zu) await klick(zu);
      else suche(el, "ccp-dialog").forEach((d) => d.dispatchEvent(new CustomEvent("ccp-schliessen", { bubbles: true, composed: true })));
      await ruhe(4);
    }
  });
});

describe("Bearbeiten", () => {
  const eintraege = [
    tankung(1, { id: "t1", zeitpunkt: tagN(1), kommentar: "K1", kraftstoffsorte: "Altsorte", tags: ["Altlast"] }),
    tankung(2, { id: "t2", zeitpunkt: tagN(2), kommentar: "K2" }),
  ];

  async function oeffneBearbeiten(antworten = {}) {
    const r = await liste(eintraege, { antworten });
    await oeffneEintrag(r.el, 1);
    await klick(tasten(r.el, "Bearbeiten")[0]);
    return r;
  }

  it("sendet nur geänderte Felder", async () => {
    const { el, aufrufe } = await oeffneBearbeiten();
    setze(el, "Kilometerstand", "1500");
    await klick(speicherKnopf(el));
    expect(aufrufeVon(aufrufe, "tankung_speichern")).toEqual([
      { type: "car_cost_pilot/tankung_speichern", werte: { km: 1500 }, eintrag_id: "t1" },
    ]);
  });

  it("ohne Änderung wird nichts gesendet und der Dialog schließt", async () => {
    const { el, aufrufe } = await oeffneBearbeiten();
    await klick(speicherKnopf(el));
    expect(schreibt(aufrufe)).toEqual([]);
    expect(feld(el, "Kilometerstand")).toBeUndefined();
  });

  it("Werte außerhalb der Auswahllisten bleiben wählbar und gehen nicht verloren", async () => {
    const { el, aufrufe } = await oeffneBearbeiten();
    expect(feld(el, "Kraftstoffsorte").value).toBe("Altsorte");
    expect(chip(el, "Altlast")).toBeTruthy();
    setze(el, "Kommentar", "Neu");
    await klick(speicherKnopf(el));
    expect(aufrufeVon(aufrufe, "tankung_speichern")[0].werte).toEqual({ kommentar: "Neu" });
  });

  it("der vorhandene Bordcomputer-Wert füllt das Feld, ein geleertes Feld wird als null gesendet", async () => {
    const r = await liste([tankung(1, { id: "t1", anzeige_verbrauch: "7.5" })]);
    await oeffneEintrag(r.el, 0);
    await klick(tasten(r.el, "Bearbeiten")[0]);
    expect(feld(r.el, "Bordcomputer").value).toMatch(/^7[.,]5/);
    setze(r.el, "Bordcomputer", "");
    await klick(speicherKnopf(r.el));
    expect(aufrufeVon(r.aufrufe, "tankung_speichern")[0].werte).toEqual({ anzeige_verbrauch: null });
  });

  it("ein geänderter Tag wird vollständig gesendet", async () => {
    const { el, aufrufe } = await oeffneBearbeiten();
    await waehle(el, "Tags", AUSWAHL.tags[0]);
    await klick(speicherKnopf(el));
    expect([...aufrufeVon(aufrufe, "tankung_speichern")[0].werte.tags].sort()).toEqual(["Altlast", AUSWAHL.tags[0]].sort());
  });

  it("es gibt immer nur ein Formular", async () => {
    const { el } = await oeffneBearbeiten();
    expect(labels(el, "Kilometerstand")).toHaveLength(1);
  });

  it.each(["unauthorized", "not_found"])("%s beim Bearbeiten: Fehler anzeigen und Liste neu laden", async (code) => {
    const { el, aufrufe } = await oeffneBearbeiten({ tankung_speichern: wirfFehler(code, "Servertext-Fehler") });
    setze(el, "Kilometerstand", "1500");
    await klick(speicherKnopf(el));
    expect(suche(el, '[role="alert"], [role="status"]').length).toBeGreaterThan(0);
    expect(aufrufeVon(aufrufe, "tankungen")).toHaveLength(2);
  });

  it("nach Erfolg schließt der Dialog, die Liste lädt neu und Gespeichert erscheint", async () => {
    const { el, aufrufe } = await oeffneBearbeiten();
    setze(el, "Kilometerstand", "1500");
    await klick(speicherKnopf(el));
    expect(text(el)).toContain("Gespeichert");
    expect(aufrufeVon(aufrufe, "tankungen")).toHaveLength(2);
    expect(feld(el, "Kilometerstand")).toBeUndefined();
  });
});

describe("Bearbeiten: Einträge mit fehlenden Angaben und nur Geändertes", () => {
  async function aendern(eintrag, opts = {}) {
    const r = await liste([eintrag], { rechte: RECHTE.admin, ...opts });
    await oeffneEintrag(r.el, 0);
    await klick(tasten(r.el, "Bearbeiten")[0]);
    return r;
  }
  const gesendet = (aufrufe) => aufrufeVon(aufrufe, "tankung_speichern").map((a) => a.werte);
  const gueltig = (c) => c.getAttribute("aria-invalid") !== "true";
  const chf = () => tankung(1, { waehrung: "CHF", original_betrag_cent: 5000, kurs_eur: 1.05, betrag_cent: 5250 });

  it.each([
    ["null", null],
    ["nicht vorhanden", undefined],
  ])("Felder mit %s bleiben leer und werden nicht verändert gesendet", async (_n, leer) => {
    const eintrag = tankung(1, {
      km: leer,
      anzeige_verbrauch: leer,
      original_betrag_cent: leer,
      kurs_eur: leer,
      kraftstoffsorte: leer,
      land: leer,
      waehrung: leer,
      kommentar: leer,
      tags: leer,
      merker: leer,
    });
    const { el, aufrufe } = await aendern(eintrag);
    expect(feld(el, "Kilometerstand").value).toBe("");
    expect(feld(el, "Bordcomputer").value).toBe("");
    expect(feld(el, "Land").value).toBe("");
    expect(feld(el, "Währung").value).toBe("");
    expect(feld(el, "Kommentar").value).toBe("");
    setze(el, "Kilometerstand", "1500");
    await klick(speicherKnopf(el));
    expect(gesendet(aufrufe)).toEqual([{ km: 1500 }]);
  });

  it("leere Land- und Währungsangaben dürfen leer bleiben, bei vorhandenen Angaben nicht", async () => {
    const { el, aufrufe } = await aendern(tankung(1));
    await tippeUndVerlasse(el, "Land", "");
    await tippeUndVerlasse(el, "Währung", "");
    expect(gueltig(feld(el, "Land"))).toBe(false);
    expect(gueltig(feld(el, "Währung"))).toBe(false);
    await klick(speicherKnopf(el));
    for (const w of gesendet(aufrufe)) expect([w.land, w.waehrung]).not.toContain("");
  });

  it("eine unveränderte Fremdwährung sendet nur das geänderte Feld", async () => {
    const { el, aufrufe } = await aendern(chf());
    setze(el, "Kilometerstand", "1500");
    await klick(speicherKnopf(el));
    expect(gesendet(aufrufe)).toEqual([{ km: 1500 }]);
  });

  it("ein geänderter Gesamtpreis in der Fremdwährung sendet Original und Betrag", async () => {
    const { el, aufrufe } = await aendern(chf());
    setze(el, "Gesamtpreis", "100,00");
    await klick(speicherKnopf(el));
    const w = gesendet(aufrufe)[0];
    expect(w.original_betrag_cent).toBe(10000);
    expect(w.betrag_cent).toBe(10500);
  });

  it("Datum oder Uhrzeit geändert sendet nur den Zeitpunkt", async () => {
    const { el, aufrufe } = await aendern(tankung(1));
    setze(el, "Uhrzeit", "08:15");
    await klick(speicherKnopf(el));
    expect(Object.keys(gesendet(aufrufe)[0])).toEqual(["zeitpunkt"]);
  });

  it("Vollgetankt wird gesendet, gespeicherte Merker bleiben unverändert", async () => {
    const merker = ["reset", "km_geschaetzt"];
    const { el, aufrufe } = await aendern(tankung(1, { merker }));
    for (const fehlt of ["Angaben geschätzt", "Bordcomputer zurückgesetzt"]) expect(schalter(el, fehlt), fehlt).toBeFalsy();
    umschalten(schalter(el, "Vollgetankt"));
    await ruhe(3);
    await klick(speicherKnopf(el));
    const w = gesendet(aufrufe)[0];
    expect(w.voll).toBe(0);
    expect(w.merker ?? merker).toEqual(merker);
  });

  it("Verwerfen schließt den Dialog ohne Befehl", async () => {
    const { el, aufrufe } = await aendern(tankung(1));
    setze(el, "Kilometerstand", "1500");
    await klick(knopf(el, "Abbrechen"));
    await klick(knopf(el, "Verwerfen"));
    expect(schreibt(aufrufe)).toEqual([]);
    expect(feld(el, "Kilometerstand")).toBeUndefined();
  });

  it("ein Fehler ohne Text des Servers zeigt den allgemeinen Hinweis", async () => {
    const { el } = await aendern(tankung(1), { antworten: { tankung_speichern: { __fehler: { code: "ungueltige_daten" } } } });
    setze(el, "Kilometerstand", "1500");
    await klick(speicherKnopf(el));
    expect(text(el)).toContain("Interner Fehler");
  });

  it.each(["unauthorized", "not_found"])("%s ohne Text des Servers bleibt verständlich", async (code) => {
    const { el } = await aendern(tankung(1), { antworten: { tankung_speichern: wirfFehler(code) } });
    setze(el, "Kilometerstand", "1500");
    await klick(speicherKnopf(el));
    expect(suche(el, '[role="alert"], [role="status"]').length).toBeGreaterThan(0);
  });
});

describe("Löschen in zwei Schritten", () => {
  const eintraege = [tankung(1, { id: "t1", kommentar: "Weg" })];

  async function oeffneLoeschen(antworten = {}) {
    const spion = vi.spyOn(window, "confirm").mockReturnValue(true);
    const r = await liste(eintraege, { antworten });
    await oeffneEintrag(r.el, 0);
    await klick(tasten(r.el, "Löschen")[0]);
    return { ...r, spion };
  }

  it("fragt in der Seite, ohne Browserdialog und ohne Befehl", async () => {
    const { el, aufrufe, spion } = await oeffneLoeschen();
    expect(text(el)).toContain("In den Papierkorb?");
    expect(knopf(el, "Ja, löschen")).toBeTruthy();
    expect(knopf(el, "Abbrechen")).toBeTruthy();
    expect(aufrufeVon(aufrufe, "tankung_loeschen")).toEqual([]);
    expect(spion).not.toHaveBeenCalled();
  });

  it("Abbrechen schließt die Rückfrage ohne Befehl", async () => {
    const { el, aufrufe } = await oeffneLoeschen();
    await klick(knopf(el, "Abbrechen"));
    expect(text(el)).not.toContain("In den Papierkorb?");
    expect(schreibt(aufrufe)).toEqual([]);
  });

  it("Ja, löschen sendet tankung_loeschen und lädt die Liste neu", async () => {
    const { el, aufrufe, spion } = await oeffneLoeschen();
    await klick(knopf(el, "Ja, löschen"));
    expect(aufrufeVon(aufrufe, "tankung_loeschen")).toEqual([{ type: "car_cost_pilot/tankung_loeschen", eintrag_id: "t1" }]);
    expect(aufrufeVon(aufrufe, "tankungen")).toHaveLength(2);
    expect(spion).not.toHaveBeenCalled();
  });

  it.each(["unauthorized", "not_found"])("%s beim Löschen: Fehler anzeigen und Liste neu laden", async (code) => {
    const { el, aufrufe, spion } = await oeffneLoeschen({ tankung_loeschen: wirfFehler(code, "Servertext-Fehler") });
    await klick(knopf(el, "Ja, löschen"));
    expect(suche(el, '[role="alert"], [role="status"]').length).toBeGreaterThan(0);
    expect(aufrufeVon(aufrufe, "tankungen")).toHaveLength(2);
    expect(spion).not.toHaveBeenCalled();
  });
});

describe("Ladefehler und Randfälle", () => {
  it("zeigt den Text des Servers, wenn die Belege nicht geladen werden können", async () => {
    const { el } = await liste([], { antworten: { tankungen: wirfFehler("ungueltige_daten", "Belege kaputt") } });
    expect(text(el)).toContain("Belege kaputt");
  });

  it("meldet fehlende Verbindung, wenn die Antwort keine Einträge enthält", async () => {
    const { el } = await liste([], { antworten: { tankungen: {} } });
    expect(text(el)).toContain("Keine Verbindung zu Home Assistant.");
  });

  it.each([
    ["die berechneten Werte nicht geladen werden", wirfFehler("ungueltige_daten", "Werte kaputt")],
    ["die berechneten Werte ohne Einträge antworten", {}],
  ])("zeigt die Belege weiter, wenn %s", async (_n, antwort) => {
    const { el } = await liste([tankung(1, { kraftstoffsorte: "Beleg bleibt" })], { antworten: { tankungsliste: antwort } });
    expect(text(el)).toContain("Beleg bleibt");
  });

  it("lässt fehlende Währung, unbekannte Merker und fehlende Tags leer", async () => {
    const e = tankung(1, { original_betrag_cent: 10500, waehrung: null, merker: ["unbekannter_merker"], tags: undefined });
    const { el } = await liste([e], { zeilen: [ruecklauf({ gefahren: null })] });
    await oeffneEintrag(el, 0);
    expect(text(el)).toContain("105,00");
    expect(text(el)).not.toMatch(/unbekannter_merker|null|undefined|NaN/);
  });

  it.each([true, false])("Einträge mit fehlenden Werten werden angezeigt (schmal=%s)", async (narrow) => {
    const e = tankung(1, { km: null, betrag_cent: null, kraftstoffsorte: "Karte", land: null, merker: undefined });
    const { el } = await liste([e], { narrow });
    expect(text(el)).toContain("Karte");
    expect(text(el)).not.toMatch(/null|undefined|NaN/);
  });

  it("Löschen mit Fehler ohne Servertext zeigt den internen Fehler und lädt nicht neu", async () => {
    const { el, aufrufe } = await liste([tankung(1)], {
      antworten: { tankung_loeschen: { __fehler: { code: "ungueltige_daten" } } },
    });
    await oeffneEintrag(el, 0);
    await klick(tasten(el, "Löschen")[0]);
    await klick(knopf(el, "Ja, löschen"));
    expect(text(el)).toContain("Interner Fehler. Details im Protokoll von Home Assistant.");
    expect(aufrufeVon(aufrufe, "tankungen")).toHaveLength(1);
  });

  it("ohne Fahrzeug erscheint der Hinweis, dass noch keine Fahrzeuge erfasst sind", async () => {
    const r = await rahmen({
      route: adr("tankungen"),
      fahrzeuge: [],
      antworten: { fahrzeuge: { eintraege: [] } },
      warteAuf: "Noch keine Fahrzeuge erfasst.",
    });
    expect(text(r.el)).toContain("Noch keine Fahrzeuge erfasst.");
  });

  it("wählt kein Fahrzeug vor, wenn alle inaktiv sind, und zeigt keine Liste", async () => {
    const { el, aufrufe } = await liste([], { fahrzeuge: [benziner(2, {}, { ende: "2025-01-01" })], warteAuf: "Energie" });
    expect(aufrufeVon(aufrufe, "tankungen")).toEqual([]);
    expect(text(el)).not.toContain("Noch keine Tankungen erfasst.");
  });
});

describe("Symbolknöpfe in den Tabellenzeilen (PC)", () => {
  const symbol = (el, name) => suche(el, "button").filter((b) => b.getAttribute("aria-label") === name);

  it("Bearbeiten und Löschen haben aria-label und title", async () => {
    const { el } = await liste([tankung(1)]);
    for (const name of ["Bearbeiten", "Löschen"]) {
      const k = symbol(el, name);
      expect(k.length).toBeGreaterThan(0);
      expect(k[0].getAttribute("title")).toBe(name);
    }
  });

  it("der Stift öffnet den Dialog Bearbeiten, der Korb eine Rückfrage ohne Löschen", async () => {
    const r = await liste([tankung(1)]);
    await klick(symbol(r.el, "Bearbeiten")[0]);
    expect(suche(r.el, "ccp-dialog").length).toBeGreaterThan(0);
    suche(r.el, "ccp-dialog")[0].dispatchEvent(new CustomEvent("ccp-schliessen", { bubbles: true, composed: true }));
    await ruhe(6);
    await klick(symbol(r.el, "Löschen")[0]);
    expect(suche(r.el, "ccp-dialog").length).toBeGreaterThan(0);
    expect(aufrufeVon(r.aufrufe, "tankung_loeschen")).toHaveLength(0);
  });

  it("ohne Recht fehlen die Symbolknöpfe", async () => {
    const { el } = await liste([tankung(1)], { rechte: RECHTE.finanz });
    expect(symbol(el, "Bearbeiten")).toHaveLength(0);
    expect(symbol(el, "Löschen")).toHaveLength(0);
  });
});

describe("Wiederanzeige der Ansicht", () => {
  async function wiederEinhaengen(el) {
    const ansicht = suche(el, "ccp-tankungen")[0];
    const eltern = ansicht.parentNode;
    ansicht.remove();
    eltern.appendChild(ansicht);
    await ruhe(10);
  }
  const fahrzeugeBeimZweitenMal = (zweite) => {
    let n = 0;
    return () => {
      n += 1;
      return { eintraege: n === 1 ? [benziner(1)] : zweite };
    };
  };

  it("behält das gewählte Fahrzeug, wenn es weiter vorhanden ist", async () => {
    const { el, aufrufe } = await liste([], { rechte: RECHTE.finanz, antworten: { fahrzeuge: fahrzeugeBeimZweitenMal([benziner(1)]) } });
    await wiederEinhaengen(el);
    expect(aufrufeVon(aufrufe, "fahrzeuge")).toHaveLength(2);
    expect(text(el)).toContain("Testwagen 1");
  });

  it("wählt das erste aktive Fahrzeug, wenn das gewählte nicht mehr vorhanden ist", async () => {
    const { el, aufrufe } = await liste([], { rechte: RECHTE.finanz, antworten: { fahrzeuge: fahrzeugeBeimZweitenMal([benziner(2)]) } });
    await wiederEinhaengen(el);
    expect(aufrufeVon(aufrufe, "tankungen").map((a) => a.fahrzeug_id)).toEqual(["f1", "f2"]);
  });

  it("wählt nichts, wenn das gewählte Fahrzeug fehlt und nur inaktive vorhanden sind", async () => {
    const { el, aufrufe } = await liste([], {
      rechte: RECHTE.finanz,
      antworten: { fahrzeuge: fahrzeugeBeimZweitenMal([benziner(2, {}, { ende: "2025-01-01" })]) },
    });
    await wiederEinhaengen(el);
    expect(aufrufeVon(aufrufe, "tankungen").map((a) => a.fahrzeug_id)).toEqual(["f1"]);
    expect(text(el)).not.toContain("Testwagen 2");
  });
});

describe("Maskierung fremder Texte", () => {
  const BOESE = '<img src=x onerror="window.__x=1">';

  it("zeigt Kommentar, Tags, Sorte, Fahrzeugnamen und Listen nur als Text", async () => {
    const fz = benziner(1, { name: BOESE });
    const eintrag = tankung(1, { kommentar: BOESE, tags: [BOESE], kraftstoffsorte: BOESE });
    const { el } = await liste([eintrag], {
      fahrzeuge: [fz],
      antworten: {
        auswahllisten: { ...AUSWAHL, tags: [BOESE], kraftstoffsorten: { benzin: [BOESE], diesel: [], lpg: [], cng: [] } },
      },
    });
    await oeffneEintrag(el, 0);
    await klick(tasten(el, "Bearbeiten")[0]);
    expect(suche(el, "img")).toHaveLength(0);
    expect(window.__x).toBeUndefined();
    expect(text(el)).toContain(BOESE);
  });
});

describe("Verbrauch aus dem Füllstand und ausgeschlossene Zwischenstücke", () => {
  const zeile = (extra) =>
    ruecklauf({ tankung_id: "t3", nummer: 3, gefahren: 300, cent_je_liter: "146.0", l_100km: null, abweichung: null, ...extra });
  const eintrag = (extra = {}) => tankung(3, { zeitpunkt: "2026-11-20T09:15:00+01:00", km: 12345, fuellstand_prozent: 60, ...extra });
  const mitTank = [benziner(1, { tankvolumen_ml: 50000 })];

  it("test_p04_naeherung_in_der_liste_mit_zeichen_titel_und_text_fuer_screenreader", async () => {
    const { el } = await liste([eintrag()], { zeilen: [zeile({ l_100km: "6.40", aus_fuellstand: true })], fahrzeuge: mitTank });
    expect(text(el)).toContain("6,40 L/100 km");
    const erklaert = suche(el, "span").filter((s) => s.getAttribute("title") === "aus Füllstand berechnet");
    expect(erklaert.length).toBeGreaterThan(0);
    expect(erklaert[0].textContent).toContain("aus Füllstand berechnet");
  });

  it.each([
    ["km_nicht_positiv", "Kilometerstand unplausibel"],
    ["fuellstand_nicht_plausibel", "Füllstand unplausibel"],
  ])("test_p04_ausgeschlossen_%s_steht_in_worten", async (grund, wort) => {
    const { el } = await liste([eintrag()], { zeilen: [zeile({ ausgeschlossen: grund })], fahrzeuge: mitTank });
    expect(text(el)).toContain(wort);
  });

  it("test_p04_fuellstand_ohne_tankvolumen_nennt_den_grund", async () => {
    const { el } = await liste([eintrag()], { zeilen: [zeile({})], fahrzeuge: [benziner(1, { tankvolumen_ml: null })] });
    expect(text(el)).toContain("Tankvolumen fehlt");
  });

  it("test_p04_nur_fuellstand_vorher_ohne_tankvolumen_nennt_den_grund", async () => {
    const nurVorher = eintrag({ voll: 0, fuellstand_prozent: null, fuellstand_vorher_prozent: 20 });
    const { el } = await liste([nurVorher], { zeilen: [zeile({})], fahrzeuge: [benziner(1, { tankvolumen_ml: null })] });
    expect(text(el)).toContain("Tankvolumen fehlt");
  });

  it("test_p04_naeherung_ist_auch_in_den_details_benannt", async () => {
    const { el } = await liste([eintrag()], { zeilen: [zeile({ l_100km: "6.40", aus_fuellstand: true })], fahrzeuge: mitTank });
    await oeffneEintrag(el, 0);
    const [dialog] = suche(el, "ccp-dialog");
    expect(text(dialog)).toContain("6,40 L/100 km");
    expect(text(dialog)).toContain("aus Füllstand berechnet");
  });
});

// AP7c-K2 A2, C6: Tankungen und Ladevorgänge in der Ansicht "Energie".
describe("Energie mit Ladevorgängen", () => {
  const phev = () => benziner(1, { antrieb: "phev" });
  const elektro = () => benziner(1, { kraftstoffart: "strom", antrieb: "elektro" });
  const ladung = (n, extra = {}) => ({
    id: `l${n}`,
    fahrzeug_id: "f1",
    start: tagN(n),
    km: 12000 + n,
    wh_gemessen: 20000,
    betrag_cent: 800,
    soc_vor: 20,
    soc_nach: 80,
    ladeart: "ac",
    herkunft: "manuell",
    anzeige_verbrauch: 17.5,
    tags: ["Urlaub"],
    merker: [],
    kommentar: `Säule ${n}`,
    erstellt_von: "u1",
    ...extra,
  });
  // Antwort des Befehls ladungsliste zu den Ladungen; "werte" überschreibt einzelne Spalten je Nummer.
  const ladungsliste = (ladungen, werte = {}) => ({
    eintraege: ladungen.map((l, i) => ({
      nummer: i + 1,
      ladung_id: l.id,
      gefahren: 300,
      wh: l.wh_gemessen,
      cent_je_kwh: l.wh_gemessen ? String((l.betrag_cent * 1000) / l.wh_gemessen) : null,
      kwh_100km: null,
      ausgeschlossen: null,
      abweichung: null,
      ...werte[l.id],
    })),
  });
  const antwortenLaden = (ladungen, werte) => ({ ladungen: { eintraege: ladungen }, ladungsliste: ladungsliste(ladungen, werte) });
  const beide = (tankungen, ladungen, { werte, ...extra } = {}) =>
    liste(tankungen, { fahrzeuge: [phev()], antworten: antwortenLaden(ladungen, werte), ...extra });
  const nurStrom = (ladungen, { werte, antworten, ...extra } = {}) =>
    liste([], { fahrzeuge: [elektro()], antworten: { ...antwortenLaden(ladungen, werte), ...antworten }, ...extra });
  const eine = () => [tankung(1, { zeitpunkt: tagN(1), kraftstoffsorte: "SORTE-TANK" })];

  it("test_p6_Ladung eines Ladestopps: „–“ mit „zusammen mit der nächsten Ladung“", async () => {
    const SATZ = "zusammen mit der nächsten Ladung";
    const { el } = await nurStrom([ladung(2), ladung(1)], { werte: { l1: { ausgeschlossen: "ladestopp" }, l2: { kwh_100km: 18.4 } } });
    const merkmal = (a) => suche(el, `[${a}]`).map((e) => e.getAttribute(a));
    expect(merkmal("title").some((t) => t.includes(SATZ))).toBe(true);
    expect([text(el), ...merkmal("aria-label")].join(" ")).toContain(SATZ);
    expect(text(el)).toContain("–");
    expect(text(el)).not.toContain("ladestopp");
  });

  it("test_p6_Eintrag einer Ladung im Ladestopp: Verbrauch „– (zusammen mit der nächsten Ladung)“", async () => {
    const { el } = await nurStrom([ladung(1)], { werte: { l1: { ausgeschlossen: "ladestopp" } } });
    await oeffneEintrag(el);
    const dialog = suche(el, "ccp-dialog").at(-1);
    expect(text(dialog).replace(/\s+/g, " ")).toContain("– (zusammen mit der nächsten Ladung)");
    expect(text(dialog)).not.toContain("ladestopp");
  });

  it("test_p5_Eintrag eines inaktiven Fahrzeugs öffnen, bearbeiten und speichern", async () => {
    const alt = benziner(2, {}, { ende: "2025-01-01" });
    const { el, aufrufe } = await liste([tankung(1, { fahrzeug_id: "f2", zeitpunkt: "2024-11-05T08:00:00+01:00" })], {
      fahrzeuge: [benziner(1), alt],
      antworten: { tankung_speichern: { id: "t1" } },
    });
    schalter(el, "Inaktive Fahrzeuge anzeigen").click();
    await ruhe(8);
    suche(el, "button[aria-pressed]").find((b) => b.textContent.includes("Testwagen 2")).click();
    await ruhe(8);
    await oeffneEintrag(el);
    await klick(knopf(el, "Bearbeiten"));
    setze(el, "Kommentar", "Nachtrag");
    await klick(knopf(el, "Speichern"));
    expect(aufrufeVon(aufrufe, "tankung_speichern")).toHaveLength(1);
    expect(aufrufeVon(aufrufe, "tankung_speichern")[0]).toMatchObject({ werte: { kommentar: "Nachtrag" } });
  });

  it("Plug-in-Hybrid: eine Liste nach Datum mit Art je Eintrag, Filter und kein Hinweis zu fehlenden Stromkosten", async () => {
    const { el } = await beide(eine(), [ladung(2), ladung(0, { kommentar: "früher", tags: ["Alt"] })]);
    const t = text(el);
    expect(t).not.toContain("Stromkosten zählen noch nicht");
    expect(t.indexOf("Urlaub")).toBeLessThan(t.indexOf("SORTE-TANK"));
    expect(t.indexOf("SORTE-TANK")).toBeLessThan(t.indexOf("Alt"));
    expect(t).toContain("20,00 kWh");
    expect(t).toContain("0,40 €/kWh");
    expect(t).toContain("20 % – 80 %");
    expect(t).toContain("Ladevorgang");

    await klick(knopf(el, "Ladungen"));
    expect(text(el)).not.toContain("SORTE-TANK");
    expect(text(el)).toContain("Urlaub");
    expect(knopf(el, "Neuer Ladevorgang")).toBeTruthy();
    await klick(knopf(el, "Tankungen"));
    expect(text(el)).toContain("SORTE-TANK");
    expect(text(el)).not.toContain("Urlaub");
    await klick(knopf(el, "Alle"));
    expect(text(el)).toContain("SORTE-TANK");
    expect(text(el)).toContain("Urlaub");
  });

  it("die Einzelansicht eines Ladevorgangs zeigt Ladestand, Ladeart und Preis je kWh", async () => {
    const { el } = await nurStrom([ladung(1)]);
    await oeffneEintrag(el);
    const t = text(el);
    for (const wort of ["Ladestand", "20 % – 80 %", "Ladeart", "AC", "17,5", "Preis je kWh", "0,40 €/kWh", "Säule 1"]) {
      expect(t).toContain(wort);
    }
  });

  it("Liste und Einzelansicht beschriften den Bordcomputerwert eines Ladevorgangs", async () => {
    const { el } = await nurStrom([ladung(1)]);
    expect(text(el)).toContain("Bordcomputer");
    await oeffneEintrag(el);
    expect(suche(el, "dt").map((d) => d.textContent.trim())).toContain("Bordcomputer");
  });

  const loeschKnoepfe = (el) =>
    suche(el, "button").filter((b) => [b.getAttribute("aria-label"), b.textContent.trim()].includes("Löschen"));

  it("Elektrofahrzeug: nur Ladevorgänge, kein Filter, Neu öffnet das Formular für Strom", async () => {
    const { el, aufrufe } = await nurStrom([ladung(1)]);
    expect(aufrufeVon(aufrufe, "tankungen")).toEqual([]);
    expect(knopf(el, "Tankungen")).toBeUndefined();
    expect(text(el)).toContain("Preis je kWh");
    await klick(knopf(el, "Neuer Ladevorgang"));
    expect(labels(el, "Ladeart").length).toBeGreaterThan(0);
    expect(labels(el, "Kraftstoffsorte")).toHaveLength(0);
  });

  it("ohne Ladevorgänge steht ein eigener Leertext", async () => {
    const { el } = await nurStrom([]);
    expect(text(el)).toContain("Noch keine Ladevorgänge erfasst.");
  });

  it("fehlende Angaben bleiben leer und erscheinen nicht als null oder NaN", async () => {
    const leer = {
      km: null,
      wh_gemessen: null,
      betrag_cent: null,
      soc_vor: null,
      soc_nach: null,
      ladeart: null,
      anzeige_verbrauch: null,
      tags: null,
      merker: null,
      kommentar: null,
    };
    const { el } = await nurStrom([ladung(1, leer), ladung(2, { soc_vor: null })]);
    expect(text(el)).toContain("– – 80 %");
    expect(text(el)).not.toMatch(/undefined|NaN|null/);
  });

  it("Einträge aus der Lade-Integration sind gekennzeichnet und nicht löschbar", async () => {
    const { el } = await nurStrom([ladung(1, { herkunft: "integration" })]);
    expect(text(el)).toContain("aus Lade-Integration");
    expect(loeschKnoepfe(el)).toHaveLength(0);
    await oeffneEintrag(el);
    expect(loeschKnoepfe(el)).toHaveLength(0);
  });

  it("Löschen eines Ladevorgangs sendet ladung_loeschen", async () => {
    const { el, aufrufe } = await nurStrom([ladung(1)], {
      antworten: { ladungen: { eintraege: [ladung(1)] }, ladung_loeschen: {} },
    });
    await oeffneEintrag(el);
    await klick(tasten(el, "Löschen")[0]);
    await klick(knopf(el, "Ja, löschen"));
    expect(aufrufeVon(aufrufe, "ladung_loeschen")).toEqual([{ type: "car_cost_pilot/ladung_loeschen", eintrag_id: "l1" }]);
    expect(aufrufeVon(aufrufe, "tankung_loeschen")).toEqual([]);
  });

  const symbolKnopf = (el, name) => suche(el, "button").find((b) => b.getAttribute("aria-label") === name);

  it("Bearbeiten eines Ladevorgangs öffnet das Formular für Strom", async () => {
    const { el } = await beide(eine(), [ladung(2)]);
    await klick(knopf(el, "Ladungen"));
    await klick(symbolKnopf(el, "Bearbeiten"));
    expect(labels(el, "Ladeart").length).toBeGreaterThan(0);
    expect(labels(el, "Kraftstoffsorte")).toHaveLength(0);
  });

  it("Neu beim Plug-in-Hybrid wählt die Art im Dialog", async () => {
    const { el } = await beide(eine(), []);
    await klick(knopf(el, "Neue Tankung"));
    expect(labels(el, "Kraftstoffsorte").length).toBeGreaterThan(0);
    await klick(knopf(el, "Ladevorgang"));
    expect(labels(el, "Ladeart").length).toBeGreaterThan(0);
    expect(labels(el, "Kraftstoffsorte")).toHaveLength(0);
  });

  it("Neu bei gesetztem Filter Ladungen öffnet den Ladevorgang ohne weitere Wahl", async () => {
    const { el } = await beide(eine(), [ladung(2)]);
    await klick(knopf(el, "Ladungen"));
    await klick(knopf(el, "Neuer Ladevorgang"));
    expect(labels(el, "Ladeart").length).toBeGreaterThan(0);
    expect(tasten(el, "Ladevorgang")).toHaveLength(0);
  });

  it.each(["Enter", " "])("am Handy öffnet die Taste „%s“ die Einzelansicht", async (key) => {
    const { el } = await beide(eine(), [ladung(2)], { narrow: true });
    const eintrag = suche(el, '[role="button"]').find((k) => k.textContent.includes("Urlaub"));
    expect(eintrag.textContent).toContain("20 % – 80 %");
    eintrag.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    await ruhe(4);
    expect(text(el)).not.toContain("Säule 2");
    eintrag.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    await ruhe(6);
    expect(text(el)).toContain("Säule 2");
  });

  it("schlägt das Laden der Ladevorgänge fehl, steht der Grund da", async () => {
    const { el } = await nurStrom([], { antworten: { ladungen: wirfFehler("ungueltige_daten", "Servertext-Laden") } });
    expect(text(el)).toContain("Servertext-Laden");
  });

  it("Merker eines Ladevorgangs stehen als Text in der Einzelansicht", async () => {
    const { el } = await nurStrom([ladung(1, { merker: ["reset", "km_geschaetzt"] })]);
    await oeffneEintrag(el);
    expect(text(el)).toContain("Bordcomputer zurückgesetzt");
    expect(text(el)).toMatch(/geschätzt/);
  });

  it("ein unbekannter Merker eines Ladevorgangs erscheint nicht in der Einzelansicht", async () => {
    const { el } = await nurStrom([ladung(1, { merker: ["unbekannter_merker"] })]);
    await oeffneEintrag(el);
    expect(text(el)).not.toMatch(/unbekannter_merker|undefined|null/);
  });

  const voll = () => ladung(1, { soc_vor: null, soc_nach: 100 });
  const bearbeite = async () => {
    const r = await nurStrom([voll()], { antworten: { ladungen: { eintraege: [voll()] }, ladung_speichern: { id: "l1" } } });
    await klick(symbolKnopf(r.el, "Bearbeiten"));
    expect(istAn(schalter(r.el, "Vollgeladen")), "voll geladener Eintrag").toBe(true);
    return r;
  };

  it("test_p7_Bearbeiten eines Ladevorgangs sendet nur Geändertes mit der Kennung", async () => {
    const { el, aufrufe } = await bearbeite();
    setze(el, "Menge", "25");
    await ruhe(3);
    await klick(speicherKnopf(el));
    const [gesendet] = aufrufeVon(aufrufe, "ladung_speichern");
    expect(gesendet.eintrag_id).toBe("l1");
    expect(gesendet.werte.wh_gemessen).toBe(25000);
    for (const unveraendert of ["km", "soc_nach", "ladeart", "start", "kommentar"]) expect(gesendet.werte, unveraendert).not.toHaveProperty(unveraendert);
  });

  it("test_p13_Vollgeladen beim Bearbeiten ausschalten löscht keinen Bordcomputerwert", async () => {
    const { el, aufrufe } = await bearbeite();
    umschalten(schalter(el, "Vollgeladen"));
    await ruhe(3);
    expect(feld(el, "Ab Reset").value).toMatch(/^17[,.]5$/);
    setze(el, "Menge", "25");
    await ruhe(3);
    await klick(speicherKnopf(el));
    const [gesendet] = aufrufeVon(aufrufe, "ladung_speichern");
    expect(gesendet.eintrag_id).toBe("l1");
    expect(gesendet.werte.anzeige_verbrauch).not.toBeNull();
  });

  const zellen = (el) => suche(el, "tbody tr").map((tr) => suche(tr, "td").map((z) => z.textContent.replace(/\s+/g, " ").trim()));
  const spalte = (el, name) =>
    suche(el, "th")
      .map((h) => h.textContent.replace(/\s+/g, " ").trim().toLowerCase())
      .findIndex((k) => k.includes(name));
  const zeileMit = (el, teil) => zellen(el).find((z) => z.join(" ").includes(teil));

  it("test_p8_Elektro: Spalte Verbrauch mit Einheit, Grund bei ausgeschlossenen Teilstücken", async () => {
    const { el } = await nurStrom([1, 2, 3, 4].map((n) => ladung(n, { kommentar: `K${n}`, tags: [`Marke${n}`] })), {
      werte: {
        l1: { kwh_100km: "19.50" },
        l2: { ausgeschlossen: "km_nicht_positiv" },
        l3: { ausgeschlossen: "energie_nicht_positiv" },
      },
    });
    const i = spalte(el, "verbrauch");
    expect(i).toBeGreaterThan(-1);
    expect(zeileMit(el, "Marke1")[i]).toContain("19,5");
    expect(zeileMit(el, "Marke2")[i]).toContain("Kilometerstand unplausibel");
    expect(zeileMit(el, "Marke3")[i]).toContain("Ladestand unplausibel");
    expect(zeileMit(el, "Marke4")[i]).toBe("–");
  });

  it("test_p8_Plug-in-Hybrid: bei Ladungen kein Verbrauch, Kilometer seit dem vorigen Eintrag derselben Art", async () => {
    const { el } = await beide(eine(), [ladung(2)], { zeilen: [ruecklauf({ tankung_id: "t1", nummer: 1, gefahren: 411, l_100km: "7.20" })] });
    const geladen = zeileMit(el, "Urlaub");
    const getankt = zeileMit(el, "SORTE-TANK");
    expect(geladen[spalte(el, "verbrauch")]).toBe("–");
    expect(geladen.join(" ")).toMatch(/\+\s*300\s*km/);
    expect(getankt.join(" ")).toMatch(/\+\s*411\s*km/);
  });

  it("test_p8_Menge und Preis je kWh kommen aus ladungsliste", async () => {
    const { el } = await nurStrom([ladung(1)], { werte: { l1: { wh: 25000, cent_je_kwh: "32" } } });
    expect(text(el)).toContain("25,00 kWh");
    expect(text(el)).toContain("0,32 €/kWh");
    expect(text(el)).not.toContain("0,40 €/kWh");
    await oeffneEintrag(el);
    expect(text(el)).not.toContain("0,40 €/kWh");
  });

  it.each([
    ["abweichend", 22000, true],
    ["gleich", 20000, false],
  ])("test_p8_Einzelansicht: gemessene und abgerechnete Menge %s", async (_n, abgerechnet, beideMengen) => {
    const { el } = await nurStrom([ladung(1, { wh_abgerechnet: abgerechnet })]);
    await oeffneEintrag(el);
    const namen = suche(el, "dt").map((d) => d.textContent.trim());
    expect(namen.includes("Gemessen")).toBe(beideMengen);
    expect(namen.includes("Abgerechnet")).toBe(beideMengen);
    if (beideMengen) expect(text(el)).toContain("22,00 kWh");
  });

  it.each([
    ["ab Laden", { anzeige_verbrauch: null, anzeige_ab_laden: "18.0" }, "-1.50", [/18,0/, /[−-]\s?1,5/], [/ab Reset/]],
    ["nur ab Reset", { anzeige_verbrauch: "16.5", anzeige_ab_laden: null }, null, [/16,5/, /ab Reset/], [/[−+]\s?\d/]],
    ["beide", { anzeige_verbrauch: "16.5", anzeige_ab_laden: "18.0" }, "-1.50", [/18,0/, /[−-]\s?1,5/], [/16,5/, /ab Reset/]],
    ["kein Wert", { anzeige_verbrauch: null, anzeige_ab_laden: null }, null, [/^–$/], [/\d/]],
  ])("test_p8_Spalte Bordcomputer: %s", async (_n, felder, abweichung, da, weg) => {
    const { el } = await nurStrom([ladung(1, felder)], { werte: { l1: { abweichung } } });
    const i = spalte(el, "bordcomputer");
    expect(i).toBeGreaterThan(-1);
    const zelle = zeileMit(el, "Urlaub")[i];
    for (const muster of da) expect(zelle).toMatch(muster);
    for (const muster of weg) expect(zelle).not.toMatch(muster);
  });

  it("test_p8_Einzelansicht zeigt beide Bordcomputerwerte und den Reset", async () => {
    const { el } = await nurStrom([ladung(1, { anzeige_verbrauch: "16.5", anzeige_ab_laden: "18.0", anzeige_reset_km: 11987 })]);
    await oeffneEintrag(el);
    const t = text(el);
    for (const wort of ["16,5", "18,0", "11.987"]) expect(t).toContain(wort);
    expect(t).toMatch(/ab Reset/i);
    expect(t).toMatch(/ab Laden/i);
    expect(t).toMatch(/zurückgesetzt bei/i);
  });

  it("test_p8_am Handy steht der Verbrauch mit Einheit beim Eintrag", async () => {
    const { el } = await nurStrom([ladung(1)], { narrow: true, werte: { l1: { kwh_100km: "19.50" } } });
    const eintrag = suche(el, '[role="button"]').find((k) => k.textContent.includes("Urlaub"));
    expect(eintrag.textContent.replace(/\s+/g, " ")).toMatch(/19,5 kWh\/100 km/);
  });

  it("test_p8_ohne berechnete Werte erscheinen die Ladevorgänge trotzdem", async () => {
    const { el } = await nurStrom([ladung(1, { soc_vor: 11, soc_nach: 80 })], {
      antworten: { ladungsliste: wirfFehler("nicht_bereit", "Servertext") },
    });
    const t = text(el);
    expect(t).toContain("Urlaub");
    expect(t).not.toMatch(/null|undefined|NaN|Servertext/);
    expect(suche(el, '[role="alert"]')).toEqual([]);
  });

  it.each([
    ["Elektro", nurStrom],
    ["Plug-in-Hybrid", (l, o) => beide([], l, o)],
  ])("test_p8_am Handy folgt der Ladestand nach der Ladeart, nicht beim Verbrauch (%s)", async (_n, oeffnen) => {
    const { el } = await oeffnen([ladung(1, { soc_vor: 11, soc_nach: 80 })], { narrow: true });
    const eintrag = suche(el, '[role="button"]').find((k) => k.textContent.includes("Urlaub"));
    expect(eintrag.textContent.replace(/\s+/g, " ")).toContain("AC, 11 % – 80 %");
  });
});

describe("Tankung bearbeiten: Kilometerstand passt nicht zum Datum", () => {
  it("test_p4_der eigene Eintrag wird bei der Frage nach dem Rahmen genannt", async () => {
    const [wort, art, rahmenAntwort] = FAELLE[1];
    const r = await liste([tankung(1)], { antworten: abgelehnt("tankung_speichern", rahmenAntwort) });
    await oeffneEintrag(r.el, 0);
    await klick(tasten(r.el, "Bearbeiten")[0]);
    setze(r.el, "Kilometerstand", "1500");
    await klick(speicherKnopf(r.el));
    await pruefeMeldung(r.el, r.aufrufe, { wort, art, km: "1500", gesendet: { tabelle: "tankung", eintrag_id: "t1" } });
  });
});

import { JAHRE_AN, anzahlText, jahre, klappe, offeneJahre } from "./hilfen-jahre.js";

describe("Energie nach Jahren zusammengefasst", () => {
  const phev = () => [benziner(1, { antrieb: "phev" })];
  const tank = (nr, zeitpunkt) => tankung(nr, { zeitpunkt });
  const lade = (nr, start) => ({
    id: `l${nr}`, fahrzeug_id: "f1", start, km: 1000 * nr + 500, wh_gemessen: 10000, betrag_cent: 500,
    soc_vor: null, soc_nach: null, erstellt_von: "u1", tags: [],
  });
  const oeffne = (tankungen, ladungen = [], opts = {}) =>
    liste(tankungen, {
      fahrzeuge: phev(),
      ...opts,
      antworten: { ...JAHRE_AN, ladungen: { eintraege: ladungen }, ...opts.antworten },
    });
  const daten = (el, ...tage) => tage.filter((t) => text(el).includes(t));

  it.each([false, true])("test_p2_Balken je Jahr, aktuelles offen (schmal=%s)", async (narrow) => {
    const { el } = await oeffne(
      [tank(1, "2025-03-03T10:00:00+01:00"), tank(2, "2026-02-02T10:00:00+01:00")],
      [lade(1, "2026-05-05T10:00:00+02:00")],
      { narrow },
    );
    expect(jahre(el)).toEqual(["2026", "2025"]);
    expect(offeneJahre(el)).toEqual(["2026"]);
    expect(anzahlText(el, 2026)).toBe("2 Einträge");
    expect(anzahlText(el, 2025)).toBe("1 Eintrag");
    expect(daten(el, "05.05.2026", "02.02.2026", "03.03.2025")).toEqual(["05.05.2026", "02.02.2026"]);
    await klappe(el, 2025);
    expect(daten(el, "03.03.2025")).toEqual(["03.03.2025"]);
  });

  it.each([false, true])("test_p2_50 Zeilen je Jahr, „Weitere anzeigen“ wirkt nur dort (schmal=%s)", async (narrow) => {
    const reihe = (anzahl, ab, jahrZahl) =>
      Array.from({ length: anzahl }, (_, i) => tank(ab + i, `${jahrZahl}-04-04T10:00:00+02:00`));
    const { el } = await oeffne([...reihe(51, 1, 2026), ...reihe(52, 101, 2025)], [], { narrow });
    // Jede Zeile zeigt ihr Datum genau einmal; die Balken nennen keines.
    const anzahl = () => (text(el).match(/04\.04\.202[56]/g) ?? []).length;
    expect(anzahl()).toBe(50);
    expect(tasten(el, "Weitere anzeigen")).toHaveLength(1);
    await klappe(el, 2025);
    expect(anzahl()).toBe(100);
    expect(tasten(el, "Weitere anzeigen")).toHaveLength(2);
    await klick(tasten(el, "Weitere anzeigen")[0]);
    expect(anzahl()).toBe(101);
    expect(tasten(el, "Weitere anzeigen")).toHaveLength(1);
  });

  it("test_p2_31.12. 23:30 UTC zählt zum neuen Jahr (Tankung und Ladevorgang)", async () => {
    uhr("2027-01-05T12:00:00+01:00");
    const { el } = await oeffne(
      [tank(1, "2026-12-31T23:30:00+00:00"), tank(2, "2026-06-06T10:00:00+02:00")],
      [lade(1, "2026-12-31T23:40:00+00:00")],
    );
    expect(jahre(el)).toEqual(["2027", "2026"]);
    expect(anzahlText(el, 2027)).toBe("2 Einträge");
    expect(anzahlText(el, 2026)).toBe("1 Eintrag");
    expect(offeneJahre(el)).toEqual(["2027"]);
  });

  it("test_p2_Art ohne Eintrag im aktuellen Jahr: das letzte davor", async () => {
    const { el } = await oeffne([tank(1, "2026-02-02T10:00:00+01:00")], [lade(1, "2024-05-05T10:00:00+02:00")]);
    await klick(knopf(el, "Ladungen"));
    expect(jahre(el)).toEqual(["2024"]);
    expect(offeneJahre(el)).toEqual(["2024"]);
  });
});
