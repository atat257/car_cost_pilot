// Karte „Haushalt“ für „Fahrzeuge“ und „Vergleich“. Die Stile liefert haushaltStile, die Karte selbst stile.js.
import { betrag, datum, dezimal } from "../format.js";
import { texte } from "../texte.js";
import { mitEinheit } from "./wert.js";
import { css, html, nothing } from "../vendor/lit/lit-all.min.js";

export const haushaltStile = css`
  .haushalt { margin-bottom: 12px; }
  .haushaltkopf { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .haushaltkopf h2 { margin: 0; font-size: 14px; }
  :host([schmal]) .haushaltkopf { flex-direction: column; flex-wrap: nowrap; align-items: flex-start; }
  .summen { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 12px 0 0; padding-top: 12px; border-top: 1px solid var(--ccp-rand); }
  :host([schmal]) .summen { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summen dt { font-size: 12px; color: var(--ccp-leise); }
  .summen dd { margin: 0; font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .summen small { font-size: 12px; font-weight: 400; color: var(--ccp-leise); }
  .summen small.zusatz { display: block; }
  .haushaltfuss { margin: 8px 0 0; font-size: 12px; color: var(--ccp-leise); }
`;

/** `h` ist die Antwort { aktive, alle }, { fehler: true } oder während des Ladens undefined. */
export function haushaltskarte({ h, mit = true, inaktivAnzeigen, auswahl = false, sprache, steuerung = nothing }) {
  const t = texte(sprache);
  return html`<section class="karte haushalt">
    <div class="haushaltkopf"><h2>${t.haushalt}</h2>${steuerung}</div>
    ${h ? inhalt(h, mit, inaktivAnzeigen, auswahl, sprache, t) : nothing}
  </section>`;
}

// Gewählte Fahrzeuge zählen alle, auch inaktive.
function inhalt(h, mit, inaktivAnzeigen, auswahl, sprache, t) {
  if (h.fehler) return html`<p class="meldung fehler" role="alert">${t.bereich_fehler}</p>`;
  const s = inaktivAnzeigen || auswahl ? h.alle : h.aktive;
  const ohne = inaktivAnzeigen || auswahl ? 0 : (h.alle?.fahrzeuge ?? 0) - (h.aktive?.fahrzeuge ?? 0);
  const ausgelassen = ohne === 0 ? "" : ohne === 1 ? t.ohne_inaktive_eins : t.ohne_inaktive.replace("{n}", ohne);
  if (!s) return html`<p class="haushaltfuss">${[t.keine_daten_zeitraum, ausgelassen].filter(Boolean).join(", ")}</p>`;
  const geld = (x) => mitEinheit(betrag(x, sprache));
  const wert = (name, inhalt) => html`<div><dt>${name}</dt><dd>${inhalt}</dd></div>`;
  const jeMonat = mit ? s.je_monat : s.je_monat_ohne_wertverlust;
  const [eins, viele] = auswahl ? [t.haushalt_fuss_wahl_eins, t.haushalt_fuss_wahl] : [t.haushalt_fuss_eins, t.haushalt_fuss];
  const fuss = (s.fahrzeuge === 1 ? eins : viele)
    .replace("{von}", datum(s.von, sprache))
    .replace("{bis}", datum(s.bis, sprache))
    .replace("{n}", s.fahrzeuge);
  return html`<dl class="summen">
      ${wert(t.haushalt_kosten, geld(mit ? s.gesamt_cent : s.gesamt_ohne_wertverlust_cent))}
      ${wert(t.haushalt_energie, geld(s.energie_cent))}
      ${wert(t.haushalt_gefahren, html`${dezimal(s.gefahren, 0, 0, sprache)} <small>km</small>`)}
      ${wert(t.haushalt_je_monat, jeMonat === null ? html`– <small class="zusatz">${t.durchschnitt_ab}</small>` : geld(jeMonat))}
    </dl>
    <p class="haushaltfuss">${[fuss, ausgelassen].filter(Boolean).join(", ")}</p>`;
}
