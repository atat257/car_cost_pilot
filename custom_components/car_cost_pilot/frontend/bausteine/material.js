// Mehrere Materialien in einem Text: Trennung wie im Server (kern/material.py) und Anzeige als Schilder.
import { css, html } from "../vendor/lit/lit-all.min.js";

/** Trennt an Zeilenumbruch und Komma; ein Komma direkt zwischen zwei Ziffern („4,5 L“) trennt nicht. */
export const TRENNER = /\n|,(?!(?<=\d,)\d)/;

/** Einzelne Materialien ohne Leere und ohne Dopplungen (Groß- und Kleinschreibung egal). */
export function trenne(text) {
  const teile = new Map();
  for (const teil of String(text ?? "").split(TRENNER)) {
    const t = teil.trim();
    if (t && !teile.has(t.toLowerCase())) teile.set(t.toLowerCase(), t);
  }
  return [...teile.values()];
}

export const materialschilder = (text) =>
  html`<span class="materialschilder">${trenne(text).map((m) => html`<span class="materialschild">${m}</span>`)}</span>`;

export const materialStile = css`
  .materialschilder { display: flex; flex-wrap: wrap; gap: 4px; margin: 2px 0; }
  .materialschild {
    padding: 1px 8px;
    border: 1px solid var(--ccp-rand);
    border-radius: 10px;
    font-size: 12px;
    font-weight: 400;
    overflow-wrap: anywhere;
  }
`;
