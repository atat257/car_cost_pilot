// Reihenfolge der Listen in den Einstellungen (AP12a Pflichtprüfung 9), schmale Listen und aktiver Bereich
// (AP7c-K2 Pflichtprüfung 14). Alle Daten sind erfunden.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHECKHEFT_STANDARD, KATEGORIEN_REIHE, aufraeumen, aufrufeVon, ruhe, suche, text } from "./hilfen.js";
import { feld, setze } from "./hilfen-erfassung.js";
import { adr, rahmen, vorbereiten } from "./hilfen-ap7b.js";

beforeEach(() => vorbereiten());
afterEach(() => {
  delete Element.prototype.scrollIntoView;
  aufraeumen();
});

const liste = () => ({
  tags: ["Urlaub", "Arbeit", "Ausflug"],
  unterarten: { ...Object.fromEntries(KATEGORIEN_REIHE.map((k) => [k, []])), wartung: ["Inspektion", "Reifen", "Bremsen"] },
  kraftstoffsorten: { benzin: ["Super E10", "Super E5", "Super Plus"], diesel: [], lpg: [], cng: [] },
  kategorien: KATEGORIEN_REIHE.map((schluessel, i) => ({ schluessel, name: `Kat ${i + 1}`, aktiv: true })),
  checkheft: CHECKHEFT_STANDARD,
});

async function oeffnen({ bereich = "kategorien", antworten = {}, narrow = false, hass } = {}) {
  return rahmen({
    route: adr(bereich ? `verwaltung/${bereich}` : "verwaltung"),
    narrow,
    hass,
    antworten: {
      auswahllisten: liste(),
      auswahlliste_speichern: {},
      einstellungen: { papierkorb_tage: 30, protokoll_monate: 24, sync: {} },
      ...antworten,
    },
  });
}

const gespeichert = (aufrufe) => aufrufeVon(aufrufe, "auswahlliste_speichern");

// Gespeicherte Reihenfolge, absichtlich nicht alphabetisch.
const TAGS = ["Zebra", "Tour 10", "apfelsaft", "Tour 9", "Äpfel"];
const TAGS_SORTIERT = ["Äpfel", "apfelsaft", "Tour 9", "Tour 10", "Zebra"];
const gemischt = () => {
  const l = liste();
  l.tags = [...TAGS];
  l.unterarten.wartung = [...TAGS];
  l.kraftstoffsorten.benzin = [...TAGS];
  l.kategorien = KATEGORIEN_REIHE.map((schluessel, i) => ({ schluessel, name: ["Zubehör", "Öl", "Anbauten", "ölwechsel 10", "Ölwechsel 9", "Miete", "Bahn", "Extra", "Dach", "Nebenkosten"][i], aktiv: true }));
  return l;
};
const KATEGORIEN_SORTIERT = ["Anbauten", "Bahn", "Dach", "Extra", "Miete", "Nebenkosten", "Öl", "Ölwechsel 9", "ölwechsel 10", "Zubehör"];
/** Sichtbare Reihenfolge der Namensfelder, beschränkt auf die genannten Namen. */
const reihenfolge = (el, namen) => suche(el, "input, textarea").map((f) => f.value).filter((w) => namen.includes(w));
const namensfeld = (el, name) => suche(el, "input, textarea").find((f) => f.value === name);

describe("Listen der Einstellungen stehen alphabetisch", () => {
  it.each(["de", "en"])("test_p9_alle_vier_listen_nach_angezeigtem_text (%s)", async (language) => {
    const { el } = await oeffnen({ hass: { language }, antworten: { auswahllisten: gemischt() } });
    expect(reihenfolge(el, KATEGORIEN_SORTIERT), "Kategorien").toEqual(KATEGORIEN_SORTIERT);
    // Unterarten (Wartung), Kraftstoffsorten und Tags tragen dieselben Namen: je Liste derselbe Lauf.
    suche(el, `[aria-label="${language === "de" ? "Unterarten anzeigen" : "Show subcategories"}"]`)[KATEGORIEN_SORTIERT.indexOf("Bahn")]?.click();
    await ruhe(6);
    const sichtbar = reihenfolge(el, TAGS_SORTIERT);
    expect(sichtbar.length % TAGS_SORTIERT.length).toBe(0);
    expect(sichtbar.length).toBeGreaterThanOrEqual(2 * TAGS_SORTIERT.length);
    for (let i = 0; i < sichtbar.length; i += TAGS_SORTIERT.length) {
      expect(sichtbar.slice(i, i + TAGS_SORTIERT.length)).toEqual(TAGS_SORTIERT);
    }
  });

  it("test_p9_keine_Griffe_zum_Verschieben_und_Pfeiltasten_senden_nichts", async () => {
    const { el, aufrufe } = await oeffnen({ antworten: { auswahllisten: gemischt() } });
    expect(suche(el, '[aria-label*="Verschieben"], [title*="Verschieben"], [draggable="true"]')).toEqual([]);
    expect(text(el)).not.toMatch(/Verschieben|Stelle \d+ von/);
    for (const key of ["ArrowUp", "ArrowDown"]) {
      namensfeld(el, "Zebra").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true }));
    }
    await ruhe(6);
    expect(gespeichert(aufrufe)).toEqual([]);
  });

  it("test_p9_entfernen_trifft_den_angetippten_Eintrag_und_laesst_die_gespeicherte_Reihenfolge", async () => {
    const l = gemischt();
    const { el, aufrufe } = await oeffnen({ antworten: { auswahllisten: l } });
    const zeile = namensfeld(el, "Zebra").closest("li, tr, [role=listitem], [role=row]");
    [...zeile.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent).trim().startsWith("Entfernen")).click();
    await ruhe(8);
    expect(gespeichert(aufrufe)).toHaveLength(1);
    const { liste: art, werte } = gespeichert(aufrufe)[0];
    const ohne = TAGS.filter((n) => n !== "Zebra");
    expect(art === "tags" ? werte : art === "unterarten" ? werte.wartung : werte.benzin).toEqual(ohne);
  });

  it("test_p9_umbenennen_einer_Kategorie_trifft_den_Eintrag_und_laesst_die_gespeicherte_Reihenfolge", async () => {
    const { el, aufrufe } = await oeffnen({ antworten: { auswahllisten: gemischt() } });
    const feldNeu = namensfeld(el, "Anbauten");
    feldNeu.value = "Yacht";
    feldNeu.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await ruhe(8);
    const { werte } = gespeichert(aufrufe)[0];
    expect(werte.map((w) => w.schluessel)).toEqual(KATEGORIEN_REIHE);
    expect(werte[2].name).toBe("Yacht");
    expect(werte[0].name).toBe("Zubehör");
  });
});

const REGEL = {
  id: "r1",
  fahrzeug_id: "f1",
  kategorie: "versicherung",
  unterart: null,
  bezeichnung: "Beitrag Muster",
  betraege: [{ ab: "2026-01-01", betrag_cent: 4000 }],
  intervall_monate: 1,
  faelligkeitstag: 1,
  start: "2026-01-01",
  ende: null,
  modus: "automatisch",
  leistungszeitraum: 1,
  erzeugt_bis: "2026-06-30",
};
const korb = (tabelle, id, fahrzeug) => ({ tabelle, id, geloescht_am: "2026-12-05T17:30:00+00:00", bezeichnung: null, fahrzeug });
const PERSON = { id: "u2", name: "Testperson Zwei", admin: false, aktiv: true };

describe("Listen bei schmal", () => {
  it.each([
    ["regeln", { regeln: { eintraege: [REGEL] }, fahrzeuge: { eintraege: [{ id: "f1", name: "Testwagen 1" }] } }, "Beitrag Muster"],
    ["papierkorb", { papierkorb: { eintraege: [korb("kostenposten", "p1", "Testwagen 1")] } }, "Testwagen 1"],
    ["berechtigungen", { berechtigungen: { eintraege: [], benutzer: [PERSON] } }, "Testperson Zwei"],
    [
      "protokoll",
      {
        protokoll: {
          eintraege: [{ id: "x1", zeitpunkt: "2026-12-01T10:00:00+00:00", benutzer: "u2", aktion: "aendern", tabelle: "kostenposten", eintrag_id: "p1", vorher: null, nachher: null }],
          gesamt: 1,
        },
        berechtigungen: { eintraege: [], benutzer: [PERSON] },
      },
      "Testperson Zwei",
    ],
  ])("test_p14_ab89_%s zeigt bei schmal eine Liste statt einer Tabelle", async (bereich, antworten, inhalt) => {
    const { el } = await oeffnen({ bereich, antworten, narrow: true });
    await ruhe(8);
    expect(text(el)).toContain(inhalt);
    expect(suche(el, "table, [role=table], [role=grid]")).toEqual([]);
  });

  it("test_p14_papierkorb_filter_kennt_ladung", async () => {
    const eintraege = [korb("kostenposten", "p1", "Testwagen 1"), korb("ladung", "l1", "Testwagen 2")];
    const { el } = await oeffnen({ bereich: "papierkorb", antworten: { papierkorb: { eintraege } }, narrow: true });
    expect(text(el)).toContain("Testwagen 1");
    const filter = feld(el, "Tabelle");
    expect([...filter.options].map((o) => o.textContent.trim())).toContain("Ladung");
    setze(el, "Tabelle", "ladung");
    await ruhe(8);
    expect(text(el)).toContain("Testwagen 2");
    expect(text(el)).not.toContain("Testwagen 1");
  });
});

describe("Aktiver Bereich der Bereichsleiste", () => {
  it.each(["papierkorb", "protokoll"])("test_p14_ab89_der_aktive_bereich_%s_wird_in_den_sichtbaren_teil_gerollt", async (bereich) => {
    const gerollt = [];
    Element.prototype.scrollIntoView = vi.fn(function merken() {
      gerollt.push(this);
    });
    const { el } = await oeffnen({
      bereich,
      narrow: true,
      antworten: { papierkorb: { eintraege: [] }, protokoll: { eintraege: [], gesamt: 0 }, berechtigungen: { eintraege: [], benutzer: [] } },
    });
    await ruhe(8);
    const aktiv = suche(el, '[aria-pressed="true"], [aria-current="page"], [aria-selected="true"]').filter((e) =>
      e.textContent.trim().toLowerCase().startsWith(bereich),
    );
    expect(aktiv).toHaveLength(1);
    expect(gerollt).toContain(aktiv[0]);
  });
});

// AP7c-K2 C5: Namen bleiben ganz lesbar und brechen um; Unterarten gehören zur gewählten Kategorie.
describe("Namen und Unterarten", () => {
  const LANG = "Fahrten mit Anhänger zum Wertstoffhof";

  it("test_p14_eingabetaste_schliesst_einen_langen_namen_ab", async () => {
    const { el, aufrufe } = await oeffnen({ antworten: { auswahllisten: { ...liste(), tags: [LANG] }, auswahlwert_umbenennen: { geaendert: 1 } } });
    const name = suche(el, "textarea").find((f) => f.value === LANG);
    expect(name, "mehrzeiliges Namensfeld").toBeTruthy();
    const verlassen = vi.spyOn(name, "blur");
    const druck = (key) => {
      const e = new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true });
      name.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(druck("a")).toBe(false);
    expect(verlassen).not.toHaveBeenCalled();
    expect(druck("Enter"), "kein Zeilenumbruch im Namen").toBe(true);
    expect(verlassen).toHaveBeenCalledTimes(1);
    name.value = `${LANG} neu`;
    name.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await ruhe(8);
    const [gesendet] = aufrufeVon(aufrufe, "auswahlwert_umbenennen");
    expect(gesendet).toMatchObject({ alt: LANG, neu: `${LANG} neu` });
  });

  it("test_p14_unterarten_folgen_der_gewaehlten_kategorie", async () => {
    const { el } = await oeffnen();
    const tasten = suche(el, '[aria-label="Unterarten anzeigen"]');
    expect(tasten).toHaveLength(KATEGORIEN_REIHE.length);
    const wartung = KATEGORIEN_REIHE.indexOf("wartung");
    tasten[wartung === 0 ? 1 : 0].click();
    await ruhe(6);
    expect(namensfeld(el, "Inspektion")).toBeUndefined();
    suche(el, '[aria-label="Unterarten anzeigen"]')[wartung].click();
    await ruhe(6);
    expect(namensfeld(el, "Inspektion")).toBeTruthy();
    expect(suche(el, '[aria-label="Unterarten anzeigen"]')[wartung].getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Listen bei schmal: Sonderwerte", () => {
  it("test_p14_regel_ohne_buchung_zeigt_einen_strich", async () => {
    const { el } = await oeffnen({
      bereich: "regeln",
      antworten: { regeln: { eintraege: [{ ...REGEL, erzeugt_bis: null }] }, fahrzeuge: { eintraege: [{ id: "f1", name: "Testwagen 1" }] } },
      narrow: true,
    });
    await ruhe(8);
    expect(text(el)).toMatch(/Gebucht[^:]*:\s*–/);
  });

  it("test_p14_verwalter_hat_alle_rechte_ohne_schalter", async () => {
    const { el } = await oeffnen({
      bereich: "berechtigungen",
      antworten: { berechtigungen: { eintraege: [], benutzer: [{ ...PERSON, admin: true }] } },
      narrow: true,
    });
    await ruhe(8);
    expect(text(el)).toContain("Alle Rechte");
    expect(suche(el, "[role=switch]")).toEqual([]);
  });
});

describe("Listen bei schmal: Eintrag antippen", () => {
  it.each([
    ["regeln", { regeln: { eintraege: [REGEL] }, fahrzeuge: { eintraege: [{ id: "f1", name: "Testwagen 1" }] } }, "Beitrag Muster"],
    [
      "protokoll",
      {
        protokoll: {
          eintraege: [{ id: "x1", zeitpunkt: "2026-12-01T10:00:00+00:00", benutzer: "u2", aktion: "aendern", tabelle: "kostenposten", eintrag_id: "p1", vorher: null, nachher: null }],
          gesamt: 1,
        },
        berechtigungen: { eintraege: [], benutzer: [PERSON] },
      },
      "Testperson Zwei",
    ],
  ])("test_p14_%s_antippen_oeffnet_den_eintrag", async (bereich, antworten, inhalt) => {
    const { el } = await oeffnen({ bereich, antworten, narrow: true });
    await ruhe(8);
    expect(suche(el, "ccp-dialog")).toHaveLength(0);
    const eintrag = suche(el, "button").find((b) => b.textContent.includes(inhalt));
    expect(eintrag, "antippbarer Eintrag").toBeTruthy();
    eintrag.click();
    await ruhe(10);
    expect(suche(el, "ccp-dialog").length).toBeGreaterThan(0);
  });
});
