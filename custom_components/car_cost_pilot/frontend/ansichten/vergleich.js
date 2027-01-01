import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import "../bausteine/auswahlfeld.js";
import { haushaltskarte, haushaltStile } from "../bausteine/haushalt.js";
import { kostenzeilen, nachBetrag, unterwerte } from "../bausteine/kostenband.js";
import { verbrauchstext, verbrauchswert } from "../bausteine/verbrauch.js";
import { istInaktiv, umschaltgruppe } from "../bausteine/wahl.js";
import { mitEinheit } from "../bausteine/wert.js";
import { betrag, besitzdauer, dezimal, jeStrecke } from "../format.js";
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
    _jeArt: { state: true },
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
    _je100: { state: true },
    _haushalt: { state: true },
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
      /* So hoch und in derselben Schrift wie die Umschalter, nur so breit wie das Datum. */
      .zeitraum .eingabe { box-sizing: border-box; height: var(--ccp-hoehe); }
      .zeitraum .eingabe input { flex: none; width: auto; padding: 0 8px; font-size: 14px; }
      .zeitraum .platzhalter { width: var(--ccp-hoehe); flex: none; }
      :host([schmal]) .zeitraum { gap: 4px; }
      :host([schmal]) .zeitraum .eingabe input { padding: 0 4px; }
      :host([schmal]) .zeitraum .symbolknopf { width: 32px; flex: none; }
      :host([schmal]) .haushaltkopf .zeitraum, :host([schmal]) .haushaltkopf .meldung { align-self: stretch; }
      .art { font-size: 12px; font-weight: 400; color: var(--ccp-leise); }
      .art { display: block; }
      /* Maß ist die Breite der Tabelle, nicht die des Fensters. */
      .rollt { container-type: inline-size; }
      @container (max-width: 1000px) { .rollt th, .rollt td { padding-left: 8px; padding-right: 8px; } }
      .fuss { margin: 8px 0 0; font-size: 12px; color: var(--ccp-leise); }
      .sortierknopf { border: 0; padding: 0; background: none; color: inherit; font: inherit; text-align: inherit; cursor: pointer; }
      .fahrzeug { display: flex; align-items: center; gap: 8px; }
      .fahrzeug a { color: inherit; font-weight: 600; text-decoration: none; }
      .karte input[type="checkbox"] { width: 18px; height: 18px; flex: none; }
      .fahrzeug .art { display: inline; margin-left: 8px; }
      .karte td .zahl, .karte .links .zahl { white-space: nowrap; }
      .karte td .zahl small, .karte .links .zahl small { display: inline; }
      @container (max-width: 930px) {
        .rollt th, .rollt td { padding-left: 4px; padding-right: 4px; }
        .rollt .je { display: none; }
        .rollt td.r { white-space: normal; }
        .rollt .fahrzeug .art { display: block; margin-left: 0; }
      }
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
      .nebeneinander th.gruppenname { position: static; text-align: left; padding: 24px 12px 8px; font-size: 16px; font-weight: 600; color: var(--ccp-text); border-bottom: 2px solid var(--ccp-rand); }
      .nebeneinander tr.fazit > * { font-weight: 600; }
      .nebeneinander td { text-align: right; font-variant-numeric: tabular-nums; }
      .nebeneinander th.zeile.oben { border-bottom: 0; padding-bottom: 0; font-size: 13px; }
      .nebeneinander tr > td { border-bottom: 1px solid var(--ccp-rand); }
      .nebeneinander tbody:last-child tr:last-child > * { border-bottom: 0; }
      .nebeneinander td .zahl b { font-weight: inherit; }
      :host([schmal]) .nebeneinander th, :host([schmal]) .nebeneinander td { padding-left: 4px; padding-right: 4px; }
      :host([schmal]) .nebeneinander thead th { font-size: 12px; }
      /* Sehr schmale Geräte: mehr Platz je Spalte, damit Fahrzeugnamen nicht mitten im Wort brechen. */
      @media (max-width: 374px) {
        .karte.nebeneinanderkarte { padding-left: 8px; padding-right: 8px; }
        :host([schmal]) .nebeneinander thead th { padding-left: 2px; padding-right: 2px; font-size: 11px; hyphens: auto; }
      }
      .stern { color: var(--ccp-akzent); }
      /* Am Handy ist der niedrigste Wert farbig hinterlegt; für einen Stern fehlt neben der Einheit der Platz. */
      :host([schmal]) .stern { display: none; }
      :host([schmal]) .bester .wert, :host([schmal]) .bester .zahl, .fuss .probe { background: var(--ccp-akzent-ton); border-radius: 6px; box-shadow: 0 0 0 3px var(--ccp-akzent-ton); }
      .fuss .probe { display: inline-block; width: 12px; height: 8px; margin: 0 6px 0 4px; }
      :host([schmal]) .zeitraum { margin-bottom: 12px; }
      :host([schmal]) .haushaltkopf .zeitraum { margin-bottom: 0; }
      :host([schmal]) .nebeneinanderkarte { padding: 12px; }
      .nebeneinander tr > td.wahlzelle { padding-top: 24px; padding-bottom: 8px; vertical-align: bottom; border-bottom: 2px solid var(--ccp-rand); }
      :host([schmal]) .nebeneinander tr > td.wahlzelle { padding-top: 8px; text-align: left; border-bottom: 1px solid var(--ccp-rand); }
      .nebeneinander tr.klappbar { cursor: pointer; }
      .nebeneinander th button { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
      .dreieck { display: inline-block; width: 1.2em; font-style: normal; }
      [aria-expanded="true"] .dreieck::before { content: "▾"; }
      [aria-expanded="false"] .dreieck::before { content: "▸"; }
      .nebeneinander tr.unterzeile > * { font-size: 13px; color: var(--ccp-leise); }
      .nebeneinander tr.unterzeile th, :host([schmal]) .nebeneinander tr.unterzeile th { padding-left: 1.6em; }
    `,
  ];

  constructor() {
    super();
    this._mit = true;
    this._jeArt = "strecke";
    this._klappen = new Set();
    this._sortierung = null;
    this._wahl = [];
    this._von = "";
    this._bis = "";
    // Werte des gewählten Zeitraums; null heißt gesamter Zeitraum.
    this._zr = null;
    this._zrFehler = false;
    this._zrNr = 0;
    this._je100 = true;
    // Zuletzt nachgeladener Haushalt { h, auswahl }; null heißt der Stand aus laden().
    this._haushalt = null;
    this._hhSchluessel = "{}";
    this._hhNr = 0;
  }

  updated(geaendert) {
    if (geaendert.has("unterpfad") && geaendert.get("unterpfad") !== undefined) {
      this._daten = null;
      this.lade();
    }
    this._haushaltNachfuehren();
  }

  async laden() {
    this._haushaltZuruecksetzen();
    const [liste, vergleich, haushalt] = await Promise.all([
      this.api.fahrzeuge(true),
      this.api.vergleich(),
      this.rechte?.finanzdetails
        ? this.api.haushalt({}).catch(() => ({ fehler: true }))
        : null,
    ]);
    return { fahrzeuge: liste.eintraege, kennzahlen: new Map(vergleich.eintraege.map((k) => [k.fahrzeug_id, k])), haushalt };
  }

  // ---- Haushalt ----
  /** Angekreuzte Fahrzeuge mit Werten; ausgeblendete zählen nicht. */
  _auswahl() {
    const da = new Set(
      this._daten.fahrzeuge
        .filter((f) => (this.inaktivAnzeigen || !istInaktiv(f, this.heute)) && this._werte(f.id))
        .map((f) => f.id),
    );
    return this._wahl.filter((id) => da.has(id));
  }

  _haushaltParameter(zeitraum) {
    const fahrzeuge = this._auswahl();
    return { ...zeitraum, ...(fahrzeuge.length && { fahrzeuge }) };
  }

  /** Merkt die angeforderten Parameter; ältere Antworten gelten damit als überholt. */
  _haushaltMerken(parameter) {
    this._hhSchluessel = JSON.stringify(parameter);
    return ++this._hhNr;
  }

  _haushaltZuruecksetzen() {
    this._haushalt = null;
    this._haushaltMerken({});
  }

  /** Lädt nur „haushalt“ neu, sobald sich die wirksame Auswahl ändert. */
  _haushaltNachfuehren() {
    if (!this.rechte?.finanzdetails || !this._daten || this._gewaehlte().length) return;
    const parameter = this._haushaltParameter(this._zr?.zeitraum);
    if (JSON.stringify(parameter) === this._hhSchluessel) return;
    const nr = this._haushaltMerken(parameter);
    this.api.haushalt(parameter).catch(() => ({ fehler: true })).then((h) => {
      if (nr === this._hhNr) this._haushalt = { h, auswahl: !!parameter.fahrzeuge };
    });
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
      this._haushaltZuruecksetzen();
      return;
    }
    if ([von, bis].some((tag) => tag && tag < "1900") || this._verdreht()) return;
    const zeitraum = { ...(von && { von }), ...(bis && { bis }) };
    const parameter = this._haushaltParameter(zeitraum);
    Promise.all([
      this.api.zeitraum(zeitraum),
      this.rechte?.finanzdetails ? this.api.haushalt(parameter).catch(() => ({ fehler: true })) : null,
    ]).then(
      ([z, haushalt]) => {
        if (nr !== this._zrNr) return;
        const werte = new Map(z.eintraege.map((k) => [k.fahrzeug_id, k]));
        this._zr = { werte, zeitraum };
        this._haushaltMerken(parameter);
        this._haushalt = { h: haushalt, auswahl: !!parameter.fahrzeuge };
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
        ${this.rechte?.finanzdetails
          ? umschaltgruppe({
              eintraege: [{ wert: "km", text: t.euro_km }, { wert: "100", text: t.euro_100km }],
              gewaehlt: this._je100 ? "100" : "km",
              bei: (w) => (this._je100 = w === "100"),
              beschriftung: this._nameJeStrecke(),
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

  /** „12,5 Einheit“; fehlende Werte ohne Einheit. */
  _mitEinheit(x, stellen, einheit) {
    return x === null ? "–" : mitEinheit(`${dezimal(x, stellen, stellen, this.sprache)} ${einheit}`);
  }

  /** „336,63 €/Monat“; in schmaler Tabelle entfällt „/Monat“, das steht schon in der Überschrift. */
  _jeZeit(x, stellen, einheit) {
    if (x === null) return "–";
    const [euro, zeit] = einheit.split("/");
    return html`<span class="wert">${dezimal(x, stellen, stellen, this.sprache)}\u00a0<small>${euro}<span class="je">/${zeit}</span></small></span>`;
  }

  _jeStrecke(ctJeKm) {
    const einheit = this._je100 ? this.t.euro_100km : this.t.euro_km;
    // Umbruch nur zwischen Zahl und Einheit, nicht innerhalb von „€/100 km“.
    return mitEinheit(jeStrecke(ctJeKm, this._je100, einheit.replace(" ", "\u00a0"), this.sprache));
  }

  /** Name der Kosten je Strecke, passend zum Schalter; gilt für jede Darstellung. */
  _nameJeStrecke() {
    return this._je100 ? this.t.spalte_kosten_100km : this.t.spalte_kosten_km;
  }

  _spalten() {
    const t = this.t;
    const euro = (cent) => (cent === null ? null : cent / 100);
    const verbrauch = { titel: t.verbrauch, wert: (z) => (z.k && verbrauchstext(z.k, z.f.kraftstoffart, this.sprache)) || "–" };
    const leistung = { schluessel: "fahrleistung", titel: t.fahrleistung, wahl: t.fahrleistung, wert: (z) => this._mitEinheit(z.werte.fahrleistung, 0, t.km_jahr) };
    if (!this.rechte?.finanzdetails) return [leistung, verbrauch];
    return [
      { schluessel: "je_km", titel: this._nameJeStrecke(), wahl: this._nameJeStrecke(), stark: true, wert: (z) => this._jeStrecke(z.werte.je_km) },
      { schluessel: "monat", titel: t.spalte_kosten_monat, wahl: t.spalte_kosten_monat, wert: (z) => this._jeZeit(euro(z.werte.monat), 2, t.euro_monat) },
      { schluessel: "jahr", titel: t.spalte_kosten_jahr, wahl: t.spalte_kosten_jahr, wert: (z) => this._jeZeit(euro(z.werte.jahr), 0, t.euro_jahr) },
      leistung,
      verbrauch,
      { schluessel: "energie", titel: t.spalte_energiekosten, wahl: t.spalte_energiekosten, wert: (z) => this._jeStrecke(z.werte.energie) },
    ];
  }

  _sortiere(spalte) {
    const jetzt = this._sortiert();
    this._sortierung = { spalte, auf: jetzt.spalte === spalte ? !jetzt.auf : true };
  }

  _th(spalte, titel, klasse) {
    const { spalte: gewaehlt, auf } = this._sortiert();
    const aktiv = spalte === gewaehlt;
    return html`<th class=${klasse} scope="col" aria-sort=${aktiv ? (auf ? "ascending" : "descending") : nothing}>
      <button type="button" class="sortierknopf" @click=${() => this._sortiere(spalte)}>
        ${titel}${aktiv ? html`&nbsp;<span aria-hidden="true">${auf ? "▲" : "▼"}</span>` : nothing}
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
        ${this._th("name", t.fahrzeug, "")}
        ${spalten.map((s) => s.schluessel
          ? this._th(s.schluessel, s.titel, "r")
          : html`<th class="r" scope="col">${s.titel}</th>`)}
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
            ${z.k ? html`<span class="art">${verbrauchstext(z.k, z.f.kraftstoffart, this.sprache) ?? "–"}</span>` : nothing}
          </div>
          <div class="rechts">
            ${!z.k
              ? html`<span class="leise">${this._ohneWerte(z)}</span>`
              : fin
                ? html`<b>${wert("je_km", z)}</b>
                    <div>${wert("monat", z)}</div>
                    <div>${t.spalte_energiekosten} ${wert("energie", z)}</div>`
                : html`<b>${wert("fahrleistung", z)}</b>`}
          </div>
        </li>`)}
      </ul>`;
  }

  _uebersicht() {
    const t = this.t;
    const zeilen = this._zeilenSortiert();
    const spalten = this._spalten();
    const wahl = this._auswahl();
    const haushalt = this._haushalt ? this._haushalt.h : this._daten.haushalt;
    return html`${this._leasingHinweis(zeilen.map((z) => z.f))}
      ${haushalt
        ? haushaltskarte({
            h: haushalt,
            mit: this._mit,
            inaktivAnzeigen: this.inaktivAnzeigen,
            auswahl: !!this._haushalt?.auswahl,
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
    const geld = (x) => (x === null ? "–" : mitEinheit(betrag(x, s)));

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
        schlicht(this._zr ? t.km_im_zeitraum : t.km_seit_uebernahme, ks.map((k) => this._mitEinheit(zahlOderNull(k?.km.gefahren), 0, "km"))),
        schlicht(t.fahrleistung, ks.map((k) => this._mitEinheit(zahlOderNull(k?.km.fahrleistung_jahr), 0, t.km_jahr))),
      ],
    };
    // Ein Stern beim Verbrauch nur, wenn alle Werte vorliegen und dieselbe Einheit haben.
    const messwerte = ks.map((k, i) => k && verbrauchswert(k, fahrzeuge[i].kraftstoffart));
    const vergleichbar = messwerte.every((w) => w && w.einheit === messwerte[0]?.einheit);
    const min = vergleichbar ? Math.min(...messwerte.map((w) => w.zahl)) : null;
    const verbrauch = {
      name: t.verbrauch,
      zellen: ks.map((k, i) => ({
        inhalt: (k && verbrauchstext(k, fahrzeuge[i].kraftstoffart, s)) || "–",
        bester: vergleichbar && messwerte[i].zahl === min,
      })),
    };
    if (!this.rechte?.finanzdetails) return [{ name: "", zeilen: [verbrauch] }, nutzung];

    const kosten = (feld, art) => ks.map((k) => zahlOderNull(k?.kosten[feld][art]));
    const jeFahrzeug = fahrzeuge.map((f, i) => {
      if (!ks[i]) return new Map();
      const { ausgaben, einnahmen } = kostenzeilen(ks[i].kosten, f.besitz?.art, this._mit && f.besitz?.art === "kauf", t);
      return new Map([...ausgaben, ...einnahmen].map((z) => [z.schluessel, z]));
    });
    const kategorien = new Map(jeFahrzeug.flatMap((m) => [...m.values()].map((z) => [z.schluessel, z.name])));
    const art = this._jeArt;
    const text = art === "strecke" ? (w) => this._jeStrecke(w) : geld;
    // Betrag in der gewählten Darstellung; null ohne gefahrene Strecke bzw. unter 28 Tagen im Zeitraum.
    const umgerechnet = (k, cent) => {
      if (art === "strecke") return k.km.gefahren > 0 ? cent / k.km.gefahren : null;
      if (k.kosten.je_monat.gesamt_ohne_wertverlust === null) return null;
      return (cent / k.zeit.besitztage) * (art === "monat" ? 365.25 / 12 : 365.25);
    };
    const kategoriezeilen = [...kategorien].map(([schluessel, name]) => {
      const werte = fahrzeuge.map((f, i) => {
        const k = ks[i];
        if (!k) return null;
        const fehlt = schluessel === "wertverlust" && this._mit && f.besitz?.art === "kauf" && k.kosten.wertverlust.wertverlust_cent === null;
        return fehlt ? null : umgerechnet(k, jeFahrzeug[i].get(schluessel)?.cent ?? 0);
      });
      const unterarten = fahrzeuge.map((f, i) => new Map(jeFahrzeug[i].has(schluessel)
        ? unterwerte(ks[i].kosten, schluessel).map((u) => [u.unterart, u.cent])
        : []));
      const namen = new Set(unterarten.flatMap((m) => [...m.keys()]));
      const unter = [...namen]
        .map((unterart) => ({ unterart, cent: unterarten.reduce((a, m) => a + (m.get(unterart) ?? 0), 0) }))
        .sort(nachBetrag)
        .map(({ unterart }) => schlicht(unterart || t.unterart_ohne, unterarten.map((m, i) =>
          text(m.has(unterart) ? umgerechnet(ks[i], m.get(unterart)) : null))));
      return {
        ...schlicht(name, werte.map(text)),
        schluessel,
        unter: [...namen].some((n) => n) ? unter : [],
        summe: werte.reduce((a, b) => a + (b ?? 0), 0),
        einnahme: schluessel.startsWith("einnahme"),
        leer: werte.every((w) => !w),
      };
    });

    return [
      {
        name: t.gruppe_kosten,
        zeilen: [
          gewertet(t.spalte_kosten_monat, kosten("je_monat", gesamt), geld),
          gewertet(t.spalte_kosten_jahr, kosten("je_jahr", gesamt), geld),
          gewertet(t.spalte_energiekosten, kosten("je_km", "energie"), (w) => this._jeStrecke(w)),
          verbrauch,
          { ...gewertet(this._nameJeStrecke(), kosten("je_km", gesamt), (w) => this._jeStrecke(w)), fazit: true },
        ],
      },
      {
        name: t.gruppe_kategorien,
        wahl: true,
        // Unter 28 Tagen im Zeitraum bleiben die Zeilen mit „–“ stehen.
        zeilen: kategoriezeilen
          .filter((z) => !z.leer || (art !== "strecke" && jeFahrzeug.some((m) => m.has(z.schluessel))))
          .sort((a, b) => a.einnahme - b.einnahme || b.summe - a.summe),
      },
      nutzung,
    ];
  }

  _klappe(schluessel) {
    if (!this._klappen.delete(schluessel)) this._klappen.add(schluessel);
    this.requestUpdate();
  }

  _nebeneinander(fahrzeuge) {
    const t = this.t;
    const spalten = fahrzeuge.length;
    const zellen = (z) => z.zellen.map((c) => html`<td class=${c.bester ? "stark bester" : ""}>${c.inhalt}${c.bester
      ? html` <span class="stern" aria-hidden="true">★</span><span class="nur-leser">${t.niedrigster_wert}</span>`
      : nothing}</td>`);
    // Am Handy steht der Zeilenname über den Werten, damit Zahl und Einheit in eine Zeile passen.
    const oben = this.schmal;
    const zeile = (z, klappbar) => {
      const auf = z.unter?.length ? this._klappen.has(z.schluessel) : null;
      const klasse = [z.fazit ? "fazit" : "", auf === null ? "" : "klappbar"].join(" ").trim();
      const klick = auf === null ? null : () => this._klappe(z.schluessel);
      const dreieck = klappbar ? html`<i class="dreieck" aria-hidden="true"></i>` : nothing;
      const name = auf === null
        ? html`${dreieck}${z.name}`
        : html`<button type="button" aria-expanded=${auf ? "true" : "false"}>${dreieck}${z.name}</button>`;
      return html`${oben
        ? html`<tr class=${klasse} @click=${klick}><th class="zeile oben" scope="colgroup" colspan=${spalten}>${name}</th></tr><tr class=${klasse} @click=${klick}>${zellen(z)}</tr>`
        : html`<tr class=${klasse} @click=${klick}><th class="zeile" scope="row">${name}</th>${zellen(z)}</tr>`}
        ${auf ? z.unter.map((u) => unterzeile(u)) : nothing}`;
    };
    const unterzeile = (z) => oben
      ? html`<tr class="unterzeile"><th class="zeile oben" scope="colgroup" colspan=${spalten}>${z.name}</th></tr><tr class="unterzeile">${zellen(z)}</tr>`
      : html`<tr class="unterzeile"><th class="zeile" scope="row">${z.name}</th>${zellen(z)}</tr>`;
    const umschalter = (g) => umschaltgruppe({
      eintraege: [{ wert: "strecke", text: t.je_strecke }, { wert: "monat", text: t.je_monat }, { wert: "jahr", text: t.je_jahr }],
      gewaehlt: this._jeArt,
      bei: (w) => (this._jeArt = w),
      beschriftung: g.name,
    });
    const gruppen = this._gruppen(fahrzeuge);
    const sterne = gruppen.some((g) => g.zeilen.some((z) => z.zellen.some((c) => c.bester)));
    return html`${this._leasingHinweis(fahrzeuge)}
      ${this._zeitraumOben()}
      <section class="karte nebeneinanderkarte">
        <table class="nebeneinander">
          <thead><tr>
            ${oben ? nothing : html`<td></td>`}
            ${fahrzeuge.map((f) => html`<th scope="col">${f.name}<span class="art">${this._antrieb(f)}</span>${this._werte(f.id)
              ? nothing
              : html`<span class="art">${t.keine_daten_zeitraum}</span>`}</th>`)}
          </tr></thead>
          ${gruppen.map((g) => html`<tbody>
            ${g.name ? html`<tr><th class="gruppenname" scope="colgroup" colspan=${oben || g.wahl ? (oben ? spalten : 1) : spalten + 1}>${g.name}</th>${g.wahl && !oben
              ? html`<td class="wahlzelle" colspan=${spalten}>${umschalter(g)}</td>`
              : nothing}</tr>` : nothing}
            ${g.wahl && oben ? html`<tr><td class="wahlzelle" colspan=${spalten}>${umschalter(g)}</td></tr>` : nothing}
            ${g.zeilen.map((z) => zeile(z, g.zeilen.some((x) => x.unter?.length)))}
          </tbody>`)}
        </table>
        ${this.rechte?.finanzdetails || sterne ? html`<p class="fuss">${this.schmal ? html`<span class="probe"></span>` : html`<span aria-hidden="true">★</span>`} ${t.stern_fuss}</p>` : nothing}
      </section>`;
  }
}

if (!customElements.get("ccp-vergleich")) customElements.define("ccp-vergleich", Vergleich);
