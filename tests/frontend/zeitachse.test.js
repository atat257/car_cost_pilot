// AP7c Teil B4, Pflichtprüfung 11: Zeitachse. Schnittstelle siehe hilfen-ap7c-b.js.
import { describe, expect, it } from "vitest";
import { zeitachse, zwischenstriche } from"../../custom_components/car_cost_pilot/frontend/bausteine/diagramm.js";
import { isoVon, markenListe, monatsNr, tagNr, teile, wochentag, zufall } from "./hilfen-ap7c-b.js";

const marken = (von, bis, breite) => markenListe(zeitachse(von, bis, breite));
const daten = (von, bis, breite) => marken(von, bis, breite).map((m) => m.datum);
const grenze = (breite) => Math.floor(breite / 72);

describe("P11 feste Beispiele", () => {
  it("P11 400 Tage bei 740 px: alle 2 Monate, 6 Marken", () => {
    const d = daten("2025-01-15", "2026-02-18", 740);
    expect(d).toEqual(["2025-03-01", "2025-05-01", "2025-07-01", "2025-09-01", "2025-11-01", "2026-01-01"]);
  });

  it("P11 24 Monate bei 740 px: vierteljährlich, 8 Marken", () => {
    const d = daten("2024-07-20", "2026-07-20", 740);
    expect(d).toEqual([
      "2024-10-01", "2025-01-01", "2025-04-01", "2025-07-01",
      "2025-10-01", "2026-01-01", "2026-04-01", "2026-07-01",
    ]);
  });

  it("P11 20 Tage bei 560 px: alle 5 Tage, 4 Marken", () => {
    expect(daten("2025-03-02", "2025-03-22", 560)).toEqual([
      "2025-03-06", "2025-03-11", "2025-03-16", "2025-03-21",
    ]);
  });

  it("P11 3 Jahre bei 330 px: jährlich, 3 Marken", () => {
    expect(daten("2023-06-01", "2026-06-01", 330)).toEqual(["2024-01-01", "2025-01-01", "2026-01-01"]);
  });

  it("P11 10 Jahre bei 330 px: alle 5 Jahre, 2 Marken", () => {
    expect(daten("2016-03-10", "2026-03-10", 330)).toEqual(["2020-01-01", "2025-01-01"]);
  });

  it("P11 ein einzelner Tag ergibt genau eine Marke", () => {
    const m = marken("2025-05-17", "2025-05-17", 560);
    expect(m).toHaveLength(1);
    expect(m[0].datum).toBe("2025-05-17");
  });
});

describe("P11 Beschriftung in zwei Zeilen", () => {
  it("P11 Jahreswechsel: untere Zeile nur an der ersten Marke und beim Wechsel", () => {
    const m = marken("2025-12-28", "2026-01-03", 560);
    expect(m.map((x) => x.datum)).toEqual([
      "2025-12-28", "2025-12-29", "2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02", "2026-01-03",
    ]);
    m.forEach((x, i) => {
      const soll = i === 0 || x.datum === "2026-01-01";
      expect(x.unten !== null && x.unten !== "", x.datum).toBe(soll);
      expect(String(x.oben).length).toBeGreaterThan(0);
    });
    expect(m[0].unten).not.toBe(m[4].unten);
  });

  it("P11 Schaltjahr: der 29. Februar 2024 ist eine Marke, 2025 gibt es ihn nicht", () => {
    const a = daten("2024-02-26", "2024-03-03", 560);
    expect(a).toContain("2024-02-29");
    expect(a).toHaveLength(7);
    const b = daten("2025-02-26", "2025-03-04", 560);
    expect(b).not.toContain("2025-02-29");
    expect(b).toContain("2025-03-01");
  });

  it.each([
    ["2026-03-26", "2026-03-31", "2026-03-29"],
    ["2026-10-22", "2026-10-27", "2026-10-25"],
  ])("P11 Zeitumstellung %s bis %s: Tagesmarken lückenlos, ohne Doppelung", (von, bis, umstellung) => {
    const d = daten(von, bis, 560);
    expect(d).toContain(umstellung);
    expect(new Set(d).size).toBe(d.length);
    for (let i = 1; i < d.length; i += 1) expect(tagNr(d[i]) - tagNr(d[i - 1])).toBe(1);
  });

  it("P11 Monatsebene: untere Zeile (Jahr) nur an der ersten Marke und beim Jahreswechsel", () => {
    const m = marken("2024-07-20", "2026-07-20", 740);
    m.forEach((x, i) => {
      const wechsel = i === 0 || teile(x.datum).jahr !== teile(m[i - 1].datum).jahr;
      expect(x.unten !== null && x.unten !== "", x.datum).toBe(wechsel);
    });
  });
});

describe("P11 Eigenschaften bei zufälligen Fällen", () => {
  it("P11 aufsteigend, im Bereich, auf Kalendergrenzen, höchstens floor(Breite/72), eindeutig, mindestens 2 Marken", () => {
    const z = zufall(20261221);
    let geprueft = 0;
    for (let i = 0; i < 400; i += 1) {
      const breite = 280 + Math.floor(z() * 921);
      const tage = 1 + Math.floor(z() * z() * 14600);
      // Machbar ist nur, was der größte Schritt (10 Jahre) noch unterbringt.
      if (tage > 3652 * (grenze(breite) - 1)) continue;
      const vonNr = tagNr("1990-01-01") + Math.floor(z() * 12000);
      const von = isoVon(vonNr);
      const bis = isoVon(vonNr + tage);
      const m = marken(von, bis, breite);
      const d = m.map((x) => x.datum);
      const fall = `${von} bis ${bis} bei ${breite}`;
      const rand = Math.ceil(tage * 0.02) + 1;

      expect(d.length, fall).toBeLessThanOrEqual(grenze(breite));
      if (tage >= 2) expect(d.length, fall).toBeGreaterThanOrEqual(2);
      for (let k = 0; k < d.length; k += 1) {
        if (k > 0) expect(tagNr(d[k]), fall).toBeGreaterThan(tagNr(d[k - 1]));
        expect(tagNr(d[k]), fall).toBeGreaterThanOrEqual(vonNr - rand);
        expect(tagNr(d[k]), fall).toBeLessThanOrEqual(vonNr + tage + rand);
        const t = teile(d[k]);
        // Tagesraster (jeder Tag) ist der kleinste Kandidat und gilt, wenn alle Marken aufeinanderfolgen.
        const taeglich = d.length > 1 && d.every((x, j) => j === 0 || tagNr(x) - tagNr(d[j - 1]) === 1);
        const kalender = taeglich || t.tag === 1 || wochentag(d[k]) === 1 || (t.tag - 1) % 5 === 0 || (t.tag - 1) % 2 === 0;
        expect(kalender, `${fall}: ${d[k]}`).toBe(true);
      }
      // Gleiche Abstände auf der Monatsebene und höher: alle Marken am Monatsersten.
      if (d.every((x) => teile(x).tag === 1) && d.length > 1) {
        const schritt = monatsNr(d[1]) - monatsNr(d[0]);
        for (let k = 1; k < d.length; k += 1) expect(monatsNr(d[k]) - monatsNr(d[k - 1]), fall).toBe(schritt);
      }
      const unten = m.map((x) => x.unten).filter((u) => u !== null && u !== "");
      expect(new Set(unten).size, fall).toBe(unten.length);
      geprueft += 1;
    }
    expect(geprueft).toBeGreaterThan(150);
  });
});

// ------------------------------------------------------------ Kurze Striche (AP12a P12)
// Schnittstelle: `zwischenstriche(von, bis, breite)` liefert die Tage der kurzen Striche (ohne die beschrifteten).

const montag = (iso) => wochentag(iso) === 1;
const erster = (iso) => teile(iso).tag === 1;
const RASTER = {
  tag: () => true,
  woche: montag,
  monat: erster,
  quartal: (iso) => erster(iso) && (teile(iso).monat - 1) % 3 === 0,
  jahr: (iso) => erster(iso) && teile(iso).monat === 1,
  keine: () => false,
};

/** Welche kurzen Striche die Tabelle zu dieser Beschriftung verlangt. */
function raster(d) {
  const abstaende = d.slice(1).map((x, i) => tagNr(x) - tagNr(d[i]));
  if (d.every(erster) && Math.min(...abstaende) >= 28) {
    const monate = monatsNr(d[1]) - monatsNr(d[0]);
    if (monate === 1) return "keine";
    if (monate < 12) return "monat";
    return monate === 12 ? "quartal" : "jahr";
  }
  if (abstaende.every((a) => a === 1)) return "keine";
  return abstaende.every((a) => a === 14) ? "woche" : "tag";
}

function pruefeStriche(von, bis, breite) {
  const beschriftet = daten(von, bis, breite);
  const art = raster(beschriftet);
  const kurz = zwischenstriche(von, bis, breite);
  const fall = `${von} bis ${bis} bei ${breite} (${art})`;
  const rand = Math.ceil((tagNr(bis) - tagNr(von)) * 0.02) + 1;
  expect(new Set(kurz).size, fall).toBe(kurz.length);
  for (const k of kurz) {
    expect(RASTER[art](k), `${fall}: ${k}`).toBe(true);
    expect(beschriftet, `${fall}: ${k}`).not.toContain(k);
    expect(tagNr(k), `${fall}: ${k}`).toBeGreaterThanOrEqual(tagNr(von) - rand);
    expect(tagNr(k), `${fall}: ${k}`).toBeLessThanOrEqual(tagNr(bis) + rand);
  }
  const fehlen = [];
  for (let n = tagNr(von); n <= tagNr(bis); n += 1) {
    const tag = isoVon(n);
    if (RASTER[art](tag) && !beschriftet.includes(tag) && !kurz.includes(tag)) fehlen.push(tag);
  }
  expect(fehlen, fall).toEqual([]);
  return { art, beschriftet, kurz };
}

describe("P12 kurze Striche zwischen den Beschriftungen", () => {
  it.each([
    ["alle 5 Tage: jeder Tag", "2025-03-02", "2025-03-22", 640, "tag"],
    ["jede Woche: jeder Tag", "2025-03-01", "2025-04-10", 640, "tag"],
    ["alle 2 Wochen: jede Woche", "2025-03-01", "2025-05-20", 640, "woche"],
    ["alle 2 Monate: jeder Monat", "2025-08-01", "2026-02-01", 340, "monat"],
    ["alle 3 Monate: jeder Monat", "2024-07-20", "2026-07-20", 640, null],
    ["alle 6 Monate: jeder Monat", "2023-05-01", "2026-05-01", 640, "monat"],
    ["jedes Jahr: jedes Quartal", "2023-06-01", "2026-06-01", 340, "quartal"],
    ["alle 2 Jahre: jedes Jahr", "2016-03-10", "2026-03-10", 640, "jahr"],
    ["alle 5 Jahre: jedes Jahr", "2016-03-10", "2026-03-10", 340, "jahr"],
    ["alle 10 Jahre: jedes Jahr", "1996-03-10", "2026-03-10", 340, "jahr"],
    ["jeder Tag beschriftet: keine", "2025-03-02", "2025-03-08", 640, "keine"],
    ["jeder Monat beschriftet: keine", "2025-01-10", "2025-07-10", 640, "keine"],
  ])("test_p12_%s", (_n, von, bis, breite, soll) => {
    const { art, kurz } = pruefeStriche(von, bis, breite);
    if (soll) expect(art).toBe(soll);
    expect(kurz.length > 0).toBe(art !== "keine");
  });

  it("test_p12_Oktober bis Dezember beschriftet in Quartalen: November hat einen kurzen Strich", () => {
    const { beschriftet, kurz } = pruefeStriche("2024-07-20", "2026-07-20", 640);
    expect(beschriftet).toContain("2025-10-01");
    expect(beschriftet).not.toContain("2025-11-01");
    expect(kurz).toContain("2025-11-01");
  });

  it("test_p12_Schaltjahr: der 29. Februar 2024 hat einen Strich", () => {
    const { beschriftet, kurz } = pruefeStriche("2024-02-20", "2024-03-10", 340);
    expect([...beschriftet, ...kurz]).toContain("2024-02-29");
  });

  it("test_p12_ein einzelner Datenpunkt: nur der lange Strich", () => {
    expect(zwischenstriche("2025-05-17", "2025-05-17", 340)).toEqual([]);
  });

  it.each([340, 640])("test_p12_zufällige Zeiträume bei %i px folgen der Tabelle", (breite) => {
    const z = zufall(20270102 + breite);
    let geprueft = 0;
    for (let i = 0; i < 200; i += 1) {
      const tage = 2 + Math.floor(z() * z() * 9000);
      if (tage > 3652 * (grenze(breite) - 1)) continue;
      const von = isoVon(tagNr("1995-01-01") + Math.floor(z() * 11000));
      const bis = isoVon(tagNr(von) + tage);
      if (daten(von, bis, breite).length < 2) continue;
      pruefeStriche(von, bis, breite);
      geprueft += 1;
    }
    expect(geprueft).toBeGreaterThan(150);
  });
});
