// Foto lesen und zuschneiden (AP8b B1, B2). Alle Bilder sind erfunden.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ausschnitt, fotoLesen, fotoZuschneiden, hoechsterZoom } from "../../custom_components/car_cost_pilot/frontend/bausteine/foto.js";
import { bildErsatz } from "./hilfen.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const BILDER = [
  ["Querformat", 4000, 3000],
  ["Hochformat", 3000, 4000],
  ["Quadrat", 2000, 2000],
  ["Panorama", 4000, 300],
  ["Schmal", 100, 2000],
  ["Kleinstmaß", 64, 64],
  ["Krumme Maße", 333, 501],
];

/** Alle Lagen: drei Vergrößerungen, Mitte, Ränder und Ecken. */
function lagen(bild) {
  const hoch = hoechsterZoom(bild);
  const alle = [];
  for (const zoom of [1, (1 + hoch) / 2, hoch]) for (const mx of [0, 0.5, 1]) for (const my of [0, 0.5, 1]) alle.push({ zoom, mx, my });
  return alle;
}

/** Zeichenfläche, die sich Maße und Zeichenbefehle jeder Ausgabe merkt. */
function zeichenflaeche(bytes = 100) {
  const ausgaben = [];
  const befehle = new WeakMap();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function () {
    const liste = befehle.get(this) ?? [];
    befehle.set(this, liste);
    return {
      set fillStyle(w) {
        liste.push(["farbe", w]);
      },
      fillRect: (...a) => liste.push(["flaeche", ...a]),
      drawImage: (...a) => liste.push(["bild", ...a.slice(1)]),
    };
  });
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (typ, q) {
    ausgaben.push({ breite: this.width, hoehe: this.height, typ, q, befehle: befehle.get(this) });
    return `data:${typ};base64,${Buffer.alloc(bytes).toString("base64")}`;
  });
  return ausgaben;
}

describe("Ausschnitt", () => {
  it.each(BILDER)("test_p4_%s_bleibt_im_bild_und_ist_16_zu_9", (_n, width, height) => {
    for (const lage of lagen({ width, height })) {
      const a = ausschnitt({ width, height }, lage);
      const fall = JSON.stringify(lage);
      expect(a.x, fall).toBeGreaterThanOrEqual(-1e-6);
      expect(a.y, fall).toBeGreaterThanOrEqual(-1e-6);
      expect(a.x + a.breite, fall).toBeLessThanOrEqual(width + 1e-6);
      expect(a.y + a.hoehe, fall).toBeLessThanOrEqual(height + 1e-6);
      // Ein Bildpunkt Rundung ist erlaubt.
      expect(Math.abs(a.hoehe - (a.breite * 9) / 16), fall).toBeLessThanOrEqual(1);
    }
  });

  it.each(BILDER)("test_p4_%s_beginnt_mit_dem_groessten_ausschnitt_in_der_mitte", (_n, width, height) => {
    const a = ausschnitt({ width, height }, { zoom: 1, mx: 0.5, my: 0.5 });
    expect(a.breite).toBeCloseTo(Math.min(width, (height * 16) / 9), -0.5);
    expect(Math.abs(a.x + a.breite / 2 - width / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.y + a.hoehe / 2 - height / 2)).toBeLessThanOrEqual(1);
  });

  it.each(BILDER)("test_p4_%s_liefert_zwei_groessen_innerhalb_der_servergrenzen", (_n, width, height) => {
    const ausgaben = zeichenflaeche();
    for (const lage of lagen({ width, height })) {
      ausgaben.length = 0;
      const a = ausschnitt({ width, height }, lage);
      const ergebnis = fotoZuschneiden({ width, height }, lage);
      const fall = JSON.stringify(lage);
      for (const teil of [ergebnis.klein, ergebnis.gross]) expect(teil, fall).toMatch(/^[A-Za-z0-9+/]+=*$/);
      const [klein, gross] = [...ausgaben].sort((p, q) => p.breite - q.breite);
      expect(klein.breite, fall).toBe(Math.min(640, Math.round(a.breite)));
      expect(gross.breite, fall).toBe(Math.min(960, Math.round(a.breite)));
      for (const b of [klein, gross]) expect(b.hoehe, fall).toBe(Math.round((b.breite * 9) / 16));
      expect(Math.max(klein.breite, klein.hoehe), fall).toBeLessThanOrEqual(640);
      expect(Math.max(gross.breite, gross.hoehe), fall).toBeLessThanOrEqual(960);
      const [v1, v2] = [klein.breite / klein.hoehe, gross.breite / gross.hoehe];
      expect(Math.abs(v1 - v2) / Math.max(v1, v2), fall).toBeLessThanOrEqual(0.02);
    }
  });

  it.each([
    ["1 bei kleinem Bild", 64, 64, 1],
    ["1 bei genau 320 Breite", 320, 180, 1],
    ["dazwischen", 800, 450, 2.5],
    ["nach der Höhe begrenzt", 4000, 360, 2],
    ["höchstens 4", 4000, 3000, 4],
  ])("test_p4_hoechster_zoom_%s", (_n, width, height, erwartet) => {
    expect(hoechsterZoom({ width, height })).toBeCloseTo(erwartet, 2);
  });
});

describe("Lesen und Gründe", () => {
  const datei = (bytes, { name = "foto.jpg", type = "image/jpeg", groesse } = {}) => {
    const f = new File([new Uint8Array(bytes)], name, { type });
    if (groesse) Object.defineProperty(f, "size", { value: groesse });
    return f;
  };
  const kopf = (marke) => [0, 0, 0, 24, ...Buffer.from(`ftyp${marke}`), 0, 0, 0, 0];
  const lesbar = (width = 640, height = 360) => {
    const spion = vi.fn(async () => ({ width, height, close: vi.fn() }));
    vi.stubGlobal("createImageBitmap", spion);
    bildErsatz({ breite: width, hoehe: height });
    return spion;
  };
  const unlesbar = () => {
    bildErsatz({ laedt: false });
    vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("nein"))));
  };

  it("test_p4_grund_quelle_vor_dem_lesen", async () => {
    const spion = lesbar();
    await expect(fotoLesen(datei([1], { groesse: 20 * 1024 * 1024 + 1 }))).rejects.toThrow(/^quelle$/);
    expect(spion).not.toHaveBeenCalled();
  });

  it.each(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"])("test_p4_grund_heic_marke_%s_trotz_endung_jpg", async (marke) => {
    unlesbar();
    await expect(fotoLesen(datei(kopf(marke)))).rejects.toThrow(/^heic$/);
  });

  it.each([
    ["andere Bytes", [255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 1]],
    ["unter 12 Byte", [0, 0, 0, 24, 102, 116]],
    ["Marke avif", kopf("avif")],
  ])("test_p4_grund_art_%s", async (_n, bytes) => {
    unlesbar();
    await expect(fotoLesen(datei(bytes))).rejects.toThrow(/^art$/);
  });

  it.each([
    [63, 200],
    [200, 63],
  ])("test_p4_grund_klein_bei_%i_mal_%i", async (width, height) => {
    lesbar(width, height);
    await expect(fotoLesen(datei([1]))).rejects.toThrow(/^klein$/);
  });

  it.each([
    ["ohne Art", ""],
    ["mit falscher Art", "text/plain"],
    ["als HEIC bezeichnet", "image/heic"],
  ])("test_p4_der_inhalt_zaehlt_%s", async (_n, type) => {
    const spion = lesbar(64, 64);
    await expect(fotoLesen(datei(kopf("heic"), { name: "bild.heic", type }))).resolves.toMatchObject({ width: 64, height: 64 });
    expect(spion.mock.calls[0][1]).toMatchObject({ imageOrientation: "from-image" });
  });

  it.each([
    ["12000 mal 10000", 12000, 10000],
    ["120000000 mal 1", 120_000_000, 1],
  ])("test_p9_genau_120_megapixel_werden_angenommen_%s", async (_n, width, height) => {
    const spion = lesbar(640, 360);
    const bilder = bildErsatz({ breite: width, hoehe: height });
    await expect(fotoLesen(datei([1]))).resolves.toMatchObject({ width: 640 });
    expect(spion).toHaveBeenCalledTimes(1);
    expect(bilder.erzeugt).toHaveLength(1);
    expect(bilder.freigegeben).toEqual(bilder.erzeugt);
  });

  it.each([
    ["ein Bildpunkt zu viel", 120_000_001, 1],
    ["12001 mal 10000", 12001, 10000],
  ])("test_p9_grund_punkte_ohne_dekodieren_%s", async (_n, width, height) => {
    const spion = lesbar(640, 360);
    const bilder = bildErsatz({ breite: width, hoehe: height });
    await expect(fotoLesen(datei([1]))).rejects.toThrow(/^punkte$/);
    expect(spion).not.toHaveBeenCalled();
    expect(bilder.freigegeben).toEqual(bilder.erzeugt);
  });

  it.each([
    ["heic", kopf("heic")],
    ["art", kopf("avif")],
  ])("test_p9_laedt_das_bild_nicht_entscheidet_der_dateikopf_%s_und_die_adresse_ist_frei", async (grund, bytes) => {
    unlesbar();
    const bilder = bildErsatz({ laedt: false });
    await expect(fotoLesen(datei(bytes))).rejects.toThrow(new RegExp(`^${grund}$`));
    expect(bilder.erzeugt).toHaveLength(1);
    expect(bilder.freigegeben).toEqual(bilder.erzeugt);
  });

  it("test_p4_grund_zu_gross", () => {
    zeichenflaeche(900 * 1024);
    expect(() => fotoZuschneiden({ width: 1600, height: 900 }, { zoom: 1, mx: 0.5, my: 0.5 })).toThrow(/^zu_gross$/);
  });
});
