// Jahresbalken in „Kosten“ und „Energie“: gefunden über Schaltfläche, Beschriftung und Zustand.
import { ruhe, suche } from "./hilfen.js";

export const JAHRE_AN = { eigene_einstellungen: { darstellung: "auto", jahre_zusammenfassen: "an" } };

export const jahrKnoepfe = (el) =>
  suche(el, "button[aria-expanded]").filter((b) => /^\d{4}$/.test(b.getAttribute("aria-label") ?? ""));
export const jahre = (el) => jahrKnoepfe(el).map((b) => b.getAttribute("aria-label"));
export const offeneJahre = (el) =>
  jahrKnoepfe(el).filter((b) => b.getAttribute("aria-expanded") === "true").map((b) => b.getAttribute("aria-label"));
export const jahr = (el, nr) => jahrKnoepfe(el).find((b) => b.getAttribute("aria-label") === `${nr}`);

export async function klappe(el, nr) {
  jahr(el, nr).click();
  await ruhe(6);
}

/** Die als Beschreibung angehängte Anzahl. */
export function anzahlText(el, nr) {
  const b = jahr(el, nr);
  const ziel = b.getRootNode().querySelector(`[id="${b.getAttribute("aria-describedby")}"]`);
  return ziel?.textContent.replace(/\s+/g, " ").trim();
}
