// Verwaltungsbereich Export und Import: alle Daten herunterladen, Exportdatei prüfen und einspielen.
import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import { herunterladen } from "../bruecke.js";
import "../bausteine/dialog.js";
import { umschaltgruppe, istInaktiv } from "../bausteine/wahl.js";
import { nachText, datum, dezimal, heute, zahl } from "../format.js";
import { VerwaltungBasis } from "./verwaltung-basis.js";

const HOECHSTENS = 20 * 1024 * 1024;
const MELDUNGEN = 100;
const SPALTEN = ["neu", "unveraendert", "erkannt", "konflikt", "fehler"];
/** Gespeicherte Ganzzahl in Cent bzw. Tausendsteln und ihr Teiler. */
const TEILER = [
  [/_cent$/, 100],
  [/_ml$|_wh$|^wh_/, 1000],
];
/** Felder, die als 0 oder 1 gespeichert sind. */
const JA_NEIN = new Set(["voll", "ende_geplant", "versicherung_inklusive", "leistungszeitraum"]);

const ZUSAMMENGESETZT = new Set(["positionen", "betraege", "pflichtfelder", "quelle_kraftstoff", "quelle_strom"]);
/** Felder mit festen Codes, die als Beschriftung erscheinen. */
const CODES = new Set(["art", "bezugsweg", "finanzierung", "antrieb", "kraftstoffart", "quelle_art", "ladeart", "kategorie", "bordcomputer_art"]);

export class VerwaltungDaten extends VerwaltungBasis {
  static properties = {
    ...VerwaltungBasis.properties,
    _bericht: { state: true },
    _laedt: { state: true },
    _ort: { state: true },
    _auswahl: { state: true },
    _gewaehlte: { state: true },
    _fahrzeuge: { state: true },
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
      .gruende, .ziele { overflow-wrap: anywhere; }
      summary { cursor: pointer; }
      .ziel { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin: 8px 0; }
      .ziel p { margin: 0; }
      :host([schmal]) .ziel { flex-direction: column; align-items: stretch; }
      .ziel select { min-height: 36px; font: inherit; color: inherit; background: var(--ccp-flaeche); border: 1px solid var(--ccp-linie); border-radius: 8px; padding: 4px 8px; }
      .wahl { display: flex; flex-direction: column; gap: 4px; margin: 8px 0; }
      .wahl label { display: flex; align-items: center; gap: 8px; min-height: 32px; }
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
    this._auswahl = "alle";
    this._gewaehlte = [];
    this._fahrzeuge = [];
    this._ziele = {};
  }

  async laden() {
    return {};
  }

  async _waehleUmfang(wert) {
    this._auswahl = wert;
    if (wert !== "einzeln") return;
    try {
      const { eintraege } = await this.api.fahrzeuge(true);
      const tag = heute(this.hass?.config?.time_zone);
      // Inaktive stehen am Ende.
      const nach = nachText(this.sprache, (f) => f.name);
      this._fahrzeuge = eintraege
        .map((f) => ({ ...f, inaktiv: istInaktiv(f, tag) }))
        .sort((a, b) => a.inaktiv - b.inaktiv || nach(a, b));
    } catch (fehler) {
      this._ort = "sichern";
      this._meldeFehler(fehler);
    }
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
    const fahrzeuge = this._auswahl === "einzeln" ? this._gewaehlte : undefined;
    return this._schritt("sichern", async () => herunterladen((await this.api.exportVorbereiten(fahrzeuge)).url));
  }

  async _gewaehlt(ereignis) {
    const datei = ereignis.target.files[0];
    // Dieselbe Datei darf noch einmal gewählt werden.
    ereignis.target.value = "";
    if (!datei) return;
    this._bericht = null;
    this._frage = false;
    this._ziele = {};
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

  _waehleZiel(id, wert) {
    this._ziele = { ...this._ziele, [id]: wert };
    this._frage = false;
    return this._schritt("ziele", async () => {
      try {
        this._bericht = await this.api.importZiele(this._bericht.import_id, this._ziele);
      } catch (fehler) {
        this._bericht = null;
        throw fehler.code === "ungueltige_daten" ? { ...fehler, text: this.t.daten.abgelaufen } : fehler;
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
    const einzeln = this._auswahl === "einzeln";
    return html`<section class="karte">
        <h3>${t.sichern}</h3>
        ${umschaltgruppe({
          eintraege: [{ wert: "alle", text: t.alle }, { wert: "einzeln", text: t.einzelne }],
          gewaehlt: this._auswahl,
          bei: (wert) => this._waehleUmfang(wert),
          beschriftung: t.export_auswahl,
        })}
        <p>${einzeln ? t.export_text_einzeln : t.export_text}</p>
        ${einzeln ? this._fahrzeugliste() : nothing}
        <p class="hinweis">${t.export_warnung}</p>
        <div class="knopfzeile">
          <button type="button" class="knopf" ?disabled=${this._laedt || (einzeln && !this._gewaehlte.length)} @click=${() => this._exportieren()}>${t.export_knopf}</button>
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

  _fahrzeugliste() {
    return html`<div class="wahl">
      ${this._fahrzeuge.map(
        (f) => html`<label>
          <input
            type="checkbox"
            .checked=${this._gewaehlte.includes(f.id)}
            @change=${(e) => (this._gewaehlte = e.target.checked ? [...this._gewaehlte, f.id] : this._gewaehlte.filter((id) => id !== f.id))}
          />
          <span>${f.name}${f.inaktiv ? ` ${this.t.inaktiv}` : nothing}</span>
        </label>`,
      )}
    </div>`;
  }

  _pruefbericht(b) {
    const t = this.t.daten;
    const tabellen = Object.entries(b.tabellen).filter(([, z]) => SPALTEN.some((s) => z[s] > 0));
    const neu = zahl(tabellen.reduce((n, [, z]) => n + z.neu, 0), this.sprache);
    const text = !b.gueltig ? t.ungueltig : neu === "0" ? t.nichts_neu : t.gueltig;
    const konflikte = b.meldungen.filter((m) => m.abweichungen?.length);
    const gruende = b.meldungen.filter((m) => !m.abweichungen?.length);
    const erkannt = tabellen.reduce((n, [, z]) => n + (z.erkannt ?? 0), 0);
    // Die Spalte „Erkannt“ erscheint nur, wenn etwas erkannt wurde.
    const spalten = SPALTEN.filter((s) => s !== "erkannt" || erkannt > 0);
    const ort = (m) => t.ort.replace("{tabelle}", this.t.vw.tabellen[m.tabelle]).replace("{zeile}", m.zeile);
    return html`<p class=${b.gueltig ? "meldung" : "meldung fehler"} role=${b.gueltig ? "status" : "alert"}>${text}</p>
      ${b.synthetisch ? html`<p class="hinweis">${t.synthetisch}</p>` : nothing}
      ${konflikte.length
        ? html`<p class="meldung fehler">${t.abgelehnt}</p>
            <ul class="gruende">${konflikte.map((m) => html`<li>${this._konflikt(m)}</li>`)}</ul>`
        : nothing}
      ${b.fahrzeuge?.length ? this._zielwahl(b.fahrzeuge) : nothing}
      ${tabellen.length
        ? html`<div class="tabelle"><table>
            <thead><tr><th>${this.t.vw.tabelle}</th>${spalten.map((s) => html`<th class="r">${t[s]}</th>`)}</tr></thead>
            <tbody>
              ${tabellen.map(
                ([name, z]) => html`<tr><td>${this.t.vw.tabellen[name]}</td>${spalten.map((s) => html`<td class="r">${z[s] ? zahl(z[s], this.sprache) : "–"}</td>`)}</tr>`,
              )}
            </tbody>
          </table></div>`
        : nothing}
      ${b.erkannte?.length
        ? html`<p>${erkannt === 1 ? t.erkannt_satz_1 : t.erkannt_satz.replace("{n}", zahl(erkannt, this.sprache))}</p>
            <details>
              <summary>${t.liste}</summary>
              <ul class="gruende">${b.erkannte.map((m) => html`<li>${ort(m)}</li>`)}</ul>
            </details>`
        : nothing}
      ${b.hinweise?.length
        ? html`<details>
            <summary>${t.hinweise}</summary>
            <ul class="gruende">${b.hinweise.map((m) => html`<li>${ort(m)}: ${t.hinweis[m.grund]}</li>`)}</ul>
          </details>`
        : nothing}
      ${gruende.length
        ? html`<h4>${t.meldungen}</h4>
            <ul class="gruende">${gruende.map((m) => html`<li>${this._grund(m)}</li>`)}</ul>
            ${b.meldungen.length === MELDUNGEN ? html`<p class="hinweis">${t.weitere}</p>` : nothing}`
        : nothing}
      ${b.gueltig && neu !== "0" ? this._bestaetigen(neu, b.fahrzeuge ?? []) : nothing}`;
  }

  _zielsatz(z) {
    const t = this.t.daten;
    if (!z.ziel) return `${z.name} → ${t.ziel_waehlen}`;
    if (z.ziel === "neu") return `${z.name} → ${t.ziel_neu}`;
    const grund = z.grund ? ` (${t.ziel_grund[z.grund]})` : "";
    return `${z.name} → ${t.ziel_vorhanden.replace("{name}", z.ziel_name)}${grund}`;
  }

  _zielwahl(fahrzeuge) {
    const t = this.t.daten;
    return html`<h4>${t.ziel_titel}</h4>
      <div class="ziele">
        ${fahrzeuge.map(
          (z) => html`<div class="ziel">
            <p>${this._zielsatz(z)}</p>
            ${z.fest
              ? nothing
              : html`<select aria-label="${t.ziel_titel}: ${z.name}" ?disabled=${this._laedt} @change=${(e) => this._waehleZiel(z.id, e.target.value)}>
                  ${z.ziel ? nothing : html`<option value="" selected disabled>–</option>`}
                  <option value="neu" ?selected=${z.ziel === "neu"}>${t.neu_anlegen}</option>
                  ${z.moeglich.map((m) => html`<option value=${m.id} ?selected=${z.ziel === m.id}>${m.name}</option>`)}
                </select>`}
          </div>`,
        )}
      </div>`;
  }

  /** „Tankung vom 03.05.2026, 45.210 km: Liter vorhanden 41,20, Datei 42,10“. */
  _konflikt(m) {
    const t = this.t.daten;
    let kopf = this.t.vw.tabellen[m.tabelle];
    if (m.datum) kopf = t.vom.replace("{eintrag}", kopf).replace("{datum}", datum(m.datum.slice(0, 10), this.sprache));
    if (m.km != null) kopf += `, ${zahl(m.km, this.sprache)} km`;
    const werte = m.abweichungen.map((a) => {
      // „art“ meint beim Bordcomputer etwas anderes als beim Besitz.
      const bordcomputer = m.tabelle === "bordcomputer" && a.feld === "art";
      const feld = bordcomputer ? "bordcomputer_art" : a.feld;
      return t.vergleich
        .replace("{feld}", bordcomputer ? t.feld_bordcomputer_art : t.feld[a.feld])
        .replace("{vorhanden}", this._wert(feld, a.vorhanden))
        .replace("{datei}", this._wert(feld, a.datei));
    });
    return `${kopf}: ${werte.join("; ")}`;
  }

  /** Listen und Objekte in Worten; die Datei ist hier noch ungeprüft. */
  _zusammengesetzt(feld, wert) {
    const { vw, material } = this.t;
    const liste = Array.isArray(wert) ? wert : [];
    if (feld === "positionen") return liste.map((p) => `${p?.bezeichnung} ${this._wert("betrag_cent", p?.betrag_cent)}`).join(", ");
    if (feld === "betraege") return liste.map((b) => `${this._wert("ab", b?.ab)}: ${this._wert("betrag_cent", b?.betrag_cent)}`).join(", ");
    if (feld === "pflichtfelder") {
      const namen = { ...vw.profil, material };
      return Object.entries(wert)
        .map(([gruppe, felder]) => `${vw.gruppe[gruppe] ?? gruppe}: ${[felder].flat().map((k) => namen[k] ?? k).join(", ") || "–"}`)
        .join(" / ");
    }
    return wert.typ === "manuell" ? vw.von_hand : `${vw.online}: ${wert.domain} (${wert.fahrzeug_id})`;
  }

  /** Beschriftung zu einem gespeicherten Code; Unbekanntes bleibt, wie es ist. */
  _code(feld, wert) {
    const { vw, kraftstoff, quelle_art, kat, daten } = this.t;
    if (feld === "ladeart") return String(wert).toUpperCase();
    const namen = {
      art: vw.besitzart,
      bezugsweg: vw.weg,
      finanzierung: vw.finanzierungsart,
      antrieb: vw.antrieb,
      kraftstoffart: kraftstoff,
      quelle_art: { ...quelle_art, verkauf: daten.quelle_verkauf },
      kategorie: kat,
      bordcomputer_art: daten.bordcomputer_art,
    }[feld];
    const text = namen[wert] ?? String(wert);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  _wert(feld, wert) {
    if (wert === null || wert === undefined) return "–";
    if (ZUSAMMENGESETZT.has(feld)) return this._zusammengesetzt(feld, wert);
    if (CODES.has(feld)) return this._code(feld, wert);
    if (JA_NEIN.has(feld)) return wert ? this.t.daten.wahr : this.t.daten.falsch;
    const teiler = TEILER.find(([muster]) => muster.test(feld))?.[1];
    if (teiler) return dezimal(wert / teiler, 2, teiler === 1000 ? 3 : 2, this.sprache);
    if (/^\d{4}-\d{2}-\d{2}/.test(wert)) return datum(wert.slice(0, 10), this.sprache);
    return typeof wert === "number" ? zahl(wert, this.sprache) : String(wert);
  }

  /** Der Server nennt nur einen festen Grund, Tabelle, Zeile und Feld. */
  _grund(m) {
    const t = this.t.daten;
    const text = t.grund[m.grund].replace("{spalte}", m.spalte);
    if (m.zeile === undefined) return text;
    return t.meldung.replace("{tabelle}", this.t.vw.tabellen[m.tabelle]).replace("{zeile}", m.zeile).replace("{text}", text);
  }

  _bestaetigen(n, fahrzeuge) {
    const t = this.t.daten;
    const zu = () => (this._frage = false);
    return html`<div class="knopfzeile">
        <button type="button" class="knopf haupt" ?disabled=${this._laedt} @click=${() => (this._frage = true)}>${t.einspielen.replace("{n}", n)}</button>
      </div>
      ${this._frage
        ? html`<ccp-dialog
            klein
            .titel=${this.t.bitte_bestaetigen}
            .sprache=${this.sprache}
            @ccp-schliessen=${(ev) => {
              ev.stopPropagation();
              zu();
            }}
          >
            <p>${t.einspielen_frage.replace("{n}", n)}</p>
            ${fahrzeuge.length ? html`<ul class="gruende">${fahrzeuge.map((z) => html`<li>${this._zielsatz(z)}</li>`)}</ul>` : nothing}
            <div slot="fuss" class="dialogfuss-inhalt">
              <button type="button" class="knopf" @click=${zu}>${this.t.abbrechen}</button>
              <button type="button" class="knopf haupt" ?disabled=${this._laedt} @click=${() => this._einspielen()}>${t.ja}</button>
            </div>
          </ccp-dialog>`
        : nothing}`;
  }
}

if (!customElements.get("ccp-verwaltung-daten")) customElements.define("ccp-verwaltung-daten", VerwaltungDaten);
