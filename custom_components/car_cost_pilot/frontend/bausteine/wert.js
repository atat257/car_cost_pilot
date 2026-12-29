// Werte mit Einheit: Die Einheit steht kleiner und grau hinter der Zahl und bleibt in ihrer Zeile.
import { html } from "../vendor/lit/lit-all.min.js";

/** „37,73 €/100 km“ als Zahl und kleine Einheit; Text ohne Zahl oder ohne Einheit bleibt, wie er ist. */
export function mitEinheit(text) {
  const treffer = /^([-+−]?\d[\d.,’\u202f\u00a0]*)[\s\u00a0]+((?:€|ct|km|kWh|kg|L|%)(?:\/.*)?)$/.exec(text);
  return treffer ? html`<span class="wert">${treffer[1]}\u00a0<small>${treffer[2]}</small></span>` : text;
}
