import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import "../bausteine/auswahlfeld.js";
import { haushaltskarte, haushaltStile } from "../bausteine/haushalt.js";
import { kostenzeilen } from "../bausteine/kostenband.js";
import { verbrauchstext } from "../bausteine/verbrauch.js";
import { istInaktiv, umschaltgruppe } from "../bausteine/wahl.js";
import { betrag, besitzdauer, dezimal } from "../format.js";
import { schalterfeld } from "../formular.js";
import { auswahl, formular, karten, knoepfe, tabellen } from "../stile.js";
import { symbol } from "../symbole.js";
import { AnsichtBasis } from "./basis.js";

const LISTE = "/car_cost_pilot/fahrzeuge";
const VERGLEICH = "/car_cost_pilot/vergleich";
const HOECHSTENS = 3;

const zahlOderNull = (x) => (x === null || x === undefined ? null : Number(x));

/** Fahrzeuge vergleichen: Haushalt und Übersicht, oder zwei bis drei Fahrzeuge nebeneinander. */
export class Vergleich extends AnsichtBasis {
  static properties = {
    ...AnsichtBasis.properties,
    rechte: { attribute: false },
    unterpfad: { type: String },
    inaktivAnzeigen: { type: Boolean },
    _mit: { state: true },
    _sortierung: { state: true },
    _wahl: { state: true },
    _von: { state: true },
    _bis: { state: true },
    _zr: { state: true },
    _zrFehler: { state: true },
  };

  static styles = [
    AnsichtBasis.styles,
    knoepfe,
    auswahl,
    karten,
    tabellen,
    formular,
    haushaltStile,
    css`
      .kopfzeile { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
      .titel { display: flex; align-items: center; gap: 8px; }
      h1 { margin: 0; font-size: 20px; }
      .karte { margin-bottom: 12px; }
      .werkzeuge { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 12px; margin-left: auto; }
      .zeitraum { display: flex; align-items: center; gap: 8px; }
      .zeitraum label { display: flex; align-items: center; gap: 4px; min-width: 0; font-size: 12px; color: var(--ccp-leise); }
      .zeitraum .eingabe { min-width: 0; }
      .zeitraum input { min-width: 0; width: 100%; }
      .zeitraum .platzhalter { width: 44px; flex: none; }
      :host([schmal]) .zeitraum { gap: 4px; }
      :host([schmal]) .zeitraum label { flex: 1; }
      :host([schmal]) .zeitraum .eingabe { flex: 1; }
      :host([schmal]) .zeitraum input { padding: 0 4px; font-size: 14px; }
      :host([schmal]) .zeitraum .symbolknopf { width: 32px; flex: none; }
      :host([schmal]) .haushaltkopf .zeitraum, :host([schmal]) .haushaltkopf .meldung { align-self: stretch; }
      .art { font-size: 12px; font-weight: 400; color: var(--ccp-leise); }
      .art { display: block; }
      @media (max-width: 860px) { .rollt th, .rollt td { padding-left: 8px; padding-right: 8px; } }
      .fuss { margin: 8px 0 0; font-size: 12px; color: var(--ccp-leise); }
      .sortierknopf { border: 0; padding: 0; background: none; color: inherit; font: inherit; text-align: inherit; cursor: pointer; }
      .fahrzeug { display: flex; align-items: center; gap: 8px; }
      .fahrzeug a { color: inherit; font-weight: 600; text-decoration: none; }
      .karte input[type="checkbox"] { width: 18px; height: 18px; flex: none; }
      .fahrzeug .art { display: inline; margin-left: 8px; }
      .karte td .zahl, .karte .links .zahl { white-space: nowrap; }
      .karte td .zahl small, .karte .links .zahl small { display: inline; }
      .stark { font-weight: 600; }
      .sortierwahl { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .liste { list-style: none; margin: 0; padding: 0; }
      .liste li { display: flex; align-items: flex-start; gap: 8px; padding: 8px 0; border-top: 1px solid var(--ccp-rand); }
      .liste .links { flex: 1; min-width: 0; }
      .liste .rechts { text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; }
      .liste .rechts b { display: block; font-size: 14px; }
      .unten { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
      .nebeneinander { table-layout: fixed; width: 100%; }
      .nebeneinander th, .nebeneinander td { overflow-wrap: break-word; }
      .nebeneinander thead th { position: static; text-align: right; color: inherit; font-size: 14px; }
      .nebeneinander th.zeile { font-weight: 400; color: inherit; font-size: 14px; text-align: left; }
      .nebeneinander th.gruppenname { position: static; text-align: left; font-size: 12px; padding-top: 16px; }
      .nebeneinander td { text-align: right; font-variant-numeric: tabular-nums; }
      .nebeneinander th.zeile.oben { border-bottom: 0; padding-bottom: 0; font-size: 12px; color: var(--ccp-leise); }
      .nebeneinander tr > td { border-bottom: 1px solid var(--ccp-rand); }
      .nebeneinander tbody:last-child tr:last-child > * { border-bottom: 0; }
      .nebeneinander td .zahl b { font-weight: inherit; }
      /* Zahl und Einheit dürfen sich trennen, sonst ragt der Verbrauch in die Nachbarspalte. */
      .nebeneinander td .zahl { white-space: normal; }
      .nebeneinander td .zahl small { white-space: nowrap; }
      :host([schmal]) .nebeneinander thead td { width: 43%; }
      :host([schmal]) .nebeneinander th, :host([schmal]) .nebeneinander td { padding-left: 4px; padding-right: 4px; }
      :host([schmal]) .nebeneinander thead th { font-size: 12px; }
      .stern { color: var(--ccp-akzent); }
    `,
  ];

  constructor() {
    super();
    this._mit = true;
    this._sortierung = null;
    this._wahl = [];
    this._von = "";
    this._bis = "";
    // Werte des gewählten Zeitraums; null heißt gesamter Zeitraum.
    this._zr = null;
    this._zrFehler = false;
    this._zrNr = 0;
  }

  updated(geaendert) {
    if (geaendert.has("unterpfad") && geaendert.get("unterpfad") !== undefined) {
      this._daten = null;
      this.lade();
    }
  }

  async laden() {
    const [liste, vergleich, haushalt] = await Promise.all([
      this.api.fahrzeuge(true),
      this.api.vergleich(),
      this.rechte?.finanzdetails
        ? this.api.haushalt({}).catch(() => ({ fehler: true }))
        : null,
    ]);
    return { fahrzeuge: liste.eintraege, kennzahlen: new Map(vergleich.eintraege.map((k) => [k.fahrzeug_id, k])), haushalt };
  }

  // ---- Zeitraum ----
  /** „Von“ liegt nach „Bis“; unfertige Jahreszahlen zählen nicht. */
  _verdreht() {
    return this._von >= "1900" && this._bis >= "1900" && this._von > this._bis;
  }

  _setzeZeitraum(von, bis) {
    this._von = von;
    this._bis = bis;
    this._zrFehler = false;
    const nr = ++this._zrNr;
    if (!von && !bis) {
      this._zr = null;
      return;
    }
    if ([von, bis].some((tag) => tag && tag < "1900") || this._verdreht()) return;
    const zeitraum = { ...(von && { von }), ...(bis && { bis }) };
    Promise.all([
      this.api.zeitraum(zeitraum),
      this.rechte?.finanzdetails ? this.api.haushalt(zeitraum).catch(() => ({ fehler: true })) : null,
    ]).then(
      ([z, haushalt]) => {
        if (nr !== this._zrNr) return;
        const werte = new Map(z.eintraege.map((k) => [k.fahrzeug_id, k]));
        this._zr = { werte, haushalt };
        this._wahl = this._wahl.filter((id) => werte.has(id));
      },
      () => {
        if (nr === this._zrNr) this._zrFehler = true;
      },
    );
  }

  /** Werte eines Fahrzeugs im gewählten Zeitraum, ohne Daten undefined. */
  _werte(id) {
    return (this._zr?.werte ?? this._daten.kennzahlen).get(id);
  }

  _zeitraumfelder() {
    const t = this.t;
    const beginne = this._daten.fahrzeuge.filter((f) => this._daten.kennzahlen.has(f.id)).map((f) => f.besitz.beginn);
    const min = beginne.sort()[0];
    const feld = (name, wert, bei) => html`<label>${name}
      <span class="eingabe"><input type="date" min=${min ?? nothing} max=${this.heute} .value=${wert} @input=${(e) => bei(e.target.value)} /></span>
    </label>`;
    return html`<div class="zeitraum">
        ${feld(t.zeitraum_von, this._von, (v) => this._setzeZeitraum(v, this._bis))}
        ${feld(t.zeitraum_bis, this._bis, (v) => this._setzeZeitraum(this._von, v))}
        ${this._von || this._bis
          ? html`<button type="button" class="symbolknopf" aria-label=${t.zeitraum_gesamt} title=${t.zeitraum_gesamt}
              @click=${() => this._setzeZeitraum("", "")}>${symbol("zu")}</button>`
          : this.schmal ? nothing : html`<span class="platzhalter"></span>`}
      </div>`;
  }

  _zeitraumMeldung() {
    const text = this._verdreht() ? this.t.zeitraum_verdreht : this._zrFehler ? this.t.bereich_fehler : null;
    return text ? html`<p class="meldung fehler" role="alert">${text}</p>` : nothing;
  }

  /** Felder samt Meldung am Handy außerhalb der Karte „Haushalt“. */
  _zeitraumOben() {
    return this.schmal ? html`${this._zeitraumfelder()}${this._zeitraumMeldung()}` : nothing;
  }

  /** Fahrzeuge aus der Adresse, die bekannt und berechenbar sind; unter zwei gilt die Übersicht. */
  _gewaehlte() {
    if (!this._daten) return [];
    const { fahrzeuge, kennzahlen } = this._daten;
    const liste = [...new Set(this.unterpfad.split("/"))]
      .map((id) => fahrzeuge.find((f) => String(f.id) === id))
      .filter((f) => f && kennzahlen.has(f.id))
      .slice(0, HOECHSTENS);
    return liste.length < 2 ? [] : liste;
  }

  _antrieb(f) {
    const t = this.t;
    const sorte = t.kraftstoff[f.kraftstoffart];
    if (f.antrieb === "phev") return t.antrieb.phev;
    if (f.antrieb === "hev") return `${sorte} ${t.antrieb.hev}`;
    return f.antrieb === "elektro" ? t.antrieb.elektro : sorte;
  }

  kopf() {
    const t = this.t;
    const ziel = this._gewaehlte().length ? VERGLEICH : LISTE;
    return html`<div class="kopfzeile">
      <div class="titel">
        <a class="symbolknopf" href=${ziel} aria-label=${t.zurueck} title=${t.zurueck}>${symbol("zurueck")}</a>
        <h1>${t.vergleich_titel}</h1>
      </div>
      <div class="werkzeuge">
        ${this._daten && !this.schmal ? this._zeitraumfelder() : nothing}
        ${this.rechte?.finanzdetails
          ? umschaltgruppe({
              eintraege: [{ wert: "mit", text: t.mit_wertverlust }, { wert: "ohne", text: t.ohne_wertverlust }],
              gewaehlt: this._mit ? "mit" : "ohne",
              bei: (w) => (this._mit = w === "mit"),
              beschriftung: t.kat_wertverlust,
            })
          : nothing}
      </div>
    </div>
    ${this._daten && !this.schmal ? this._zeitraumMeldung() : nothing}`;
  }

  inhalt() {
    const gewaehlt = this._gewaehlte();
    return gewaehlt.length ? this._nebeneinander(gewaehlt) : this._uebersicht();
  }

  _leasingHinweis(fahrzeuge) {
    return this.rechte?.finanzdetails && !this._mit && fahrzeuge.some((f) => f.besitz?.art === "leasing_miete")
      ? html`<p class="hinweis">${this.t.leasing_hinweis}</p>`
      : nothing;
  }

  // ---- Übersicht ----
  _zeile(f) {
    const k = this._werte(f.id);
    const kosten = k?.kosten;
    const gesamt = this._mit ? "gesamt" : "gesamt_ohne_wertverlust";
    return {
      f,
      k,
      // 0 mit Werten, 1 ohne Daten im Zeitraum, 2 noch nicht berechenbar
      rang: k ? 0 : this._daten.kennzahlen.has(f.id) ? 1 : 2,
      werte: {
        name: f.name,
        je_km: zahlOderNull(kosten?.je_km[gesamt]),
        monat: zahlOderNull(kosten?.je_monat[gesamt]),
        jahr: zahlOderNull(kosten?.je_jahr[gesamt]),
        fahrleistung: zahlOderNull(k?.km.fahrleistung_jahr),
        energie: zahlOderNull(kosten?.je_km.energie),
      },
    };
  }

  _sortiert() {
    return this._sortierung ?? (this.rechte?.finanzdetails ? { spalte: "je_km", auf: true } : { spalte: "fahrleistung", auf: false });
  }

  /** Nach der gewählten Spalte; fehlende Werte stehen immer am Ende, Fahrzeuge ohne Werte zuletzt. */
  _zeilenSortiert() {
    const { spalte, auf } = this._sortiert();
    const vergleiche = (a, b) => {
      if (a.rang !== b.rang) return a.rang - b.rang;
      const x = a.werte[spalte];
      const y = b.werte[spalte];
      if (x === null || y === null) return (x === null) - (y === null);
      const d = spalte === "name" ? x.localeCompare(y, this.sprache) : x - y;
      return auf ? d : -d;
    };
    return this._daten.fahrzeuge
      .filter((f) => this.inaktivAnzeigen || !istInaktiv(f, this.heute))
      .map((f) => this._zeile(f))
      .sort(vergleiche);
  }

  _spalten() {
    const t = this.t;
    const s = this.sprache;
    const zahl = (x, stellen) => (x === null ? "–" : dezimal(x, stellen, stellen, s));
    const verbrauch = { titel: t.verbrauch, einheit: t.je_100km, wert: (z) => (z.k && verbrauchstext(z.k, z.f.kraftstoffart, s, true)) || "–" };
    const leistung = { schluessel: "fahrleistung", titel: t.fahrleistung, einheit: t.km_jahr, wahl: t.fahrleistung, wert: (z) => zahl(z.werte.fahrleistung, 0) };
    if (!this.rechte?.finanzdetails) return [leistung, verbrauch];
    return [
      { schluessel: "je_km", titel: t.spalte_kosten, einheit: t.cent_km_kurz, wahl: t.sort_je_km, stark: true, wert: (z) => zahl(z.werte.je_km, 1) },
      { schluessel: "monat", titel: t.spalte_kosten, einheit: t.euro_monat, wahl: t.kosten_im_monat, wert: (z) => zahl(z.werte.monat === null ? null : z.werte.monat / 100, 2) },
      { schluessel: "jahr", titel: t.spalte_kosten, einheit: t.euro_jahr, wahl: t.kosten_im_jahr, wert: (z) => zahl(z.werte.jahr === null ? null : z.werte.jahr / 100, 0) },
      leistung,
      verbrauch,
      { schluessel: "energie", titel: t.spalte_energie, einheit: t.euro_100km, wahl: t.sort_energie, wert: (z) => zahl(z.werte.energie, 2) },
    ];
  }

  _sortiere(spalte) {
    const jetzt = this._sortiert();
    this._sortierung = { spalte, auf: jetzt.spalte === spalte ? !jetzt.auf : true };
  }

  _th(spalte, titel, einheit, klasse) {
    const { spalte: gewaehlt, auf } = this._sortiert();
    const aktiv = spalte === gewaehlt;
    return html`<th class=${klasse} scope="col" aria-sort=${aktiv ? (auf ? "ascending" : "descending") : nothing}>
      <button type="button" class="sortierknopf" @click=${() => this._sortiere(spalte)}>
        ${titel}${aktiv ? html` <span aria-hidden="true">${auf ? "▲" : "▼"}</span>` : nothing}
        ${einheit ? html`<span class="einheit">${einheit}</span>` : nothing}
      </button>
    </th>`;
  }

  _kaestchen(f, wahl) {
    const t = this.t;
    const an = wahl.includes(f.id);
    const voll = !an && wahl.length >= HOECHSTENS;
    return html`<input type="checkbox" .checked=${an} ?disabled=${voll} title=${voll ? t.hoechstens_drei : nothing}
      aria-label=${t.vergleich_waehlen.replace("{name}", f.name)}
      @change=${(e) => (this._wahl = e.target.checked ? [...wahl, f.id] : wahl.filter((id) => id !== f.id))} />`;
  }

  _markeInaktiv(f) {
    return istInaktiv(f, this.heute) ? html` <span class="marke">${this.t.marke_inaktiv}</span>` : nothing;
  }

  _ohneWerte(z) {
    return z.rang === 1 ? this.t.keine_daten_zeitraum : this.t.noch_nicht_berechenbar;
  }

  _name({ f, k }, wahl) {
    return html`${k ? this._kaestchen(f, wahl) : nothing}
      <span><a href=${`${LISTE}/${f.id}`}>${f.name}</a><span class="art">${this._antrieb(f)}</span>${this._markeInaktiv(f)}</span>`;
  }

  _tabelle(zeilen, spalten, wahl) {
    const t = this.t;
    return html`<div class="rollt"><table>
      <thead><tr>
        ${this._th("name", t.fahrzeug, "", "")}
        ${spalten.map((s) => s.schluessel
          ? this._th(s.schluessel, s.titel, s.einheit, "r")
          : html`<th class="r" scope="col">${s.titel}<span class="einheit">${s.einheit}</span></th>`)}
      </tr></thead>
      <tbody>
        ${zeilen.map((z) => html`<tr>
          <td><div class="fahrzeug">${this._name(z, wahl)}</div></td>
          ${z.k
            ? spalten.map((s) => html`<td class=${s.stark ? "r stark" : "r"}>${s.wert(z)}</td>`)
            : html`<td class="r leise" colspan=${spalten.length}>${this._ohneWerte(z)}</td>`}
        </tr>`)}
      </tbody>
    </table></div>`;
  }

  _eintraege(zeilen, spalten, wahl) {
    const t = this.t;
    const fin = this.rechte?.finanzdetails;
    const wert = (schluessel, z) => spalten.find((s) => s.schluessel === schluessel).wert(z);
    return html`<div class="sortierwahl">
        <span aria-hidden="true">${t.sortieren_nach}</span>
        <ccp-auswahlfeld kompakt .sprache=${this.sprache} .beschriftung=${t.sortieren_nach} .wert=${this._sortiert().spalte}
          .eintraege=${[{ schluessel: "name", text: t.fahrzeug }, ...spalten.filter((s) => s.schluessel).map((s) => ({ schluessel: s.schluessel, text: s.wahl }))]}
          @ccp-geaendert=${(e) => {
            e.stopPropagation();
            this._sortierung = { spalte: e.detail.wert, auf: !(e.detail.wert === "fahrleistung" && !fin) };
          }}></ccp-auswahlfeld>
      </div>
      <ul class="liste">
        ${zeilen.map((z) => html`<li>
          ${z.k ? this._kaestchen(z.f, wahl) : nothing}
          <div class="links">
            <span class="fahrzeug"><a href=${`${LISTE}/${z.f.id}`}>${z.f.name}</a></span>
            <span class="art">${this._antrieb(z.f)}${this._markeInaktiv(z.f)}</span>
            ${z.k ? html`<span class="art">${verbrauchstext(z.k, z.f.kraftstoffart, this.sprache, true) ?? "–"}</span>` : nothing}
          </div>
          <div class="rechts">
            ${!z.k
              ? html`<span class="leise">${this._ohneWerte(z)}</span>`
              : fin
                ? html`<b>${wert("je_km", z)} ${t.cent_km_kurz}</b>
                    <div>${z.werte.monat === null ? "–" : betrag(z.werte.monat, this.sprache)} ${t.im_monat}</div>
                    <div>${wert("energie", z)} € ${t.energie_je_100}</div>`
                : html`<b>${wert("fahrleistung", z)}</b><div>${t.km_jahr}</div>`}
          </div>
        </li>`)}
      </ul>`;
  }

  _uebersicht() {
    const t = this.t;
    const zeilen = this._zeilenSortiert();
    const spalten = this._spalten();
    // Ausgeblendete Fahrzeuge zählen nicht zur Auswahl.
    const wahl = this._wahl.filter((id) => zeilen.some((z) => z.f.id === id && z.k));
    const haushalt = this._zr ? this._zr.haushalt : this._daten.haushalt;
    return html`${this._leasingHinweis(zeilen.map((z) => z.f))}
      ${haushalt
        ? haushaltskarte({
            h: haushalt,
            mit: this._mit,
            inaktivAnzeigen: this.inaktivAnzeigen,
            sprache: this.sprache,
            steuerung: this._zeitraumOben(),
          })
        : this._zeitraumOben()}
      <section class="karte">
        ${this.schmal ? this._eintraege(zeilen, spalten, wahl) : this._tabelle(zeilen, spalten, wahl)}
      </section>
      <div class="unten">
        ${schalterfeld({
          label: t.inaktive_anzeigen,
          an: this.inaktivAnzeigen,
          bei: (an) => this.dispatchEvent(new CustomEvent("ccp-inaktive-schalten", { detail: { an }, bubbles: true, composed: true })),
        })}
        <button type="button" class="knopf haupt" ?disabled=${wahl.length < 2}
          @click=${() => this.dispatchEvent(new CustomEvent("ccp-navigieren", { detail: { adresse: `${VERGLEICH}/${wahl.join("/")}`, gespeichert: false }, bubbles: true, composed: true }))}>
          ${t.nebeneinander.replace("{n}", wahl.length)}
        </button>
      </div>`;
  }

  // ---- Nebeneinander ----
  _gruppen(fahrzeuge) {
    const t = this.t;
    const s = this.sprache;
    // Ohne Daten im Zeitraum bleibt die Spalte stehen.
    const ks = fahrzeuge.map((f) => this._werte(f.id));
    const gesamt = this._mit ? "gesamt" : "gesamt_ohne_wertverlust";
    const dez = (x, stellen) => (x === null ? "–" : dezimal(x, stellen, stellen, s));
    const geld = (x) => (x === null ? "–" : betrag(x, s));

    // Der Stern steht nur, wenn jedes Fahrzeug einen Wert hat.
    const gewertet = (name, werte, text) => {
      const min = werte.includes(null) ? null : Math.min(...werte);
      return { name, zellen: werte.map((w) => ({ inhalt: text(w), bester: w === min && min !== null })) };
    };
    const schlicht = (name, inhalte) => ({ name, zellen: inhalte.map((inhalt) => ({ inhalt })) });
    const nutzung = {
      name: t.gruppe_nutzung,
      zeilen: [
        schlicht(this._zr ? t.im_zeitraum_besitz : t.in_besitz, ks.map((k) => (k ? besitzdauer(k.zeit.besitzmonate, s) : "–"))),
        schlicht(this._zr ? t.km_im_zeitraum : t.km_seit_uebernahme, ks.map((k) => dez(zahlOderNull(k?.km.gefahren), 0))),
        schlicht(t.zeile_fahrleistung, ks.map((k) => dez(zahlOderNull(k?.km.fahrleistung_jahr), 0))),
        schlicht(t.verbrauch, ks.map((k, i) => (k && verbrauchstext(k, fahrzeuge[i].kraftstoffart, s)) || "–")),
      ],
    };
    if (!this.rechte?.finanzdetails) return [nutzung];

    const kosten = (feld, art) => ks.map((k) => zahlOderNull(k?.kosten[feld][art]));
    const jeFahrzeug = fahrzeuge.map((f, i) => {
      if (!ks[i]) return new Map();
      const { ausgaben, einnahmen } = kostenzeilen(ks[i].kosten, f.besitz?.art, this._mit && f.besitz?.art === "kauf", t);
      return new Map([...ausgaben, ...einnahmen].map((z) => [z.schluessel, z]));
    });
    const kategorien = new Map(jeFahrzeug.flatMap((m) => [...m.values()].map((z) => [z.schluessel, z.name])));
    const kategoriezeilen = [...kategorien].map(([schluessel, name]) => {
      const werte = fahrzeuge.map((f, i) => {
        const k = ks[i];
        if (!k) return null;
        const fehlt = schluessel === "wertverlust" && this._mit && f.besitz?.art === "kauf" && k.kosten.wertverlust.wertverlust_cent === null;
        if (!(k.km.gefahren > 0) || fehlt) return null;
        return (jeFahrzeug[i].get(schluessel)?.cent ?? 0) / k.km.gefahren;
      });
      return {
        ...schlicht(name, werte.map((w) => dez(w, 2))),
        summe: werte.reduce((a, b) => a + (b ?? 0), 0),
        einnahme: schluessel.startsWith("einnahme"),
        leer: werte.every((w) => !w),
      };
    });

    return [
      {
        name: t.gruppe_kosten,
        zeilen: [
          gewertet(t.zeile_gesamt, kosten("je_km", gesamt), (w) => dez(w, 1)),
          gewertet(t.zeile_monat, kosten("je_monat", gesamt), geld),
          gewertet(t.zeile_jahr, kosten("je_jahr", gesamt), geld),
          gewertet(t.zeile_energie, kosten("je_km", "energie"), (w) => dez(w, 2)),
        ],
      },
      {
        name: t.gruppe_kategorien,
        zeilen: kategoriezeilen.filter((z) => !z.leer).sort((a, b) => a.einnahme - b.einnahme || b.summe - a.summe),
      },
      nutzung,
    ];
  }

  _nebeneinander(fahrzeuge) {
    const t = this.t;
    const spalten = fahrzeuge.length;
    const zellen = (z) => z.zellen.map((c) => html`<td class=${c.bester ? "stark" : ""}>${c.inhalt}${c.bester
      ? html` <span class="stern" aria-hidden="true">★</span><span class="nur-leser">${t.niedrigster_wert}</span>`
      : nothing}</td>`);
    // Drei Fahrzeuge passen am Handy nur, wenn der Zeilenname über den Werten steht.
    const oben = this.schmal && spalten === 3;
    const zeile = (z) => oben
      ? html`<tr><th class="zeile oben" scope="colgroup" colspan=${spalten}>${z.name}</th></tr><tr>${zellen(z)}</tr>`
      : html`<tr><th class="zeile" scope="row">${z.name}</th>${zellen(z)}</tr>`;
    return html`${this._leasingHinweis(fahrzeuge)}
      ${this._zeitraumOben()}
      <section class="karte">
        <table class="nebeneinander">
          <thead><tr>
            ${oben ? nothing : html`<td></td>`}
            ${fahrzeuge.map((f) => html`<th scope="col">${f.name}<span class="art">${this._antrieb(f)}</span>${this._werte(f.id)
              ? nothing
              : html`<span class="art">${t.keine_daten_zeitraum}</span>`}</th>`)}
          </tr></thead>
          ${this._gruppen(fahrzeuge).map((g) => html`<tbody>
            <tr><th class="gruppenname" scope="colgroup" colspan=${oben ? spalten : spalten + 1}>${g.name}</th></tr>
            ${g.zeilen.map(zeile)}
          </tbody>`)}
        </table>
        ${this.rechte?.finanzdetails ? html`<p class="fuss"><span aria-hidden="true">★</span> ${t.stern_fuss}</p>` : nothing}
      </section>`;
  }
}

if (!customElements.get("ccp-vergleich")) customElements.define("ccp-vergleich", Vergleich);
