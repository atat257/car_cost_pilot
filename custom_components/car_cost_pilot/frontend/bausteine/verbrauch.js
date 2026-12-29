import { dezimal, mengeneinheit } from "../format.js";
import { texte } from "../texte.js";
import { html, nothing } from "../vendor/lit/lit-all.min.js";

const vorhanden = (x) => x !== null && x !== undefined;

/** Einziger Verbrauchswert je 100 km samt Einheit; null ohne Wert und beim Plug-in-Hybrid mit zwei Werten. */
export function verbrauchswert(k, kraftstoffart) {
  if (kraftstoffart === "strom") {
    const x = k.strom?.real_kwh_100km;
    return vorhanden(x) ? { zahl: Number(x), einheit: "kWh" } : null;
  }
  if (vorhanden(k.mix?.l_100km) && vorhanden(k.mix.kwh_100km)) return null;
  const x = k.verbrauch.real_l_100km;
  return vorhanden(x) ? { zahl: Number(x), einheit: mengeneinheit(kraftstoffart) } : null;
}

/** Verbrauch je Antrieb für Kachel, Vergleich und Detailansicht, ohne Wert null. Zahl und Einheit bleiben zusammen. */
export function verbrauchstext(k, kraftstoffart, sprache) {
  const t = texte(sprache);
  const wert = (x, stellen, einheit, naeherung) => html`<span class="zahl"
    title=${naeherung ? t.naeherung : nothing}
    >${naeherung ? html`<span class="nur-leser">${t.naeherung} </span>` : nothing}<b
      >${dezimal(x, stellen, stellen, sprache)}</b
    > <small>${einheit}</small></span
  >`;
  if (kraftstoffart === "strom") {
    const strom = k.strom;
    return vorhanden(strom?.real_kwh_100km) ? wert(strom.real_kwh_100km, 1, "kWh/100 km", strom.naeherung) : null;
  }
  const mix = k.mix;
  if (vorhanden(mix?.l_100km) && vorhanden(mix.kwh_100km)) {
    return html`${wert(mix.l_100km, 1, "L")} + ${wert(mix.kwh_100km, 1, "kWh/100 km", true)}`;
  }
  const l = k.verbrauch.real_l_100km;
  return vorhanden(l) ? wert(l, 2, `${mengeneinheit(kraftstoffart)}/100 km`) : null;
}
