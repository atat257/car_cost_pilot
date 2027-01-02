// Checkheft eines Fahrzeugs: die in den Einstellungen gewählten Kosten in zeitlicher Folge, am PC mit Druckansicht.
import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import { materialschilder, materialStile } from "../bausteine/material.js";
import { mitEinheit } from "../bausteine/wert.js";
import { druckeCheckheft, positionen } from "../druck/checkheft.js";
import { betrag, datum, zahl } from "../format.js";
import { eingabefeld, schalterfeld } from "../formular.js";
import { auswahl, formular, knoepfe, rahmen, rueckmeldung, tabellen } from "../stile.js";
import { symbol } from "../symbole.js";
import { AnsichtBasis } from "./basis.js";

export class Checkheft extends AnsichtBasis {
  static properties = {
    ...AnsichtBasis.properties,
    rechte: { attribute: false },
    unterpfad: {},
    _von: { state: true },
    _bis: { state: true },
    _kosten: { state: true },
  };

  static styles = [
    AnsichtBasis.styles,
    knoepfe,
    rahmen,
    auswahl,
    tabellen,
    formular,
    rueckmeldung,
    materialStile,
    css`
      .kopf { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; }
      .kopf h1 { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .werkzeuge { align-items: flex-end; }
      .werkzeuge .feld { width: 160px; }
      .werkzeuge .feldfuss { display: none; }
      .werkzeuge .knopf { height: 44px; }
      :host([schmal]) .werkzeuge .feld { flex: 1 1 140px; width: auto; }
      td { vertical-align: top; }
      td ul, .eintrag ul { margin: 4px 0 0; padding-left: 18px; }
      td b, .eintrag b { font-size: 14px; }
      td.n { white-space: nowrap; }
      td.n .marke { display: block; width: max-content; margin-top: 4px; }
      .eintrag .kosten { grid-column: 1 / -1; text-align: right; }
      tr.summe:hover { background: none; }
    `,
  ];

  constructor() {
    super();
    this._von = "";
    this._bis = "";
    this._kosten = false;
  }

  updated(geaendert) {
    if (geaendert.get("unterpfad") !== undefined) {
      this._daten = null;
      this.lade();
    }
  }

  async laden() {
    const f = (await this.api.fahrzeuge(true)).eintraege.find((x) => x.id === this.unterpfad);
    if (!f) return { fahrzeug: null };
    this.dispatchEvent(new CustomEvent("ccp-fahrzeug-gewaehlt", { detail: { id: f.id }, bubbles: true, composed: true }));
    const beginn = f.besitz?.beginn;
    const [antwort, eigene] = await Promise.all([this.api.checkheft(f.id), this.api.eigeneEinstellungen().catch(() => null)]);
    const eintraege = antwort.eintraege
      .map((e) => ({ ...e, vorbesitzer: beginn != null && e.datum < beginn }))
      .sort((a, b) => a.datum.localeCompare(b.datum) || (a.km ?? 0) - (b.km ?? 0));
    if (eigene?.checkheft_sortierung === "neu_alt") eintraege.reverse();
    return { fahrzeug: f, eintraege };
  }

  kopf() {
    const t = this.t;
    const f = this._daten?.fahrzeug;
    const zurueck = f ? `/car_cost_pilot/fahrzeuge/${f.id}` : "/car_cost_pilot/fahrzeuge";
    return html`<div class="kopf">
      <a class="symbolknopf" href=${zurueck} aria-label=${t.zurueck} title=${t.zurueck}>${symbol("zurueck")}</a>
      <h1>${t.checkheft}${f ? html` ${f.name}` : nothing}</h1>
    </div>`;
  }

  _auswahl() {
    return this._daten.eintraege.filter(
      (e) =>
        (!this._von || e.datum >= this._von) &&
        (!this._bis || e.datum <= this._bis),
    );
  }

  inhalt() {
    const t = this.t;
    const { fahrzeug: f, eintraege: alle } = this._daten;
    if (!f) return html`<p class="leer">${t.nicht_gefunden} <a href="/car_cost_pilot/fahrzeuge">${t.zu_den_fahrzeugen}</a></p>`;
    if (!alle.length) return html`<p class="leer">${t.checkheft_leer}</p>`;
    const eintraege = this._auswahl();
    const kosten = this._kosten;
    const summe = kosten && eintraege.filter((e) => !e.vorbesitzer).reduce((n, e) => n + e.betrag_cent, 0);
    const feld = (id, label, schluessel) =>
      eingabefeld({ id, label, art: "date", wert: this[schluessel], bei: (v) => (this[schluessel] = v) });
    const drucken = () =>
      druckeCheckheft({ fahrzeug: f, eintraege, kosten, summe, von: this._von, bis: this._bis, heute: this.heute, sprache: this.sprache });
    return html`<div class="werkzeuge">
        ${feld("von", t.zeitraum_von, "_von")} ${feld("bis", t.zeitraum_bis, "_bis")}
        ${this.rechte?.finanzdetails ? schalterfeld({ label: t.checkheft_kosten, an: kosten, bei: (an) => (this._kosten = an) }) : nothing}
        ${this.schmal
          ? nothing
          : html`<span class="luft"></span>
              <button type="button" class="knopf haupt" ?disabled=${!eintraege.length} @click=${drucken}>${t.checkheft_drucken}</button>`}
      </div>
      ${eintraege.length ? (this.schmal ? this._liste(eintraege, kosten, summe) : this._tabelle(eintraege, kosten, summe)) : html`<p class="leer">${t.checkheft_leer_zeitraum}</p>`}`;
  }

  _km(e) {
    return e.km == null ? "–" : mitEinheit(`${zahl(e.km, this.sprache)} km`);
  }

  _massnahme(e, kosten) {
    const t = this.t;
    return html`<b>${e.bezeichnung}</b>${e.unterart && e.unterart !== e.bezeichnung ? html`<small>${e.unterart}</small>` : nothing}
      ${e.material ? html`<small>${t.material}:</small>${materialschilder(e.material)}` : nothing}
      ${positionen(e, kosten, this.sprache, materialschilder)}
      ${e.bemerkung ? html`<small>${e.bemerkung}</small>` : nothing}`;
  }

  _marke(e) {
    return e.vorbesitzer ? html`<span class="marke">${this.t.checkheft_vorbesitzer}</span>` : nothing;
  }

  _tabelle(eintraege, kosten, summe) {
    const t = this.t;
    return html`<div class="tabelle"><table>
      <thead><tr><th>${t.datum}</th><th class="r">${t.kilometerstand}</th><th>${t.checkheft_massnahme}</th><th>${t.durchgefuehrt_von}</th>
        ${kosten ? html`<th class="r">${t.kosten}</th>` : nothing}</tr></thead>
      <tbody>
        ${eintraege.map(
          (e) => html`<tr>
            <td class="n">${datum(e.datum, this.sprache)}${this._marke(e)}</td>
            <td class="r">${this._km(e)}</td>
            <td>${this._massnahme(e, kosten)}</td>
            <td>${e.durchgefuehrt_von ?? "–"}</td>
            ${kosten ? html`<td class="r">${mitEinheit(betrag(e.betrag_cent, this.sprache))}</td>` : nothing}
          </tr>`,
        )}
        ${kosten ? html`<tr class="summe"><td colspan="4">${t.checkheft_summe}</td><td class="r">${mitEinheit(betrag(summe, this.sprache))}</td></tr>` : nothing}
      </tbody>
    </table></div>`;
  }

  _liste(eintraege, kosten, summe) {
    const t = this.t;
    return html`<div class="eintraege">
      ${eintraege.map(
        (e) => html`<div class="eintrag">
          <span>${datum(e.datum, this.sprache)} ${this._marke(e)}</span><span class="r">${this._km(e)}</span>
          <div class="ganz">${this._massnahme(e, kosten)}${e.durchgefuehrt_von ? html`<small>${e.durchgefuehrt_von}</small>` : nothing}</div>
          ${kosten ? html`<span class="kosten">${mitEinheit(betrag(e.betrag_cent, this.sprache))}</span>` : nothing}
        </div>`,
      )}
      ${kosten ? html`<div class="eintrag"><b>${t.checkheft_summe}</b><b class="r">${mitEinheit(betrag(summe, this.sprache))}</b></div>` : nothing}
    </div>`;
  }
}

if (!customElements.get("ccp-checkheft")) customElements.define("ccp-checkheft", Checkheft);
