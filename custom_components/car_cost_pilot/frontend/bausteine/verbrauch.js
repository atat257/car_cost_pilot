import { dezimal, mengeneinheit } from "../format.js";
import { texte } from "../texte.js";
import { html, nothing } from "../vendor/lit/lit-all.min.js";

const vorhanden = (x) => x !== null && x !== undefined;

/** Verbrauch je Antrieb für Kachel und Detailansicht, ohne Wert null. Zahl und Einheit bleiben zusammen. */
export function verbrauchstext(k, kraftstoffart, sprache, kurz = false) {
  const t = texte(sprache);
  // In der Kurzform steht „je 100 km“ in der Spaltenüberschrift.
  const je = kurz ? "" : "/100 km";
  const wert = (x, stellen, einheit, naeherung) => html`<span class="zahl"
    >${naeherung ? html`<span aria-hidden="true">≈ </span><span class="nur-leser">${t.naeherung} </span>` : nothing}<b
      >${dezimal(x, stellen, stellen, sprache)}</b
    > <small>${einheit}</small></span
  >`;
  if (kraftstoffart === "strom") {
    const strom = k.strom;
    return vorhanden(strom?.real_kwh_100km) ? wert(strom.real_kwh_100km, 1, `kWh${je}`, strom.naeherung) : null;
  }
  const mix = k.mix;
  if (vorhanden(mix?.l_100km) && vorhanden(mix.kwh_100km)) {
    return html`${wert(mix.l_100km, 1, "L")} + ${wert(mix.kwh_100km, 1, `kWh${je}`, true)}`;
  }
  const l = k.verbrauch.real_l_100km;
  return vorhanden(l) ? wert(l, 2, `${mengeneinheit(kraftstoffart)}${je}`) : null;
}
