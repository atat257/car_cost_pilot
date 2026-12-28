// Gemeinsame Stile (AP8b B4): Die Regeln der früheren Kachelgestaltung gibt es nicht mehr.
import { describe, expect, it } from "vitest";
import * as stile from "../../custom_components/car_cost_pilot/frontend/stile.js";

const alles = Object.values(stile)
  .map((s) => s.cssText)
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");
const selektoren = [...alles.matchAll(/([^{}]+)\{/g)].flatMap((t) => t[1].split(",")).map((s) => s.trim());

describe("stile.js", () => {
  it.each([
    ["img.foto", /img\.foto(?![\w-])/],
    [".leerfoto", /\.leerfoto(?![\w-])/],
    [".fahrzeug .titelzeile", /\.fahrzeug\s+\.titelzeile(?![\w-])/],
    [".fahrzeug.hintergrund", /\.fahrzeug\.hintergrund(?![\w-])/],
    [".feld.fotofeld", /\.fotofeld(?![\w-])/],
  ])("test_p7_keine_regel_%s_mehr", (_name, muster) => {
    expect(selektoren.length).toBeGreaterThan(20);
    expect(selektoren.filter((s) => muster.test(s))).toEqual([]);
  });
});
