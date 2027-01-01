// „Kostenverteilung“: Balken, Liste der Anteile mit Unterarten, je Kilometer oder als Summe.
import { LitElement, css, html, nothing } from "../vendor/lit/lit-all.min.js";
import { betrag, dezimal } from "../format.js";
import { auswahl, detail, grundstile, knoepfe } from "../stile.js";
import { texte } from "../texte.js";
import { kategorieName } from "./diagramm.js";
import { umschaltgruppe } from "./wahl.js";
import { mitEinheit } from "./wert.js";

// Von diesen Zeilen erscheint höchstens die zur Besitzart passende.
const NUR_BEI_BESITZ = { wertverlust: "kauf", leasing_miete: "leasing_miete", dienstwagen: "dienstwagen" };

const bebucht = (k) => k.angerechnet_cent !== 0 || k.gezahlt_cent !== 0;

/** Kostenzeilen eines Fahrzeugs: Ausgaben absteigend nach Betrag, Einnahmen getrennt. */
export function kostenzeilen(kosten, besitzart, mit, t) {
  const passt = (name) => !(name in NUR_BEI_BESITZ) || NUR_BEI_BESITZ[name] === besitzart;
  const alle = Object.entries(kosten.kategorien)
    .filter(([name, k]) => passt(name) && bebucht(k))
    .map(([name, k]) => ({ schluessel: name, name: kategorieName(t, name), cent: k.angerechnet_cent }));
  const verlust = kosten.wertverlust.wertverlust_cent;
  if (mit && passt("wertverlust") && verlust !== 0 && verlust !== null) {
    alle.push({ schluessel: "wertverlust", name: t.kat_wertverlust, cent: verlust });
  }
  const ausgaben = alle.filter((z) => !z.schluessel.startsWith("einnahme")).sort((a, b) => b.cent - a.cent);
  return { ausgaben, einnahmen: alle.filter((z) => z.schluessel.startsWith("einnahme")) };
}

/** Bebuchte Unterarten einer Kategorie; "" steht für „ohne Unterart“. */
export function unterwerte(kosten, kategorie) {
  return Object.entries(kosten.unterarten?.[kategorie] ?? {})
    .filter(([, k]) => bebucht(k))
    .map(([unterart, k]) => ({ unterart, cent: k.angerechnet_cent }));
}

/** Reihenfolge der Unterarten: absteigend nach Betrag, „ohne Unterart“ zuletzt. */
export const nachBetrag = (a, b) => !a.unterart - !b.unterart || b.cent - a.cent;

export class Kostenband extends LitElement {
  static properties = {
    sprache: {},
    schmal: { type: Boolean, reflect: true },
    kosten: { attribute: false },
    gefahren: { attribute: false },
    besitzart: {},
    hinweise: { attribute: false },
    mit: { attribute: false },
    // Aufgeklappte Kategorien; die Menge hält die Ansicht je Fahrzeug.
    offen: { attribute: false },
    _jeKm: { state: true },
  };

  static styles = [
    grundstile,
    knoepfe,
    auswahl,
    detail,
    css`
      :host { display: block; }
      .kopf { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
      h2 { margin: 0; font-size: 14px; }
      .steuerung { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .gross { margin: 12px 0 0; font-size: 28px; font-weight: 600; font-variant-numeric: tabular-nums; }
      .gross small { font-size: 14px; font-weight: 400; color: var(--ccp-leise); }
      ul { list-style: none; margin: 0; padding: 0; }
      .zeile { display: grid; grid-template-columns: minmax(0, 12em) minmax(0, 1fr) 110px 52px; gap: 8px; align-items: center; padding: 4px; border-radius: 6px; }
      button.zeile { box-sizing: border-box; width: 100%; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .zeile .zahl { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .balken { display: block; height: 16px; min-width: 4px; border-radius: 4px; }
      .dreieck { display: inline-block; width: 1.2em; font-style: normal; }
      [aria-expanded="true"] .dreieck::before { content: "▾"; }
      [aria-expanded="false"] .dreieck::before { content: "▸"; }
      .unter { color: var(--ccp-leise); }
      /* Schriftgröße an den Zellen: die Spalten (in em) bleiben wie bei den Kategorien. */
      .unter > * { font-size: 13px; }
      .unter > :first-child { padding-left: 1.2em; }
      .unter .balken { height: 12px; opacity: 0.5; }
      :host([schmal]) .zeile { grid-template-columns: minmax(0, 1fr) auto auto; }
      :host([schmal]) .spur { grid-column: 1 / -1; grid-row: 2; }
      li.summe { border-top: 1px solid var(--ccp-rand); border-radius: 0; font-weight: 600; }
      .trenner { margin: 8px 0 0; padding: 8px 4px 0; border-top: 1px solid var(--ccp-rand); font-size: 12px; color: var(--ccp-leise); }
    `,
  ];

  constructor() {
    super();
    this.mit = true;
    this.offen = new Set();
    this._jeKm = true;
  }

  /** Wert einer Zeile in der gewählten Darstellung; ohne gefahrene Strecke gibt es keinen Wert je Kilometer. */
  _wert(cent) {
    if (!this._jeKm) return betrag(cent, this.sprache);
    return this.gefahren > 0 ? dezimal(cent / this.gefahren, 2, 2, this.sprache) : "–";
  }

  _schalte(schluessel, auf) {
    for (const s of schluessel) {
      if (auf) this.offen.add(s);
      else this.offen.delete(s);
    }
    this.requestUpdate();
  }

  /** `groesste` ist der längste Balken; ohne ihn (Einnahmen) gibt es keinen. */
  _spalten(name, z, anteil, groesste) {
    return html`<span>${name}</span>
      <span class="spur" aria-hidden="true">${groesste > 0 && z.cent > 0
        ? html`<i class="balken" style="width:${(100 * z.cent) / groesste}%;background:var(--ccp-d-${z.schluessel})"></i>`
        : nothing}</span>
      <span class="zahl">${mitEinheit(this._jeKm ? `${this._wert(z.cent)} ${texte(this.sprache).cent_km_kurz}` : this._wert(z.cent))}</span>
      <span class="zahl">${mitEinheit(anteil)}</span>`;
  }

  /** Zeile einer Kategorie, mit benannten Unterarten als Schaltfläche samt den Unterzeilen. */
  _zeile(z, anteil, groesste, klappbar) {
    if (!z.unter.length) {
      const name = klappbar ? html`<i class="dreieck" aria-hidden="true"></i>${z.name}` : z.name;
      return html`<li class="zeile">${this._spalten(name, z, anteil(z.cent), groesste)}</li>`;
    }
    const auf = this.offen.has(z.schluessel);
    const t = texte(this.sprache);
    return html`<li>
        <button type="button" class="zeile" aria-expanded=${auf ? "true" : "false"} @click=${() => this._schalte([z.schluessel], !auf)}>
          ${this._spalten(html`<i class="dreieck" aria-hidden="true"></i>${z.name}`, z, anteil(z.cent), groesste)}
        </button>
      </li>
      ${auf
        ? z.unter.map((u) => html`<li class="zeile unter">
            ${this._spalten(u.unterart || t.unterart_ohne, { cent: u.cent, schluessel: z.schluessel }, anteil(u.cent), groesste)}
          </li>`)
        : nothing}`;
  }

  render() {
    const t = texte(this.sprache);
    const kauf = this.besitzart === "kauf";
    const mit = kauf && this.mit;
    const k = this.kosten;
    const je = mit ? k.je_km.gesamt : k.je_km.gesamt_ohne_wertverlust;
    const summe = mit || !kauf ? k.gesamt_cent : k.gesamt_ohne_wertverlust_cent;
    const zeilen = kostenzeilen(k, this.besitzart, mit, t);
    const mitUnterarten = (z) => {
      const unter = unterwerte(k, z.schluessel).sort(nachBetrag);
      return { ...z, unter: unter.some((u) => u.unterart) ? unter : [] };
    };
    const ausgaben = zeilen.ausgaben.map(mitUnterarten);
    const einnahmen = zeilen.einnahmen.map(mitUnterarten);
    const basis = ausgaben.reduce((s, z) => s + Math.max(z.cent, 0), 0);
    // Alle Balken haben denselben Maßstab, auch die der Unterarten.
    const groesste = Math.max(0, ...ausgaben.flatMap((z) => [z.cent, ...z.unter.map((u) => u.cent)]));
    const anteil = (cent) => (cent > 0 && basis > 0 ? `${dezimal((100 * cent) / basis, 0, 0, this.sprache)} %` : "");
    const aufklappbar = [...ausgaben, ...einnahmen].filter((z) => z.unter.length).map((z) => z.schluessel);
    const alleOffen = aufklappbar.every((s) => this.offen.has(s));
    const gesamt = !this._jeKm ? betrag(summe, this.sprache) : je == null ? "–" : dezimal(je, 1, 1, this.sprache);
    return html`<div class="abschnitt"><div class="kopf">
        <h2>${t.kostenverteilung}</h2>
        <div class="steuerung">
          ${aufklappbar.length
            ? html`<button type="button" class="knopf" @click=${() => this._schalte(aufklappbar, !alleOffen)}>
                ${alleOffen ? t.alle_zuklappen : t.alle_aufklappen}
              </button>`
            : nothing}
          ${umschaltgruppe({
            eintraege: [{ wert: "km", text: t.je_km }, { wert: "summe", text: t.gesamt }],
            gewaehlt: this._jeKm ? "km" : "summe",
            bei: (w) => (this._jeKm = w === "km"),
            beschriftung: t.kostenverteilung,
          })}
        </div>
      </div>
      <p class="gross">${!this._jeKm ? gesamt : je == null ? t.keine_kosten_je_km : html`${gesamt} <small>${t.cent_je_km}</small>`}</p>
      <ul>
        ${ausgaben.map((z) => this._zeile(z, anteil, groesste, aufklappbar.length > 0))}
      </ul>
      ${einnahmen.length
        ? html`<p class="trenner">${t.einnahmen_nicht_im_balken}</p>
            <ul>
              ${einnahmen.map((z) => this._zeile(z, () => "", 0, aufklappbar.length > 0))}
            </ul>`
        : nothing}
      <ul>
        <li class="zeile summe"><span>${t.gesamt}</span><span class="spur"></span><span class="zahl">${mitEinheit(this._jeKm ? `${gesamt} ${t.cent_km_kurz}` : gesamt)}</span><span></span></li>
      </ul>
      ${this.hinweise.map((h) => html`<p class="hinweis">${h}</p>`)}</div>`;
  }
}

if (!customElements.get("ccp-kostenband")) customElements.define("ccp-kostenband", Kostenband);
