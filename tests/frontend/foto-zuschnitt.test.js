// Dialog „Ausschnitt wählen“ (AP8b B3). Das Bild ist erfunden.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../custom_components/car_cost_pilot/frontend/bausteine/foto-zuschnitt.js";
import { aufraeumen, dialogErsatz, resizeObserverErsatz, ruhe, suche, text } from "./hilfen.js";
import { feld } from "./hilfen-erfassung.js";

const HINWEIS = "Bild mit Maus, Finger oder Pfeiltasten verschieben.";
/** Angezeigte Breite der Bildfläche in Bildschirmpunkten. */
const BREITE = 400;

let zuletzt;
beforeEach(() => {
  dialogErsatz();
  resizeObserverErsatz();
  zuletzt = null;
  HTMLElement.prototype.setPointerCapture = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect() {},
    clearRect() {},
    set fillStyle(_w) {},
    drawImage: (_b, x, y, breite, hoehe) => {
      zuletzt = { x, y, breite, hoehe };
    },
  });
});
afterEach(() => {
  aufraeumen();
  delete HTMLElement.prototype.setPointerCapture;
  vi.restoreAllMocks();
});

async function oeffne(width = 4000, height = 3000) {
  const el = document.createElement("ccp-foto-zuschnitt");
  const bild = { width, height, close: vi.fn() };
  Object.assign(el, { bild, sprache: "de" });
  document.body.append(el);
  await ruhe(8);
  const flaeche = suche(el, '[aria-label="Ausschnitt wählen"]')[0];
  Object.defineProperty(flaeche, "clientWidth", { configurable: true, value: BREITE });
  return { el, bild, flaeche, regler: feld(el, "Vergrößerung") };
}

async function vergroessere(regler, wert) {
  regler.value = String(wert);
  regler.dispatchEvent(new Event("input", { bubbles: true }));
  regler.dispatchEvent(new Event("change", { bubbles: true }));
  await ruhe(4);
}

async function zeiger(flaeche, art, x, y) {
  flaeche.dispatchEvent(new MouseEvent(art, { clientX: x, clientY: y, button: 0, buttons: art === "pointerup" ? 0 : 1, bubbles: true }));
  await ruhe(2);
}

async function taste(flaeche, key) {
  flaeche.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  await ruhe(2);
}

function erwarte(x, y, breite, hoehe) {
  for (const [name, wert] of Object.entries({ x, y, breite, hoehe })) {
    expect(Math.abs(zuletzt[name] - wert), `${name}: ${zuletzt[name]} statt ${wert}`).toBeLessThanOrEqual(1);
  }
}

/** Vergrößerung 2 auf 4000 × 3000: Ausschnitt 2000 × 1125 in der Mitte; 1 Bildschirmpunkt = 5 Bildpunkte. */
async function doppelt() {
  const r = await oeffne();
  await vergroessere(r.regler, 2);
  erwarte(1000, 937.5, 2000, 1125);
  return r;
}

describe("Dialog Ausschnitt wählen", () => {
  it("test_p6_start_mit_dem_groessten_ausschnitt_hinweis_regler_und_fuss", async () => {
    const { el, flaeche, regler } = await oeffne();
    erwarte(0, 375, 4000, 2250);
    expect(text(el)).toContain(HINWEIS);
    const beschreibung = flaeche.getRootNode().getElementById(flaeche.getAttribute("aria-describedby"));
    expect(beschreibung.textContent.trim()).toBe(HINWEIS);
    expect(flaeche.tabIndex).toBe(0);
    expect([Number(regler.min), Number(regler.max), Number(regler.value), regler.disabled]).toEqual([1, 4, 1, false]);
    const knoepfe = suche(el, "button").map((b) => b.textContent.trim());
    expect(knoepfe.filter((n) => n === "Abbrechen" || n === "Übernehmen")).toEqual(["Abbrechen", "Übernehmen"]);
  });

  it("test_p6_ohne_spielraum_ist_der_regler_gesperrt", async () => {
    const { regler } = await oeffne(320, 320);
    expect(regler.disabled).toBe(true);
  });

  it("test_p6_ziehen_mit_gedrueckter_taste_bewegt_das_bild_eins_zu_eins", async () => {
    const { flaeche } = await doppelt();
    await zeiger(flaeche, "pointerdown", 200, 100);
    await zeiger(flaeche, "pointermove", 240, 120);
    erwarte(800, 837.5, 2000, 1125);
    expect(HTMLElement.prototype.setPointerCapture).toHaveBeenCalled();
    await zeiger(flaeche, "pointerup", 240, 120);
    await zeiger(flaeche, "pointermove", 300, 200);
    erwarte(800, 837.5, 2000, 1125);
  });

  it("test_p6_bewegen_ohne_gedrueckte_taste_wirkt_nicht", async () => {
    const { flaeche } = await doppelt();
    await zeiger(flaeche, "pointermove", 10, 10);
    await zeiger(flaeche, "pointermove", 300, 200);
    erwarte(1000, 937.5, 2000, 1125);
  });

  it.each([
    ["ArrowLeft", 900, 937.5],
    ["ArrowRight", 1100, 937.5],
    ["ArrowUp", 1000, 881.25],
    ["ArrowDown", 1000, 993.75],
    ["a", 1000, 937.5],
    ["PageDown", 1000, 937.5],
  ])("test_p6_taste_%s", async (key, x, y) => {
    const { flaeche } = await doppelt();
    await taste(flaeche, key);
    erwarte(x, y, 2000, 1125);
  });

  it("test_p6_am_rand_bleibt_er_stehen_und_reagiert_in_gegenrichtung_sofort", async () => {
    const { flaeche } = await doppelt();
    await zeiger(flaeche, "pointerdown", 0, 0);
    await zeiger(flaeche, "pointermove", 900, 900);
    erwarte(0, 0, 2000, 1125);
    await zeiger(flaeche, "pointermove", 890, 890);
    erwarte(50, 50, 2000, 1125);
    await zeiger(flaeche, "pointerup", 890, 890);
    for (let i = 0; i < 30; i += 1) await taste(flaeche, "ArrowRight");
    erwarte(2000, 50, 2000, 1125);
    await taste(flaeche, "ArrowLeft");
    erwarte(1900, 50, 2000, 1125);
  });

  it("test_p6_vergroessern_laesst_die_sichtbare_mitte_stehen", async () => {
    const { flaeche, regler } = await doppelt();
    await taste(flaeche, "ArrowRight");
    await taste(flaeche, "ArrowDown");
    // Mitte bei (2100 | 1556,25).
    await vergroessere(regler, 4);
    erwarte(1600, 1275, 1000, 562.5);
  });

  it("test_p6_uebernehmen_meldet_die_lage_und_abbrechen_nur_das_schliessen", async () => {
    const { el } = await doppelt();
    const gemeldet = [];
    for (const art of ["ccp-uebernehmen", "ccp-schliessen"]) el.addEventListener(art, (ev) => gemeldet.push([art, ev.detail]));
    const druecke = (name) => suche(el, "button").find((b) => b.textContent.trim() === name).click();
    druecke("Abbrechen");
    druecke("Übernehmen");
    expect(gemeldet.map(([art]) => art)).toEqual(["ccp-schliessen", "ccp-uebernehmen"]);
    expect(gemeldet[1][1]).toMatchObject({ zoom: 2, mx: 0.5, my: 0.5 });
  });

  it("test_p6_beim_schliessen_wird_das_bild_freigegeben", async () => {
    const { el, bild } = await oeffne();
    expect(bild.close).not.toHaveBeenCalled();
    el.remove();
    await ruhe(4);
    expect(bild.close).toHaveBeenCalledTimes(1);
  });
});
