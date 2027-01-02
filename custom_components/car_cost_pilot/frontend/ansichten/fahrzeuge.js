// Fahrzeugkacheln mit Kosten je Kilometer; unter einer Fahrzeugkennung die Detailansicht.
import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import { haushaltskarte, haushaltStile } from "../bausteine/haushalt.js";
import { verbrauchstext } from "../bausteine/verbrauch.js";
import { besitzdauer, datum, dezimal, tageZurueck, zahl, zustand } from "../format.js";
import { schalterfeld } from "../formular.js";
import { auswahl, karten, formular, knoepfe } from "../stile.js";
import { istInaktiv, umschaltgruppe } from "../bausteine/wahl.js";
import { mitEinheit } from "../bausteine/wert.js";
import { AnsichtBasis } from "./basis.js";
import "./fahrzeug-detail.js";
import "./verwaltung-fahrzeuge.js";

export class Fahrzeuge extends AnsichtBasis {
  static properties = {
    ...AnsichtBasis.properties,
    rechte: { attribute: false },
    benutzer: {},
    zeitzone: {},
    unterpfad: {},
    jahre: { type: Boolean },
    inaktivAnzeigen: { type: Boolean },
    _neu: { state: true },
    _bereich: { state: true },
    _haushalt: { state: true },
  };

  static styles = [
    AnsichtBasis.styles,
    karten,
    formular,
    knoepfe,
    auswahl,
    haushaltStile,
    css`
      a.karte {
        display: block;
        color: inherit;
        text-decoration: none;
      }
      a.karte:focus-visible {
        outline: 2px solid var(--ccp-akzent);
        outline-offset: 2px;
      }
      .kopfknoepfe { display: flex; gap: 8px; margin-left: auto; }
      a.knopf { text-decoration: none; }
      .kopfzeile {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 12px;
      }
      .foto {
        display: block;
        width: calc(100% + 40px);
        margin: -20px -20px 12px;
        aspect-ratio: 16 / 9;
        object-fit: cover;
        border-radius: 12px 12px 0 0;
      }
      .karte .werte {
        row-gap: 4px;
        align-items: baseline;
      }
      .seit {
        display: inline-block;
        white-space: nowrap;
        font-size: 12px;
        color: var(--ccp-leise);
      }
      h2.gruppe {
        margin: 24px 0 8px;
        font-size: 14px;
      }
    `,
  ];

  constructor() {
    super();
    this._bereich = "jahr";
    this._hNr = 0;
  }

  connectedCallback() {
    super.connectedCallback();
    this._ladeHaushalt();
  }

  /** Unabhängig von den Kacheln; eine überholte Antwort zählt nicht. */
  async _ladeHaushalt() {
    if (this.unterpfad || !this.rechte?.finanzdetails) return;
    const nr = ++this._hNr;
    // „Gesamter Zeitraum“ sendet weder „von“ noch „bis“.
    const zeitraum = this._bereich === "gesamt" ? {}
      : { von: this._bereich === "jahr" ? `${this.heute.slice(0, 4)}-01-01` : tageZurueck(this.heute, 364) };
    const antwort = await this.api.haushalt(zeitraum).catch(() => ({ fehler: true }));
    if (nr === this._hNr) this._haushalt = antwort;
  }

  laden() {
    // Unter einer Fahrzeugkennung lädt die Detailansicht selbst.
    if (this.unterpfad) return Promise.resolve({ fahrzeuge: [], vergleich: null, bilder: {} });
    // Fällt nur vergleich aus, bleiben die Kacheln ohne Werte stehen.
    return Promise.all([
      this.api.fahrzeuge(Boolean(this.inaktivAnzeigen)),
      this.api.vergleich().catch(() => null),
      this.api.fahrzeugbilderKlein().catch(() => null),
    ]).then(([f, v, b]) => ({
      fahrzeuge: f.eintraege,
      vergleich: v && new Map(v.eintraege.map((k) => [k.fahrzeug_id, k])),
      bilder: b?.bilder ?? {},
    }));
  }

  updated(geaendert) {
    // Der erste Wert gehört zum Start; spätere Änderungen laden neu.
    const neu = (name) => geaendert.has(name) && geaendert.get(name) !== undefined;
    if (neu("inaktivAnzeigen") || neu("unterpfad")) this.lade();
    // Die Antwort enthält Summen mit und ohne Inaktive; der Schalter fragt nicht neu.
    if (neu("unterpfad")) this._ladeHaushalt();
  }

  render() {
    if (this.unterpfad) {
      return html`<ccp-fahrzeug-detail
        .api=${this.api}
        .sprache=${this.sprache}
        .heute=${this.heute}
        ?schmal=${this.schmal}
        .rechte=${this.rechte}
        .benutzer=${this.benutzer}
        .zeitzone=${this.zeitzone}
        .jahre=${this.jahre}
        .unterpfad=${this.unterpfad}
      ></ccp-fahrzeug-detail>`;
    }
    return super.render();
  }

  kopf() {
    return html`<div class="kopfzeile">
      ${schalterfeld({
        label: this.t.inaktive_anzeigen,
        an: Boolean(this.inaktivAnzeigen),
        bei: (an) =>
          this.dispatchEvent(new CustomEvent("ccp-inaktive-schalten", { detail: { an }, bubbles: true, composed: true })),
      })}
      <div class="kopfknoepfe">
        ${this._daten?.fahrzeuge.length >= 2
          ? html`<a class="knopf" href="/car_cost_pilot/vergleich">${this.t.vergleichen}</a>`
          : nothing}
        ${this.rechte?.verwalten
          ? html`<button type="button" class="knopf" @click=${() => (this._neu = true)}>${this.t.plus_fahrzeug}</button>`
          : nothing}
      </div>
    </div>
      ${this._neu
        ? html`<ccp-verwaltung-fahrzeuge
            .nurNeu=${true}
            .api=${this.api}
            .sprache=${this.sprache}
            .heute=${this.heute}
            ?schmal=${this.schmal}
            .rechte=${this.rechte}
            .zeitzone=${this.zeitzone}
            @ccp-fertig=${() => {
              this._neu = false;
              this.lade();
              this._ladeHaushalt();
            }}
          ></ccp-verwaltung-fahrzeuge>`
        : nothing}`;
  }

  inhalt() {
    const { fahrzeuge, vergleich, bilder } = this._daten;
    const karten = (liste) => html`<div class="karten">${liste.map((f) => this._karte(f, vergleich?.get(f.id), bilder[f.id]))}</div>`;
    const istAus = (f) => istInaktiv(f, this.heute);
    const inaktiv = this.inaktivAnzeigen ? fahrzeuge.filter(istAus) : [];
    const t = this.t;
    return html`${vergleich === null && fahrzeuge.length > 0
        ? html`<p class="meldung fehler" role="alert">${t.vergleich_fehler}</p>`
        : nothing}
      ${fahrzeuge.length === 0
        ? html`<p>${t.keine_fahrzeuge}</p>`
        : html`${this.rechte?.finanzdetails ? this._haushaltskarte() : nothing}
          ${karten(fahrzeuge.filter((f) => !istAus(f)))}
          ${inaktiv.length ? html`<h2 class="gruppe">${t.inaktive_fahrzeuge}</h2>${karten(inaktiv)}` : nothing}`}`;
  }

  _haushaltskarte() {
    const t = this.t;
    return haushaltskarte({
      h: this._haushalt,
      inaktivAnzeigen: this.inaktivAnzeigen,
      sprache: this.sprache,
      steuerung: umschaltgruppe({
        eintraege: [{ wert: "jahr", text: t.aktuelles_jahr }, { wert: "tage", text: t.letzte_365 }, { wert: "gesamt", text: t.zeitraum_gesamt }],
        gewaehlt: this._bereich,
        bei: (w) => {
          this._bereich = w;
          this._ladeHaushalt();
        },
        beschriftung: t.haushalt,
      }),
    });
  }

  _karte(f, k, bild) {
    const t = this.t;
    const zst = zustand(f.besitz, this.heute);
    const sorte = t.kraftstoff[f.kraftstoffart];
    const antrieb = {
      verbrenner: sorte,
      hev: `${sorte} ${t.antrieb.hev}`,
      phev: `${t.antrieb.phev} (${sorte} PHEV)`,
      elektro: t.antrieb.elektro,
    }[f.antrieb];
    const technik = [[f.hersteller, f.modell].filter(Boolean).join(" "), antrieb].filter(Boolean).join(", ");
    return html`<a class="karte" href=${`/car_cost_pilot/fahrzeuge/${f.id}`}>
      ${bild ? html`<img class="foto" src=${bild} alt=${f.name} loading="lazy" />` : nothing}
      <div class="titelzeile">
        <b>${f.name}</b>
        ${zst === "zustand_beendet" ? html`<small>${t.inaktiv}</small>` : nothing}
        ${zst === "zustand_geplant" ? html`<small>${t.zustand_geplant}</small>` : nothing}
      </div>
      <div>${technik}</div>
      ${f.kennzeichen ? html`<div class="kennzeichen">${f.kennzeichen}</div>` : nothing}
      ${f.besitz === null ? html`<p>${t.kein_besitz}</p>` : this._besitz(f, k, zst)}
    </a>`;
  }

  _besitz(f, k, zst) {
    const t = this.t;
    if (zst === "zustand_geplant") return html`<p>${t.ab_datum} ${datum(f.besitz.beginn, this.sprache)}</p>`;
    if (!k) return nothing;
    return html`${this._kosten(f, k)}
      <dl class="werte">
        <dt>${zst === "zustand_beendet" ? t.besitzdauer : t.in_besitz}</dt>
        <dd>${besitzdauer(k.zeit.besitzmonate, this.sprache)}</dd>
        <dt>${t.kilometerstand}</dt>
        <dd>
          ${this._km(k.km.km_aktuell)}
          ${f.besitz.km_beginn >= 20 && typeof k.km.gefahren === "number"
            ? html`<span class="seit">(${this._km(k.km.gefahren)} ${t.seit_uebernahme})</span>`
            : nothing}
        </dd>
      </dl>
      ${this._hinweise(k)}`;
  }

  _km(wert) {
    return mitEinheit(`${zahl(typeof wert === "number" ? Math.round(wert) : wert, this.sprache)} km`);
  }

  _kosten(f, k) {
    const t = this.t;
    if (!k.kosten) {
      const verbrauch = verbrauchstext(k, f.kraftstoffart, this.sprache);
      return verbrauch ? html`<div class="jekm">${verbrauch}</div>` : nothing;
    }
    const je = k.kosten.je_km.gesamt;
    if (je === null) return html`<div class="jekm">${t.keine_kosten_je_km}</div>`;
    return html`<div class="jekm"><b>${dezimal(je, 1, 1, this.sprache)}</b> ${t.cent_je_km}</div>`;
  }

  _hinweise(k) {
    const t = this.t;
    const codes = k.hinweise.map((h) => h.code);
    return html`${codes.includes("restwert_fehlt") ? html`<small>${t.hinweis.restwert_fehlt}</small>` : nothing}
      ${codes.includes("ladungen_fehlen") ? html`<small>${t.hinweis.ladungen_fehlen}</small>` : nothing}`;
  }
}

if (!customElements.get("ccp-fahrzeuge")) {
  customElements.define("ccp-fahrzeuge", Fahrzeuge);
}
