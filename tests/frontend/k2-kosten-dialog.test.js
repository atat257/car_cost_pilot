// Dialog „Neuer Kostenposten“: Fahrzeugwahl und „Regelmäßig wiederholen“. Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aufraeumen, aufrufeVon, RECHTE, suche, text, wirfFehler } from "./hilfen.js";
import { benziner, feld, istAn, knopf, ruhe, schalter, setze, uhr, uhrZurueck, umschalten, waehle } from "./hilfen-erfassung.js";
import { kategorieWaehlen, kostenOeffnen, posten, positionTaste } from "./hilfen-kosten.js";
import { kostenDialog, vorbereiten } from "./hilfen-ap7b.js";
import { abgelehnt, FAELLE, pruefeMeldung } from "./hilfen-kilometer.js";

const WIEDERHOLEN = "Regelmäßig wiederholen";
const REGELFELDER = ["Rhythmus", "Fälligkeitstag", "Ende", "Modus"];
const VERTEILEN = "Kosten über den Zeitraum verteilen";
const ZEITRAUM = "Betrag gilt für einen Zeitraum";

/** Das Formular des offenen Dialogs. */
const formular = (el) => suche(el, "form").at(-1);

/** Weder selbst noch über einen Vorfahren ausgeblendet. */
function sichtbar(knoten) {
  for (let k = knoten; k; k = k.parentNode ?? k.host) if (k.hidden === true) return false;
  return Boolean(knoten);
}
const sichtbaresFeld = (el, name) => {
  const c = feld(el, name);
  return c !== undefined && sichtbar(c);
};

/** Genau ein sichtbarer Schalter zum Zeitraum, im erwarteten Zustand; „verteilen“ gibt es nicht. */
function einZeitraumSchalter(el, an) {
  const alle = suche(el, "input[type=checkbox], [role=switch], [role=checkbox]").filter((s) =>
    [s.getAttribute("aria-label"), ...[...(s.labels ?? [])].map((l) => l.textContent), s.closest("label")?.textContent]
      .some((name) => name?.includes("Zeitraum")),
  );
  expect(alle).toHaveLength(1);
  expect(schalter(el, ZEITRAUM)).toBe(alle[0]);
  expect(sichtbar(alle[0])).toBe(true);
  expect(istAn(alle[0])).toBe(an);
  expect(schalter(el, VERTEILEN)).toBeUndefined();
  return alle[0];
}

const wahlTasten = (wurzel, fahrzeuge) =>
  fahrzeuge.map((f) =>
    suche(wurzel, "button").find((b) => b.hasAttribute("aria-pressed") && b.textContent.includes(f.name)),
  );

async function einschalten(el) {
  const s = schalter(el, WIEDERHOLEN);
  expect(s).toBeDefined();
  umschalten(s);
  await ruhe(5);
}

async function ausfuellen(el, { kategorie = "versicherung", betrag = "510,00" } = {}) {
  setze(el, "Datum", "2026-12-07");
  kategorieWaehlen(el, kategorie);
  await ruhe(3);
  setze(el, "Bezeichnung", "Beitrag Beispiel");
  setze(el, "Betrag", betrag);
  await ruhe(3);
}

async function speichern(el) {
  knopf(el, "Speichern").click();
  await ruhe(10);
}

const antworten = { regel_speichern: { id: "r9", gebucht: 1 } };

beforeEach(() => {
  vorbereiten();
  uhr();
});
afterEach(() => {
  uhrZurueck();
  aufraeumen();
});

describe("Kostenliste am Handy", () => {
  it("test_p12_AB-76 Bezeichnung und Anzahl der Positionen sind getrennt", async () => {
    const zeile = posten(1, {
      bezeichnung: "Räderwechsel",
      positionen: [
        { bezeichnung: "Montage", betrag_cent: 2500 },
        { bezeichnung: "Auswuchten", betrag_cent: 2500 },
      ],
    });
    const { el } = await kostenOeffnen({ zeilen: [zeile], narrow: true });
    const eintrag = suche(el, "*")
      .filter((k) => k.textContent.includes("Räderwechsel") && k.textContent.includes("2 Positionen"))
      .at(-1);
    expect(eintrag).toBeDefined();
    expect(eintrag.textContent).toMatch(/Räderwechsel\s+2 Positionen/);
  });
});

describe("Kostendialog: Fahrzeugwahl", () => {
  it("test_p12_AB-71 die Wahl im Dialog sieht aus wie in der Ansicht und bestimmt das Fahrzeug", async () => {
    const fahrzeuge = [benziner(1), benziner(2)];
    const { el, aufrufe } = await kostenDialog({ fahrzeuge, rechte: RECHTE.admin, antworten });
    const imDialog = wahlTasten(formular(el), fahrzeuge);
    expect(imDialog.every(Boolean)).toBe(true);
    expect(imDialog.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    const gruppe = imDialog[0].closest('[role="group"], [role="radiogroup"]');
    expect(gruppe).not.toBeNull();
    const inAnsicht = suche(el, '[role="group"], [role="radiogroup"]').find(
      (g) => g !== gruppe && wahlTasten(g, fahrzeuge).every(Boolean),
    );
    expect(inAnsicht).toBeDefined();
    expect(gruppe.getAttribute("class")).toBe(inAnsicht.getAttribute("class"));
    expect(imDialog.map((b) => b.getAttribute("class"))).toEqual(
      wahlTasten(inAnsicht, fahrzeuge).map((b) => b.getAttribute("class")),
    );

    imDialog[1].click();
    await ruhe(5);
    await einschalten(el);
    await ausfuellen(el);
    await speichern(el);
    expect(aufrufeVon(aufrufe, "regel_speichern")[0].werte.fahrzeug_id).toBe("f2");
  });
});

describe("Kostendialog: Regelmäßig wiederholen", () => {
  it("ohne Datum und beim Ausschalten bleibt der Fälligkeitstag, wie er war", async () => {
    const { el } = await kostenDialog({ rechte: RECHTE.admin });
    kategorieWaehlen(el, "versicherung");
    await ruhe(3);
    const schalte = async () => {
      umschalten(schalter(el, WIEDERHOLEN));
      await ruhe(5);
    };
    setze(el, "Datum", "2026-03-17");
    await ruhe(3);
    await schalte();
    expect(feld(el, "Fälligkeitstag").value).toBe("17");
    await schalte();
    setze(el, "Datum", "");
    await ruhe(3);
    await schalte();
    expect(istAn(schalter(el, WIEDERHOLEN))).toBe(true);
    expect(feld(el, "Fälligkeitstag").value).toBe("17");
  });

  it("ein Fälligkeitstag außerhalb von 1 bis 31 wird am Feld gemeldet und nicht gespeichert", async () => {
    const { el, aufrufe } = await kostenDialog({ rechte: RECHTE.admin });
    setze(el, "Datum", "2026-03-17");
    kategorieWaehlen(el, "versicherung");
    await ruhe(3);
    umschalten(schalter(el, WIEDERHOLEN));
    await ruhe(5);
    setze(el, "Fälligkeitstag", "32");
    await ruhe(3);
    knopf(el, "Speichern").click();
    await ruhe(8);
    expect(text(el)).toContain("Bitte einen Tag von 1 bis 31 eingeben.");
    expect(aufrufeVon(aufrufe, "regel_speichern")).toHaveLength(0);
  });

  it("test_p12_AB-75 Admins sehen den Schalter, ausgeschaltet", async () => {
    const { el } = await kostenDialog({ rechte: RECHTE.admin });
    const s = schalter(el, WIEDERHOLEN);
    expect(s).toBeDefined();
    expect(istAn(s)).toBe(false);
    for (const name of REGELFELDER) expect(sichtbaresFeld(el, name), name).toBe(false);
  });

  it.each(["erfassen", "beides"])("test_p12_AB-75 ohne Verwaltungsrecht (%s) gibt es den Schalter nicht", async (rolle) => {
    const { el } = await kostenDialog({ rechte: RECHTE[rolle] });
    expect(sichtbaresFeld(el, "Bezeichnung")).toBe(true);
    expect(schalter(el, WIEDERHOLEN)).toBeUndefined();
  });

  it("test_p12_AB-75 beim Bearbeiten eines Postens steht der Schalter ausgeschaltet da", async () => {
    const { el } = await kostenOeffnen({ zeilen: [posten(1)], rechte: RECHTE.admin });
    suche(el, "td").find((z) => z.textContent.includes("Posten 1")).click();
    await ruhe(8);
    knopf(el, "Bearbeiten").click();
    await ruhe(8);
    expect(feld(el, "Bezeichnung")?.value).toBe("Posten 1");
    const s = schalter(el, WIEDERHOLEN);
    expect(s).toBeDefined();
    expect(istAn(s)).toBe(false);
    for (const name of REGELFELDER) expect(sichtbaresFeld(el, name), name).toBe(false);
  });

  it("test_p12_AB-75 eingeschaltet erscheinen die Regelfelder, Fälligkeitstag aus dem Datum", async () => {
    const { el } = await kostenDialog({ rechte: RECHTE.admin });
    setze(el, "Datum", "2026-12-07");
    kategorieWaehlen(el, "versicherung");
    await ruhe(3);
    await einschalten(el);
    for (const name of REGELFELDER) expect(sichtbaresFeld(el, name), name).toBe(true);
    expect(feld(el, "Fälligkeitstag").value).toBe("7");
    einZeitraumSchalter(el, true);
  });

  it("test_p12_AB-75 eingeschaltet entfallen Positionen, Werkstatt, Material und Kilometerstand", async () => {
    const { el } = await kostenDialog({ rechte: RECHTE.admin });
    kategorieWaehlen(el, "wartung");
    await ruhe(3);
    const weg = ["Kilometerstand", "Durchgeführt von"];
    for (const name of weg) expect(sichtbaresFeld(el, name), name).toBe(true);
    expect(sichtbar(positionTaste(el))).toBe(true);
    await einschalten(el);
    for (const name of weg) expect(sichtbaresFeld(el, name), name).toBe(false);
    const taste = positionTaste(el);
    expect(taste === undefined || !sichtbar(taste)).toBe(true);
  });

  it("test_p12_AB-75 Speichern sendet genau eine Regel, keinen Kostenposten, und meldet die Buchungen", async () => {
    const { el, aufrufe } = await kostenDialog({ rechte: RECHTE.admin, antworten: { regel_speichern: { id: "r9", gebucht: 3 } } });
    await ausfuellen(el);
    await einschalten(el);
    await speichern(el);
    const regeln = aufrufeVon(aufrufe, "regel_speichern");
    expect(regeln).toHaveLength(1);
    // „kostenposten“ liest die Liste; jeder schreibende Befehl „kostenposten_…“ würde den ersten Posten doppelt buchen.
    expect(aufrufe.filter((a) => /\/kostenposten_(?!vorschlaege)/.test(a.type))).toEqual([]);
    expect(regeln[0].werte).toMatchObject({
      fahrzeug_id: "f1",
      kategorie: "versicherung",
      bezeichnung: "Beitrag Beispiel",
      start: "2026-12-07",
      faelligkeitstag: 7,
      betraege: [{ ab: "2026-12-07", betrag_cent: 51000 }],
    });
    expect(text(el)).toContain("Regel angelegt, 3 Posten gebucht");
  });

  it.each(["einnahme", "einnahme_energie"])(
    "test_p12_AB-75 eine Einnahme (%s) wird als Regel mit negativem Betrag gesendet",
    async (kategorie) => {
      const { el, aufrufe } = await kostenDialog({ rechte: RECHTE.admin, antworten });
      await einschalten(el);
      await ausfuellen(el, { kategorie, betrag: "20,00" });
      await speichern(el);
      const regeln = aufrufeVon(aufrufe, "regel_speichern");
      expect(regeln).toHaveLength(1);
      expect(regeln[0].werte.kategorie).toBe(kategorie);
      expect(regeln[0].werte.betraege).toEqual([{ ab: "2026-12-07", betrag_cent: -2000 }]);
      expect(aufrufe.filter((a) => /\/kostenposten_(?!vorschlaege)/.test(a.type))).toEqual([]);
    },
  );
});

async function bearbeiten(zeile, optionen = {}) {
  const r = await kostenOeffnen({ zeilen: [zeile], rechte: RECHTE.admin, ...optionen });
  suche(r.el, "td").find((z) => z.textContent.includes("Posten 1")).click();
  await ruhe(8);
  knopf(r.el, "Bearbeiten").click();
  await ruhe(8);
  return r;
}

describe("Kostenposten: Kilometerstand passt nicht zum Datum", () => {
  it.each(FAELLE.slice(0, 2))("test_p4_neuer Posten: Meldung „waren es %s“ (%s) am Feld", async (wort, art, rahmenAntwort) => {
    const { el, aufrufe } = await kostenDialog({ rechte: RECHTE.admin, antworten: abgelehnt("kostenposten_speichern", rahmenAntwort) });
    await ausfuellen(el, { kategorie: "wartung" });
    setze(el, "Kilometerstand", "900");
    await speichern(el);
    expect(feld(el, "Bezeichnung").value).toBe("Beitrag Beispiel");
    await pruefeMeldung(el, aufrufe, { wort, art, km: "900" });
  });

  it.each(FAELLE.slice(0, 2))("test_p4_Posten bearbeiten: Meldung „waren es %s“ (%s), eigener Eintrag genannt", async (wort, art, rahmenAntwort) => {
    const { el, aufrufe } = await bearbeiten(posten(1, { kategorie: "wartung", km: 800 }), {
      antworten: abgelehnt("kostenposten_speichern", rahmenAntwort),
    });
    setze(el, "Kilometerstand", "900");
    await speichern(el);
    await pruefeMeldung(el, aufrufe, { wort, art, km: "900", gesendet: { tabelle: "kostenposten", eintrag_id: "k1" } });
  });
});

const NAECHSTE = "Nächste Fälligkeit";
const ZU_FRUEH = "Muss nach dem Datum dieses Postens liegen.";
const SOFORT = "Bis heute fällige Termine werden sofort gebucht.";

async function waehleRhythmus(el, name) {
  const c = feld(el, "Rhythmus");
  if (c?.tagName === "SELECT") {
    const option = [...c.options].find((o) => o.textContent.trim() === name);
    expect(option, `Rhythmus ${name}`).toBeDefined();
    c.value = option.value;
    c.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    c.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  } else if (c && c.type !== "radio") {
    await waehle(el, "Rhythmus", name);
  } else {
    knopf(el, name).click();
  }
  await ruhe(3);
}

async function eingeben(el, name, wert) {
  setze(el, name, wert);
  await ruhe(3);
}

/** Öffnet den Posten zum Bearbeiten und schaltet die Wiederholung ein. */
async function regelZumPosten(datum, optionen) {
  uhr("2026-12-29T10:00:00Z");
  const r = await bearbeiten(posten(1, { datum, bezeichnung: "Posten 1" }), optionen);
  await einschalten(r.el);
  return r;
}

describe("Regel aus einem vorhandenen Posten", () => {
  it.each([
    ["2026-01-15", "jährlich", undefined, "2027-01-15"],
    ["2026-10-31", "monatlich", undefined, "2026-12-31"],
    ["2025-11-30", "vierteljährlich", undefined, "2027-02-28"],
    ["2026-12-29", "monatlich", undefined, "2027-01-29"],
    ["2027-01-05", "monatlich", undefined, "2027-02-05"],
    ["2024-02-29", "jährlich", undefined, "2027-02-28"],
    ["2026-12-15", "monatlich", "1", "2027-01-01"],
  ])("test_p6_Vorbelegung %s %s (Tag %s) ergibt %s", async (datum, rhythmus, tag, erwartet) => {
    const { el } = await regelZumPosten(datum);
    await waehleRhythmus(el, rhythmus);
    if (tag) await eingeben(el, "Fälligkeitstag", tag);
    expect(feld(el, "Erste Fälligkeit")).toBeUndefined();
    expect(feld(el, NAECHSTE).value).toBe(erwartet);
    expect(text(el)).toContain("Dieser Posten bleibt bestehen");
    for (const name of ["Datum", "Bezeichnung", "Betrag", "Kilometerstand"]) expect(sichtbaresFeld(el, name), name).toBe(true);
  });

  it.each([
    ["ohne Anzahl Monate", "andere Anzahl Monate", null],
    ["ohne Datum", "monatlich", "Datum"],
    ["ohne Fälligkeitstag", "monatlich", "Fälligkeitstag"],
  ])("test_p6_%s bleibt die nächste Fälligkeit leer", async (_fall, rhythmus, leeren) => {
    const { el } = await regelZumPosten("2026-01-15");
    await waehleRhythmus(el, rhythmus);
    if (leeren) await eingeben(el, leeren, "");
    expect(feld(el, NAECHSTE).value).toBe("");
  });

  it("test_p6_N2 eine sehr große Anzahl Monate lässt das Formular bedienbar", async () => {
    const { el } = await regelZumPosten("2026-01-15");
    await waehleRhythmus(el, "andere Anzahl Monate");
    await eingeben(el, "Anzahl Monate", "2");
    expect(feld(el, NAECHSTE).value).toBe("2027-01-15");
    await eingeben(el, "Anzahl Monate", "9999999");
    // Die Anzeige folgt der Eingabe: der Vorschlag zu zwei Monaten bleibt nicht stehen.
    expect(feld(el, NAECHSTE).value).not.toBe("2027-01-15");
    // Nach der Korrektur der Eingabe rechnet das Formular wieder.
    await eingeben(el, "Anzahl Monate", "3");
    expect(feld(el, NAECHSTE).value).toBe("2027-01-15");
  });

  it.each([
    ["regel_start", ZU_FRUEH],
    ["regel_vorhanden", "Wird von einer Regel gebucht. Rhythmus und Betrag stehen unter Einstellungen → Regeln."],
  ])("test_p5_Ablehnung %s wird in Worten gemeldet", async (grund, meldung) => {
    const { el } = await regelZumPosten("2026-01-15", { antworten: { kostenposten_speichern: wirfFehler("ungueltige_daten", grund) } });
    await waehleRhythmus(el, "monatlich");
    await speichern(el);
    expect(text(el)).toContain(meldung);
    expect(text(el)).not.toContain(grund);
  });

  it("test_p6_ein von Hand geändertes Datum bleibt stehen", async () => {
    const { el } = await regelZumPosten("2026-01-15");
    await eingeben(el, NAECHSTE, "2027-03-03");
    await waehleRhythmus(el, "vierteljährlich");
    await eingeben(el, "Fälligkeitstag", "9");
    await eingeben(el, "Datum", "2026-02-20");
    expect(feld(el, NAECHSTE).value).toBe("2027-03-03");
  });

  it("test_p6_Datum nicht nach dem Posten wird am Feld gemeldet, nichts wird gesendet", async () => {
    const { el, aufrufe } = await regelZumPosten("2026-01-15");
    await eingeben(el, NAECHSTE, "2026-01-15");
    await speichern(el);
    expect(text(el)).toContain(ZU_FRUEH);
    expect(aufrufeVon(aufrufe, "kostenposten_speichern")).toHaveLength(0);
  });

  it("test_p6_Hinweis bei fälligem Datum, genau ein Befehl mit Posten und Regel", async () => {
    const { el, aufrufe } = await regelZumPosten("2026-01-15", { antworten: { kostenposten_speichern: { id: "k1", gebucht: 2 } } });
    await waehleRhythmus(el, "monatlich");
    expect(text(el)).not.toContain(SOFORT);
    await eingeben(el, NAECHSTE, "2026-12-29");
    expect(text(el)).toContain(SOFORT);
    await speichern(el);
    const gesendet = aufrufeVon(aufrufe, "kostenposten_speichern");
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0]).toMatchObject({ eintrag_id: "k1", regel: { start: "2026-12-29", intervall_monate: 1 } });
    expect(gesendet[0].regel).not.toHaveProperty("fahrzeug_id");
    expect(gesendet[0].regel).not.toHaveProperty("erzeugt_bis");
    expect(aufrufeVon(aufrufe, "regel_speichern")).toHaveLength(0);
    expect(text(el)).toContain("Regel angelegt, 2 Posten gebucht");
  });

  it("test_p6_ein Posten aus einer Regel hat keinen Schalter, sondern den Hinweis", async () => {
    const { el } = await bearbeiten(posten(1, { regel_id: "r1" }));
    expect(schalter(el, WIEDERHOLEN)).toBeUndefined();
    expect(text(el)).toContain("Wird von einer Regel gebucht. Rhythmus und Betrag stehen unter Einstellungen → Regeln.");
  });

  it("test_p6_ohne Verwaltungsrecht gibt es den Schalter beim Bearbeiten nicht", async () => {
    const { el } = await bearbeiten(posten(1), { rechte: RECHTE.beides });
    expect(feld(el, "Bezeichnung")?.value).toBe("Posten 1");
    expect(schalter(el, WIEDERHOLEN)).toBeUndefined();
  });
});

describe("Ein Schalter „Betrag gilt für einen Zeitraum“", () => {
  const regel = (aufrufe) => aufrufeVon(aufrufe, "regel_speichern")[0].werte;
  const ohneVonBis = (el) => {
    for (const name of ["von", "bis"]) expect(sichtbaresFeld(el, name), name).toBe(false);
  };

  it.each([
    ["versicherung", true],
    ["versicherung", false],
    ["sonstiges", true],
    ["sonstiges", false],
  ])("neuer Posten mit Wiederholung (%s): Schalter an=%s wird zur Regel", async (kategorie, an) => {
    const { el, aufrufe } = await kostenDialog({ rechte: RECHTE.admin, antworten });
    await ausfuellen(el, { kategorie });
    await einschalten(el);
    const s = einZeitraumSchalter(el, true);
    if (!an) {
      umschalten(s);
      await ruhe(5);
      einZeitraumSchalter(el, false);
    }
    ohneVonBis(el);
    await speichern(el);
    expect(regel(aufrufe).leistungszeitraum).toBe(an ? 1 : 0);
  });

  it.each(["behoerde", "leasing_miete", "dienstwagen", "sonstiges"])(
    "erst Wiederholung, dann Kategorie %s: der Schalter ist an",
    async (kategorie) => {
      const { el, aufrufe } = await kostenDialog({ rechte: RECHTE.admin, antworten });
      await einschalten(el);
      await ausfuellen(el, { kategorie });
      einZeitraumSchalter(el, true);
      ohneVonBis(el);
      await speichern(el);
      expect(regel(aufrufe).leistungszeitraum).toBe(1);
    },
  );

  it("die Wiederholung belegt den zuvor ausgeschalteten Schalter an, ein halber Zeitraum hindert nicht", async () => {
    const { el, aufrufe } = await kostenDialog({ rechte: RECHTE.admin, antworten });
    await ausfuellen(el);
    expect(istAn(schalter(el, ZEITRAUM))).toBe(false);
    umschalten(schalter(el, ZEITRAUM));
    await ruhe(3);
    setze(el, "von", "2026-01-01");
    await einschalten(el);
    einZeitraumSchalter(el, true);
    ohneVonBis(el);
    await speichern(el);
    expect(regel(aufrufe).leistungszeitraum).toBe(1);
  });

  it("Einzelposten „Sonstiges“: der Zeitraum wird mit dem Posten gespeichert", async () => {
    const { el, aufrufe } = await kostenDialog({ rechte: RECHTE.admin });
    await ausfuellen(el, { kategorie: "sonstiges" });
    expect(istAn(schalter(el, ZEITRAUM))).toBe(false);
    umschalten(schalter(el, ZEITRAUM));
    await ruhe(3);
    setze(el, "von", "2026-01-01");
    setze(el, "bis", "2026-12-31");
    await speichern(el);
    expect(aufrufeVon(aufrufe, "kostenposten_speichern")[0].werte).toMatchObject({
      kategorie: "sonstiges",
      leistung_von: "2026-01-01",
      leistung_bis: "2026-12-31",
    });
  });

  it.each([
    ["versicherung", true],
    ["versicherung", false],
    ["sonstiges", true],
    ["sonstiges", false],
  ])("vorhandener Posten mit Wiederholung (%s): Schalter an=%s wird zur Regel", async (kategorie, an) => {
    const { el, aufrufe } = await bearbeiten(posten(1, { kategorie }), {
      antworten: { kostenposten_speichern: { id: "k1", gebucht: 0 } },
    });
    await einschalten(el);
    const s = schalter(el, ZEITRAUM);
    expect(s).toBeDefined();
    if (istAn(s) !== an) {
      umschalten(s);
      await ruhe(5);
    }
    einZeitraumSchalter(el, an);
    await speichern(el);
    expect(aufrufeVon(aufrufe, "kostenposten_speichern")[0].regel.leistungszeitraum).toBe(an ? 1 : 0);
  });
});
