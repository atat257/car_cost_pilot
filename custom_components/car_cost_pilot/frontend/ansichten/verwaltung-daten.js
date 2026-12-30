// Verwaltungsbereich Export und Import: alle Daten herunterladen, Exportdatei prüfen und einspielen.
import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import { herunterladen } from "../bruecke.js";
import { zahl } from "../format.js";
import { VerwaltungBasis } from "./verwaltung-basis.js";

const HOECHSTENS = 20 * 1024 * 1024;
const MELDUNGEN = 100;
const SPALTEN = ["neu", "unveraendert", "konflikt", "fehler"];

export class VerwaltungDaten extends VerwaltungBasis {
  static properties = {
    ...VerwaltungBasis.properties,
    _bericht: { state: true },
    _laedt: { state: true },
    _ort: { state: true },
  };

  static styles = [
    ...VerwaltungBasis.styles,
    css`
      .karte + .karte { margin-top: 16px; }
      .karte p { margin: 8px 0; max-width: 72ch; }
      .karte h4 { margin: 16px 0 4px; font-size: 14px; }
      .tabelle { max-width: 560px; }
      .tabelle tbody tr { cursor: auto; }
      .gruende { margin: 0; padding-left: 18px; }
      .meldung { margin: 12px 0; }
      .knopfzeile { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
      :host([schmal]) th, :host([schmal]) td { padding-left: 6px; padding-right: 6px; }
      :host([schmal]) th { font-size: 11px; }
    `,
  ];

  constructor() {
    super();
    this._bericht = null;
    this._laedt = null;
    this._ort = "sichern";
  }

  async laden() {
    return {};
  }

  /** Führt genau einen Schritt zugleich aus; `was` benennt ihn für die Anzeige. */
  async _schritt(was, tun) {
    this._laedt = was;
    this._ort = was === "sichern" ? "sichern" : "einlesen";
    this._meldung = null;
    try {
      await tun();
    } catch (fehler) {
      this._meldeFehler(fehler);
    } finally {
      this._laedt = null;
    }
  }

  _exportieren() {
    return this._schritt("sichern", async () => herunterladen((await this.api.exportVorbereiten()).url));
  }

  async _gewaehlt(ereignis) {
    const datei = ereignis.target.files[0];
    // Dieselbe Datei darf noch einmal gewählt werden.
    ereignis.target.value = "";
    if (!datei) return;
    this._bericht = null;
    this._frage = false;
    const t = this.t.daten;
    if (datei.size > HOECHSTENS) {
      this._ort = "einlesen";
      this._meldung = { text: t.zu_gross, fehler: true };
      return;
    }
    await this._schritt("pruefen", async () => {
      try {
        this._bericht = await this.api.importPruefen(datei);
      } catch (fehler) {
        const text = { ungueltige_daten: t.nicht_lesbar, zu_gross: t.zu_gross }[fehler.code];
        throw text ? { ...fehler, text } : fehler;
      }
    });
  }

  _einspielen() {
    return this._schritt("einspielen", async () => {
      const { import_id: id } = this._bericht;
      this._frage = false;
      try {
        const tabellen = await this.api.importAusfuehren(id);
        const n = Object.values(tabellen).reduce((summe, z) => summe + z.neu, 0);
        this._meldung = { text: this.t.daten.fertig.replace("{n}", zahl(n, this.sprache)), fehler: false };
        this.dispatchEvent(new CustomEvent("ccp-offene-geaendert", { bubbles: true, composed: true }));
      } catch (fehler) {
        throw fehler.code === "ungueltige_daten" ? { ...fehler, text: this.t.daten.abgelaufen } : fehler;
      } finally {
        this._bericht = null;
      }
    });
  }

  inhalt() {
    const t = this.t.daten;
    // Eine Meldung steht in der Karte, zu der sie gehört.
    const meldung = (ort) => (ort === this._ort ? this.meldungHtml() : nothing);
    return html`<section class="karte">
        <h3>${t.sichern}</h3>
        <p>${t.export_text}</p>
        <p class="hinweis">${t.export_warnung}</p>
        <div class="knopfzeile">
          <button type="button" class="knopf" ?disabled=${this._laedt} @click=${() => this._exportieren()}>${t.export_knopf}</button>
        </div>
        ${meldung("sichern")}
      </section>
      <section class="karte">
        <h3>${t.einlesen}</h3>
        <p>${t.import_text}</p>
        <input type="file" accept=".json,application/json" hidden aria-label=${t.waehlen} @change=${(e) => this._gewaehlt(e)} />
        <div class="knopfzeile">
          <button type="button" class="knopf" ?disabled=${this._laedt} @click=${() => this.renderRoot.querySelector("input[type=file]").click()}>
            ${t.waehlen}
          </button>
        </div>
        ${meldung("einlesen")}
        ${this._laedt === "pruefen" ? html`<p class="leise" role="status">${t.prueft}</p>` : nothing}
        ${this._bericht ? this._pruefbericht(this._bericht.pruefbericht) : nothing}
      </section>`;
  }

  _pruefbericht(b) {
    const t = this.t.daten;
    const tabellen = Object.entries(b.tabellen).filter(([, z]) => SPALTEN.some((s) => z[s] > 0));
    const neu = zahl(tabellen.reduce((n, [, z]) => n + z.neu, 0), this.sprache);
    const text = !b.gueltig ? t.ungueltig : neu === "0" ? t.nichts_neu : t.gueltig;
    return html`<p class=${b.gueltig ? "meldung" : "meldung fehler"} role=${b.gueltig ? "status" : "alert"}>${text}</p>
      ${b.synthetisch ? html`<p class="hinweis">${t.synthetisch}</p>` : nothing}
      ${tabellen.length
        ? html`<div class="tabelle"><table>
            <thead><tr><th>${this.t.vw.tabelle}</th>${SPALTEN.map((s) => html`<th class="r">${t[s]}</th>`)}</tr></thead>
            <tbody>
              ${tabellen.map(
                ([name, z]) => html`<tr><td>${this.t.vw.tabellen[name]}</td>${SPALTEN.map((s) => html`<td class="r">${z[s] ? zahl(z[s], this.sprache) : "–"}</td>`)}</tr>`,
              )}
            </tbody>
          </table></div>`
        : nothing}
      ${b.meldungen.length
        ? html`<h4>${t.meldungen}</h4>
            <ul class="gruende">${b.meldungen.map((m) => html`<li>${this._grund(m)}</li>`)}</ul>
            ${b.meldungen.length === MELDUNGEN ? html`<p class="hinweis">${t.weitere}</p>` : nothing}`
        : nothing}
      ${b.gueltig && neu !== "0" ? this._bestaetigen(neu) : nothing}`;
  }

  /** Der Server nennt nur einen festen Grund, Tabelle, Zeile und Feld. */
  _grund(m) {
    const t = this.t.daten;
    const text = t.grund[m.grund].replace("{spalte}", m.spalte);
    if (m.zeile === undefined) return text;
    return t.meldung.replace("{tabelle}", this.t.vw.tabellen[m.tabelle]).replace("{zeile}", m.zeile).replace("{text}", text);
  }

  _bestaetigen(n) {
    const t = this.t.daten;
    if (!this._frage) {
      return html`<div class="knopfzeile">
        <button type="button" class="knopf haupt" ?disabled=${this._laedt} @click=${() => (this._frage = true)}>${t.einspielen.replace("{n}", n)}</button>
      </div>`;
    }
    return html`<p>${t.einspielen_frage.replace("{n}", n)}</p>
      <div class="knopfzeile">
        <button type="button" class="knopf" @click=${() => (this._frage = false)}>${this.t.abbrechen}</button>
        <button type="button" class="knopf haupt" ?disabled=${this._laedt} @click=${() => this._einspielen()}>${t.ja}</button>
      </div>`;
  }
}

if (!customElements.get("ccp-verwaltung-daten")) customElements.define("ccp-verwaltung-daten", VerwaltungDaten);
