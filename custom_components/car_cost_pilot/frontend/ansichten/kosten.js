// Ansicht „Kosten“: Kostenposten je Fahrzeug mit Einzelansicht, Neu, Bearbeiten und Löschen in Dialogen.
import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import { betrag, datum, zahl, zustand } from "../format.js";
import { normal } from "../bausteine/auswahlfeld.js";
import { SEITE, Jahresstand, jahresbalken, jahresStile } from "../bausteine/jahresgruppen.js";
import { symbol } from "../symbole.js";
import { materialschilder, materialStile } from "../bausteine/material.js";
import { mitEinheit } from "../bausteine/wert.js";
import { DialogeBasis } from "./dialoge-basis.js";
import { fahrzeugwahl, inaktivSchalter, waehlbareFahrzeuge } from "../bausteine/wahl.js";
import "../bausteine/kosten-formular.js";
import { KATEGORIEN } from "../bausteine/regelfelder.js";

const OFFEN_ADRESSE = "/car_cost_pilot/offen";

export class Kosten extends DialogeBasis {
  static properties = {
    ...DialogeBasis.properties,
    inaktivAnzeigen: { type: Boolean },
    fahrzeugwahl: {},
    unterpfad: {},
    offen: { type: Number },
    fahrzeugFest: {},
    jahre: { type: Boolean },
    _wahl: { state: true },
    _liste: { state: true },
    _anzahl: { state: true },
    _filter: { state: true },
    _suche: { state: true },
  };

  static styles = [
    DialogeBasis.styles,
    jahresStile,
    materialStile,
    css`
      .werkzeuge {
        align-items: flex-end;
        margin-bottom: 24px;
      }
      .werkzeuge ccp-auswahlfeld {
        min-width: 220px;
      }
      /* Bis Tablet-Breite enger, damit Wahl, Filter und beide Schaltflächen in eine Zeile passen */
      @media (max-width: 1100px) {
        :host(:not([schmal])) .werkzeuge {
          gap: 8px;
        }
        :host(:not([schmal])) .werkzeuge .luft {
          display: none;
        }
        :host(:not([schmal])) .werkzeuge ccp-auswahlfeld {
          flex: 1;
          min-width: 150px;
        }
        :host(:not([schmal])) .werkzeuge .gruppe button {
          padding: 0 7px;
        }
        :host(:not([schmal])) .werkzeuge .knopf {
          padding-inline: 8px;
        }
      }
      :host([schmal]) .werkzeuge ccp-auswahlfeld {
        width: 100%;
      }
      .suche {
        display: flex;
        align-items: center;
        flex: 0 1 220px;
        min-width: 150px;
        height: var(--ccp-hoehe);
        border: 1px solid var(--ccp-rand);
        border-radius: 8px;
        background: var(--ccp-flaeche);
      }
      .suche:focus-within {
        outline: 2px solid var(--ccp-akzent);
      }
      .suche input {
        flex: 1;
        min-width: 0;
        height: 100%;
        padding: 0 12px;
        border: 0;
        outline: 0;
        background: transparent;
        color: inherit;
        font: inherit;
      }
      :host([schmal]) .suche {
        flex-basis: 100%;
      }
      .tabelle {
        container-type: inline-size;
      }
      @container (max-width: 1000px) {
        .breit {
          display: none;
        }
      }
      tbody tr {
        cursor: pointer;
      }
      .steckbrief dd,
      .text {
        white-space: pre-line;
      }
      .zwischensumme {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 12px;
        margin: 0 0 12px;
      }
      .zwischensumme span {
        flex-basis: 100%;
      }
      .zwischensumme b + span {
        flex-basis: auto;
      }
      .abschnitt h3 {
        margin: 16px 0 8px;
        font-size: 1em;
      }
      .positionsliste {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .positionsliste small {
        display: block;
        color: var(--ccp-leise);
        font-size: 12px;
      }
      .positionsliste li {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 4px 0;
      }
    `,
  ];

  constructor() {
    super();
    this._wahl = null;
    this._liste = null;
    this._anzahl = SEITE;
    this._filter = "";
    this._suche = "";
    this.jahre = false;
    this._jahresstand = new Jahresstand(this);
    this._lnr = 0;
  }

  async laden() {
    const mitAuswahl = !!(this.rechte?.erfassen || this.rechte?.verwalten);
    const [fahrzeuge, auswahl] = await Promise.all([
      this.api.fahrzeuge(true),
      mitAuswahl ? this.api.auswahllisten() : Promise.resolve(null),
    ]);
    const eintraege = fahrzeuge.eintraege;
    if (this.fahrzeugFest) {
      if (this._wahl !== this.fahrzeugFest) this._waehle(this.fahrzeugFest);
      return { fahrzeuge: eintraege, auswahl };
    }
    if (this._wahl !== null && !eintraege.some((f) => f.id === this._wahl)) this._wahl = null;
    if (this._wahl === null) {
      const gemerkt = eintraege.find((f) => f.id === this.unterpfad) ?? eintraege.find((f) => f.id === this.fahrzeugwahl);
      const erstes = gemerkt ?? eintraege.find((f) => f.besitz && zustand(f.besitz, this.heute) === "zustand_aktiv");
      if (erstes) this._waehle(erstes.id);
    }
    return { fahrzeuge: eintraege, auswahl };
  }

  _waehleNutzer(id) {
    this.dispatchEvent(new CustomEvent("ccp-fahrzeug-gewaehlt", { detail: { id }, bubbles: true, composed: true }));
    return this._waehle(id);
  }

  _waehle(id) {
    this._wahl = id;
    this._liste = null;
    this._anzahl = SEITE;
    this._jahresstand.neu();
    this.schliesse();
    this._meldung = null;
    return this._ladeListe(id);
  }

  /** Lädt die Posten; Antworten für ein früher gewähltes Fahrzeug werden verworfen. */
  async _ladeListe(id) {
    this._lnr += 1;
    const nr = this._lnr;
    const antwort = await this.api.kostenposten(id).catch((err) => err);
    if (nr !== this._lnr) return;
    if (antwort instanceof Error || !antwort || !Array.isArray(antwort.eintraege)) {
      this._liste = [];
      this._meldung = { text: antwort?.text ?? this.t.keine_verbindung, fehler: true };
      return;
    }
    this._liste = antwort.eintraege;
  }

  neuLaden() {
    return this._wahl === null ? Promise.resolve() : this._ladeListe(this._wahl);
  }

  loescheBefehl(e) {
    return this.api.kostenpostenLoeschen(e.id);
  }

  darfAendern(e) {
    return e.status !== "offen" && super.darfAendern(e);
  }

  dialogTitel(art, e) {
    const t = this.t;
    return { neu: t.neuer_kostenposten, details: e?.bezeichnung ?? t.dialog_kostenposten, aendern: t.bearbeiten }[art];
  }

  kopf() {
    return nothing;
  }

  _zuOffen(ev) {
    ev.preventDefault();
    this.dispatchEvent(
      new CustomEvent("ccp-navigieren", { detail: { adresse: OFFEN_ADRESSE }, bubbles: true, composed: true }),
    );
  }

  /** Kategoriename aus den Auswahllisten, sonst der Standardtext; Unbekanntes bleibt leer. */
  _katName(schluessel) {
    const eintrag = this._daten.auswahl?.kategorien?.find((k) => k.schluessel === schluessel);
    return eintrag?.name ?? this.t.kat?.[schluessel] ?? schluessel ?? "";
  }

  /** Angezeigte Werte; Leeres bleibt leer. */
  _werte(e, fahrzeug) {
    const s = this.sprache;
    const t = this.t;
    const hat = (x) => x !== null && x !== undefined && x !== "";
    return {
      datum: datum(e.datum, s),
      kategorie: this._katName(e.kategorie),
      unterart: e.unterart ?? "",
      km: hat(e.km) ? `${zahl(e.km, s)} km` : "",
      betrag: hat(e.betrag_cent) ? betrag(e.betrag_cent, s) : "",
      von: e.durchgefuehrt_von ?? "",
      zeitraum: e.leistung_von && e.leistung_bis ? `${datum(e.leistung_von, s)} – ${datum(e.leistung_bis, s)}` : "",
      anzahl: (e.positionen ?? []).length ? t.anzahl_positionen[e.positionen.length === 1 ? 0 : 1].replace("{n}", e.positionen.length) : "",
      vorher: !!(fahrzeug?.besitz?.beginn && e.datum < fahrzeug.besitz.beginn),
    };
  }

  /** Dritte Zeile unter der Bezeichnung: Positionen oder Leistungszeitraum. */
  _zusatz(w) {
    return w.anzahl || w.zeitraum;
  }

  _bezeichnung(e, w) {
    return html`<b>${e.bezeichnung}</b>${w.vorher ? html`<span class="marke">${this.t.vor_uebernahme}</span>` : nothing}${this._zusatz(w)
      ? html` <small>${this._zusatz(w)}</small>`
      : nothing}`;
  }

  detailKoerper(e) {
    const t = this.t;
    const w = this._werte(e);
    const zeilen = [
      [t.datum, w.datum],
      [t.kategorie, w.kategorie],
      [t.unterart, w.unterart],
      [t.kilometerstand, w.km],
      [t.leistung_von, w.zeitraum],
      [t.durchgefuehrt_von, w.von],
      [t.material, e.material ? materialschilder(e.material) : ""],
      [t.tags, (e.tags ?? []).join(", ")],
      [t.spalte_betrag, w.betrag],
    ].filter(([, wert]) => wert !== "");
    const positionen = e.positionen ?? [];
    return html`<dl class="steckbrief">
        ${zeilen.map(([k, v]) => html`<div><dt>${k}</dt><dd>${mitEinheit(v)}</dd></div>`)}
      </dl>
      ${positionen.length
        ? html`<section class="abschnitt">
            <h3>${t.positionen}</h3>
            <ul class="positionsliste">
              ${positionen.map(
                (p) => html`<li><span>${p.bezeichnung}${p.material ? materialschilder(p.material) : nothing}</span><span class="zahl">${betrag(p.betrag_cent, this.sprache)}</span></li>`,
              )}
              <li><b>${t.gesamtbetrag}</b><b class="zahl">${w.betrag}</b></li>
            </ul>
          </section>`
        : nothing}
      ${e.bemerkung
        ? html`<section class="abschnitt">
            <h3>${t.bemerkung}</h3>
            <p class="text">${e.bemerkung}</p>
          </section>`
        : nothing}`;
  }

  formular(art, e) {
    return html`<ccp-kosten-formular
      data-formular
      .api=${this.api}
      .sprache=${this.sprache}
      .fahrzeuge=${this._daten.fahrzeuge}
      .fahrzeugId=${this._wahl}
      .auswahl=${this._daten.auswahl}
      .eintrag=${art === "aendern" ? e : null}
      .zeitzone=${this.zeitzone}
      .rechte=${this.rechte}
      .benutzer=${this.benutzer}
      ?schmal=${this.schmal}
      @ccp-gespeichert=${(ev) => this._formularGespeichert(ev)}
      @ccp-neuladen=${(ev) => this._formularNeuLaden(ev)}
      @ccp-geschlossen=${(ev) => this._formularZu(ev)}
    ></ccp-kosten-formular>`;
  }

  _symbolknopf(name, text, aktion) {
    return html`<button
      type="button"
      class="symbolknopf"
      aria-label=${text}
      title=${text}
      @click=${(ev) => {
        ev.stopPropagation();
        aktion();
      }}
    >
      ${symbol(name)}
    </button>`;
  }

  /** Alles, worin gesucht wird, so wie angezeigt; Zahlen auch ohne Tausenderzeichen. */
  _suchtext(e) {
    const w = this._werte(e);
    const ohneTausender = (text) => text.replace(/[.,’\u202f\u00a0](?=\d{3})/g, "");
    return normal(
      [
        e.bezeichnung, w.kategorie, w.unterart, w.von, e.material, e.bemerkung, ...(e.tags ?? []),
        ...(e.positionen ?? []).flatMap((p) => [p.bezeichnung, p.material]),
        w.datum, w.betrag, ohneTausender(w.betrag), w.km, ohneTausender(w.km),
      ].join("\n"),
    );
  }

  /** Kategorie und Suche gelten zusammen; jedes Wort muss vorkommen. */
  _gefiltert() {
    const worte = normal(this._suche).split(/\s+/).filter(Boolean);
    return this._liste.filter((e) => {
      if (this._filter && e.kategorie !== this._filter) return false;
      if (!worte.length) return true;
      const text = this._suchtext(e);
      return worte.every((wort) => text.includes(wort));
    });
  }

  _sucheSetzen(text) {
    this._suche = text;
    this._anzahl = SEITE;
    this._jahresstand.sucheGeaendert();
  }

  _suchfeld() {
    const t = this.t;
    return html`<span class="suche">
      <input
        type="text"
        aria-label=${t.suche}
        placeholder=${t.suche}
        .value=${this._suche}
        @input=${(ev) => this._sucheSetzen(ev.target.value)}
      />
      ${this._suche
        ? html`<button
            type="button"
            class="symbolknopf"
            aria-label=${t.suche_leeren}
            @click=${() => {
              this._sucheSetzen("");
              this.renderRoot.querySelector(".suche input").focus();
            }}
          >
            ${symbol("zu")}
          </button>`
        : nothing}
    </span>`;
  }

  /** Summe aller Treffer, auch der noch nicht angezeigten; offene Posten zählen nicht. */
  _zwischensumme(treffer, fahrzeug) {
    const t = this.t;
    const s = this.sprache;
    const gebucht = treffer.filter((e) => e.status !== "offen");
    const summe = (posten) => betrag(posten.reduce((cent, e) => cent + e.betrag_cent, 0), s);
    const text = (schluessel, n) => t[`${schluessel}_${n === 1 ? "eins" : "viele"}`].replace("{n}", zahl(n, s));
    // Ohne Besitz ist der Vergleich immer falsch.
    const vorher = gebucht.filter((e) => e.datum < fahrzeug.besitz?.beginn);
    const offen = treffer.length - gebucht.length;
    return html`<p class="zwischensumme">
      <b class="zahl">${t.zwischensumme.replace("{betrag}", summe(gebucht))}</b>
      <span class="leise">${text("summe_eintraege", gebucht.length)}</span>
      ${vorher.length ? html`<span class="leise">${t.davon_vor_uebernahme.replace("{betrag}", summe(vorher))}</span>` : nothing}
      ${offen ? html`<span class="leise">${text("ohne_offene", offen)}</span>` : nothing}
    </p>`;
  }

  _tabelle(sichtbar, fahrzeug, gruppen) {
    const t = this.t;
    return html`<div class="tabelle">
      <table>
        <thead>
          <tr>
            <th>${t.datum}</th>
            <th>${t.bezeichnung}</th>
            <th>${t.kategorie}</th>
            <th class="r">${t.kilometerstand}</th>
            <th class="breit">${t.durchgefuehrt_von}</th>
            <th class="r">${t.spalte_betrag}</th>
            <th>${t.spalte_aktionen}</th>
          </tr>
        </thead>
        ${gruppen
          ? gruppen.map(
              (g) => html`<tbody>
                <tr class="jahrzeile"><td colspan="7">${jahresbalken(g, t)}</td></tr>
                ${g.sichtbar.map((e) => this._zeile(e, fahrzeug))}
                ${g.weitere ? html`<tr class="mehrzeile"><td colspan="7">${this._mehrKnopf(g.mehr)}</td></tr>` : nothing}
              </tbody>`,
            )
          : html`<tbody>
              ${sichtbar.map((e) => this._zeile(e, fahrzeug))}
            </tbody>`}
      </table>
    </div>`;
  }

  _zeile(e, fahrzeug) {
    const t = this.t;
    const w = this._werte(e, fahrzeug);
    return html`<tr
      tabindex="0"
      @click=${() => this.oeffne("details", e)}
      @keydown=${(ev) => this._eintragTaste(ev, e)}
    >
      <td>${w.datum}</td>
      <td>${this._bezeichnung(e, w)}</td>
      <td>${w.kategorie}${w.unterart ? html`<small>${w.unterart}</small>` : nothing}</td>
      <td class="r">${mitEinheit(w.km)}</td>
      <td class="breit">${w.von}</td>
      <td class="r"><b>${mitEinheit(w.betrag)}</b></td>
      <td class="aktionen">
        ${this.darfAendern(e)
          ? html`${this._symbolknopf("stift", t.bearbeiten, () => this.oeffne("aendern", e))}${this._symbolknopf(
              "korb",
              t.loeschen,
              () => this.oeffne("details", e, true),
            )}`
          : nothing}
      </td>
    </tr>`;
  }

  _mehrKnopf(mehr) {
    return html`<button type="button" class="knopf" @click=${mehr}>${this.t.weitere_anzeigen}</button>`;
  }

  _eintraege(sichtbar, fahrzeug, gruppen) {
    return html`<div class="eintraege">
      ${gruppen
        ? gruppen.map(
            (g) => html`${jahresbalken(g, this.t)}${g.sichtbar.map((e) => this._karte(e, fahrzeug))}${g.weitere
              ? this._mehrKnopf(g.mehr)
              : nothing}`,
          )
        : sichtbar.map((e) => this._karte(e, fahrzeug))}
    </div>`;
  }

  _karte(e, fahrzeug) {
    const w = this._werte(e, fahrzeug);
    return html`<div
      class="eintrag"
      role="button"
      tabindex="0"
      @click=${() => this.oeffne("details", e)}
      @keydown=${(ev) => this._eintragTaste(ev, e)}
    >
      <span class="leise zahl">${w.datum}</span>
      <b class="r zahl">${mitEinheit(w.betrag)}</b>
      <span class="ganz">${this._bezeichnung(e, w)}</span>
      <span class="leise ganz">${w.kategorie}${w.unterart ? ` / ${w.unterart}` : ""}</span>
    </div>`;
  }

  inhalt() {
    const t = this.t;
    const r = this.rechte;
    const { fahrzeuge } = this._daten;
    if (fahrzeuge.length === 0) return html`<p>${t.keine_fahrzeuge}</p>`;
    const waehlbar = waehlbareFahrzeuge(fahrzeuge, { inaktivAnzeigen: this.inaktivAnzeigen, gewaehlt: this._wahl, heute: this.heute });
    const fahrzeug = fahrzeuge.find((f) => f.id === this._wahl);
    let liste = nothing;
    let treffer = "";
    let summe = nothing;
    if (fahrzeug) {
      if (this._liste === null) liste = html`<p class="leise">${t.laedt}</p>`;
      else {
        const gefiltert = this._gefiltert();
        const suche = this._suche.trim() !== "";
        if (suche) treffer = (gefiltert.length === 1 ? t.treffer_eins : t.treffer_viele).replace("{n}", gefiltert.length);
        if (r.finanzdetails && this._liste.length && (this._filter || suche)) summe = this._zwischensumme(gefiltert, fahrzeug);
        if (gefiltert.length === 0) liste = html`<p>${this._liste.length ? t.keine_treffer : t.keine_kosten}</p>`;
        else {
          const sortiert = [...gefiltert].sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : 0));
          const gruppen = this.jahre
            ? this._jahresstand.gruppen(sortiert, (e) => e.datum.slice(0, 4), this.heute.slice(0, 4), suche)
            : null;
          const sichtbar = sortiert.slice(0, this._anzahl);
          liste = html`${this.schmal ? this._eintraege(sichtbar, fahrzeug, gruppen) : this._tabelle(sichtbar, fahrzeug, gruppen)}
          ${!gruppen && sortiert.length > this._anzahl ? this._mehrKnopf(() => (this._anzahl += SEITE)) : nothing}`;
        }
      }
    }
    return html`<div class="werkzeuge">
        ${this.fahrzeugFest
          ? nothing
          : fahrzeugwahl({ fahrzeuge: waehlbar, gewaehlt: this._wahl, bei: (id) => this._waehleNutzer(id), t, heute: this.heute, sprache: this.sprache, kompakt: true })}
        <ccp-auswahlfeld
          art="auswahl"
          kompakt
          .sprache=${this.sprache}
          .beschriftung=${t.kategorie}
          .wert=${this._filter}
          .eintraege=${[{ schluessel: "", text: t.alle_kategorien }, ...KATEGORIEN.map((k) => ({ schluessel: k, text: this._katName(k) }))]}
          @ccp-geaendert=${(ev) => {
            this._filter = ev.detail.wert;
            this._anzahl = SEITE;
            this._jahresstand.filterGeaendert();
          }}
        ></ccp-auswahlfeld>
        ${this._suchfeld()}
        ${this.fahrzeugFest ? nothing : inaktivSchalter(this, this._daten.fahrzeuge)}
        <span class="luft"></span>
        ${r.erfassen && r.finanzdetails
          ? html`<a class="knopf" href=${OFFEN_ADRESSE} @click=${(ev) => this._zuOffen(ev)}
              >${this.offen > 0 ? `${t.ansicht_offen} (${this.offen})` : t.ansicht_offen}${this.offen > 0
                ? html`<i class="warnpunkt" aria-hidden="true"></i><span class="nur-leser">${t.offene_posten_vorhanden}</span>`
                : nothing}</a>`
          : nothing}
        ${r.erfassen || r.verwalten
          ? html`<button type="button" class="knopf haupt" @click=${() => this.oeffne("neu")}>
              ${symbol("plus")}${t.neuer_kostenposten}
            </button>`
          : nothing}
      </div>
      ${!r.finanzdetails ? html`<p class="hinweis">${t.nur_eigene}</p>` : nothing}
      <span class="nur-leser" aria-live="polite">${treffer}</span>
      ${this.meldungHtml()} ${summe} ${liste} ${this.dialogHtml()}`;
  }
}

if (!customElements.get("ccp-kosten")) customElements.define("ccp-kosten", Kosten);
