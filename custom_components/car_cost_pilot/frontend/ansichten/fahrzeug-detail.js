import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import { verbrauchstext } from "../bausteine/verbrauch.js";
import { dezimaltrenner, abweichungstext, betrag, besitzdauer, datum, dezimal, mengeneinheit, tagMonat, zahl, zustand } from "../format.js";
import { betragZuCent, datumUhrzeitAus } from "../eingabe.js";
import { eingabefeld, festText, schluesselfeld } from "../formular.js";
import { aktuellerWert, formular, karten, tabellen } from "../stile.js";
import { symbol } from "../symbole.js";
import "../bausteine/kostenband.js";
import { kategorieName } from "../bausteine/diagramm.js";
import { umschaltgruppe } from "../bausteine/wahl.js";
import { mitEinheit } from "../bausteine/wert.js";
import { excelTexte } from "../bausteine/excel.js";
import { herunterladen } from "../bruecke.js";
import { DialogeBasis } from "./dialoge-basis.js";
import "./kosten.js";
import "./tankungen.js";
import "./verwaltung-fahrzeuge.js";

const QUELLEN = ["schaetzung", "dat_schwacke", "haendlerangebot"];
const LISTE = "/car_cost_pilot/fahrzeuge";

const istElektro = (f) => f.kraftstoffart === "strom";
const laedtStrom = (f) => istElektro(f) || f.antrieb === "phev";
const istKauf = (f) => f.besitz?.art === "kauf";
const km = (wert, sprache) => dezimal(wert, 0, 0, sprache);
const kurzdatum = (iso, sprache) =>
  new Intl.DateTimeFormat(sprache, { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "UTC" }).format(new Date(iso));
/** Eine leere Antwort zählt als leere Liste. */
const alsListe = (antwort) => antwort ?? { eintraege: [] };
/** Kalender- oder Besitzjahr: gilt für alle Fahrzeuge bis zum Neuladen (eine Schnittstelle je Panel). */
const jahresWahl = new WeakMap();

/** Detailansicht eines Fahrzeugs: Kennzahlen, Diagramme, Aktueller Wert, Fahrzeugdaten. */
export class FahrzeugDetail extends DialogeBasis {
  static properties = {
    ...DialogeBasis.properties,
    unterpfad: { type: String },
    jahre: { type: Boolean },
    _b: { state: true },
    _foto: { state: true },
    _bearbeiten: { state: true },
    _w: { state: true },
    _fe: { state: true },
    _laeuft: { state: true },
    _excel: { state: true },
    _mitWertverlust: { state: true },
  };

  static styles = [
    DialogeBasis.styles,
    karten,
    tabellen,
    formular,
    aktuellerWert,
    css`
      .kopfblock { display: flex; align-items: flex-start; gap: 16px; margin-bottom: 16px; }
      .kopfzeile { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; height: auto; padding: 0; background: none; border: 0; }
      .kopfzeile h1 { flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere; margin: 0; font-size: 20px; }
      .verweise { display: flex; flex-wrap: wrap; gap: 8px; }
      .foto { width: 320px; flex: none; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 12px; }
      :host([schmal]) .kopfzeile { padding: 0; }
      :host([schmal]) .kopfblock { flex-direction: column; }
      :host([schmal]) .foto { order: -1; width: 100%; }
      :host([schmal]) .verweise { flex-basis: 100%; }
      .wertverlustwahl { margin-top: 12px; }
      .gross { font-size: 28px; font-weight: 600; font-variant-numeric: tabular-nums; }
      .karte h2 { margin: 0 0 8px; font-size: 14px; }
      .hinweise { list-style: none; margin: 0; padding: 0; }
      .jahre th, .jahre td { padding-left: 6px; padding-right: 6px; }
      .jahre thead th { position: static; vertical-align: bottom; font-size: 14px; font-weight: 600; color: var(--ccp-text); }
      .jahre th.fest { position: sticky; left: 0; z-index: 1; }
      .jahre tbody th { font-size: 14px; font-weight: 400; color: var(--ccp-text); white-space: nowrap; }
      .jahre th small { display: block; white-space: nowrap; font-size: 12px; font-weight: 400; color: var(--ccp-leise); }
      .jahre tbody tr:last-child th { border-bottom: 0; }
      .jahreskopf { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }
      :host([schmal]) .jahreskopf { flex-direction: column; align-items: flex-start; }
      .karte .leise, .karte .hinweis { margin: 4px 0; }
      .wertkurz { display: grid; grid-template-columns: max-content max-content; align-items: baseline; gap: 4px 32px; margin: 0; }
      .wertkurz dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
      .wertfuss { display: flex; justify-content: space-between; gap: 8px; margin-top: 32px; }
      .wertfuss .knopf + .knopf { margin-left: auto; }
      :host([schmal]) .wertkurz { grid-template-columns: minmax(0, 1fr) max-content; gap: 4px 16px; }
      :host([schmal]) .wertfuss { flex-direction: column; }
      :host([schmal]) .wertfuss .knopf + .knopf { margin-left: 0; }
    `,
  ];

  constructor() {
    super();
    this._b = {};
    this._foto = null;
    this._w = null;
    this._fe = {};
    this._mitWertverlust = true;
    this._aufgeklappt = new Map();
  }

  /** „Mit/Ohne Wertverlust“ gibt es nur bei Kauf und mit Finanzdetails; sonst gilt „mit“. */
  _wertverlustWaehlbar(f) {
    return istKauf(f) && !!this.rechte?.finanzdetails;
  }

  _mit(f) {
    return !this._wertverlustWaehlbar(f) || this._mitWertverlust;
  }

  updated(geaendert) {
    if (geaendert.has("unterpfad") && geaendert.get("unterpfad") !== undefined) {
      this._popupGeaendert = false;
      this._bearbeiten = false;
      this.schliesse();
      this._daten = null;
      this._b = {};
      this._foto = null;
      this._mitWertverlust = true;
      this.lade();
    }
  }

  async laden() {
    const nr = this._nr;
    const liste = await this.api.fahrzeuge(true);
    const f = liste.eintraege.find((x) => x.id === this.unterpfad) ?? null;
    if (!f) return { fahrzeug: null, k: null };
    // „Energie“ und „Kosten“ zeigen danach dieses Fahrzeug.
    this.dispatchEvent(new CustomEvent("ccp-fahrzeug-gewaehlt", { detail: { id: f.id }, bubbles: true, composed: true }));
    const r = this.rechte;
    const bereich = (schluessel, aufruf) => this._ladeBereich(schluessel, aufruf, nr);
    this._besitzGeholt = false;
    if (jahresWahl.get(this.api) === "besitz") this._holeBesitzjahre(f.id, nr);
    if (r.finanzdetails) {
      bereich("verlauf", () => this.api.verlauf(f.id));
      if (istKauf(f)) bereich("restwerte", () => this.api.restwerte(f.id));
    }
    // Die Kalenderjahre braucht „Jahre im Überblick“ mit jedem Recht an den Kennzahlen.
    bereich("kalenderjahre", () => this.api.kalenderjahre(f.id));
    bereich("kmverlauf", () => this.api.kmVerlauf(f.id).then(alsListe));
    if (!istElektro(f)) {
      bereich("tankungen", () => this.api.tankungen(f.id).then(alsListe));
      bereich("tankungsliste", () => this.api.tankungsliste(f.id).then(alsListe));
    }
    if (laedtStrom(f)) {
      // Ladungen und die je Ladung errechneten Werte zusammen; fällt eines aus, fehlt nur dieser Bereich.
      bereich("ladungen", () =>
        Promise.all([this.api.ladungen(f.id).then(alsListe), this.api.ladungsliste(f.id).then(alsListe)]).then(([ladungen, werte]) => {
          const zeilen = new Map(werte.eintraege.map((z) => [z.ladung_id, z]));
          return { eintraege: ladungen.eintraege.map((e) => ({ ...e, ...zeilen.get(e.id) })) };
        }),
      );
    }
    this._ladeFoto(f.id, nr);
    const k = await this.api.kennzahlen(f.id).catch(() => null);
    // Hinweise auf Kostenposten brauchen deren Datum.
    if (k?.hinweise.some((h) => h.code === "km_nicht_monoton" || h.code === "einnahme_positiv")) {
      bereich("posten", () => this.api.kostenposten(f.id));
    }
    return { fahrzeug: f, k };
  }

  _ladeBereich(schluessel, aufruf, nr) {
    return aufruf()
      .then(
        (w) => (Array.isArray(w?.eintraege) ? { w } : { fehler: true }),
        () => ({ fehler: true }),
      )
      .then((e) => {
        if (nr === this._nr) this._b = { ...this._b, [schluessel]: e };
      });
  }

  /** Besitzjahre erst bei der Wahl, je Fahrzeug einmal. */
  _holeBesitzjahre(id, nr) {
    if (this._besitzGeholt) return;
    this._besitzGeholt = true;
    this._ladeBereich("besitzjahre", () => this.api.besitzjahre(id), nr);
  }

  _waehleJahre(art) {
    jahresWahl.set(this.api, art);
    if (art === "besitz") this._holeBesitzjahre(this._daten.fahrzeug.id, this._nr);
    this.requestUpdate();
  }

  /** Das große Foto wird nur geholt, wenn es eines gibt; ohne Foto bleibt der Kopf ohne Platzhalter. */
  async _ladeFoto(id, nr) {
    try {
      const { bilder } = await this.api.fahrzeugbilderKlein([id]);
      const gross = bilder?.[id] ? (await this.api.fahrzeugbild(id)).gross : null;
      if (nr === this._nr) this._foto = gross;
    } catch {
      // Ohne Foto ist die Ansicht vollständig.
    }
  }

  neuLaden() {
    return this.lade();
  }

  /** Popup schließen; hat sich in der eingebetteten Ansicht etwas geändert, wird neu geladen. */
  schliesse() {
    super.schliesse();
    if (this._popupGeaendert) {
      this._popupGeaendert = false;
      this.lade();
    }
  }

  /** Dieselbe Ansicht wie im Menü, mit festem Fahrzeug. */
  _eingebettet(art) {
    const geaendert = () => (this._popupGeaendert = true);
    const id = this._daten.fahrzeug.id;
    return art === "kosten"
      ? html`<ccp-kosten .api=${this.api} .sprache=${this.sprache} .rechte=${this.rechte} .benutzer=${this.benutzer}
          .zeitzone=${this.zeitzone} .heute=${this.heute} .jahre=${this.jahre} ?schmal=${this.schmal} .fahrzeugFest=${id} @ccp-daten-geaendert=${geaendert}></ccp-kosten>`
      : html`<ccp-tankungen .api=${this.api} .sprache=${this.sprache} .rechte=${this.rechte} .benutzer=${this.benutzer}
          .zeitzone=${this.zeitzone} .heute=${this.heute} .jahre=${this.jahre} ?schmal=${this.schmal} .fahrzeugFest=${id} @ccp-daten-geaendert=${geaendert}></ccp-tankungen>`;
  }

  kopf() {
    const t = this.t;
    const f = this._daten?.fahrzeug;
    const verweise = f && (this.rechte?.erfassen || this.rechte?.finanzdetails);
    return html`<div class="kopfblock">
      <div class="kopfzeile">
        <a class="symbolknopf" href=${LISTE} aria-label=${t.zurueck} title=${t.zurueck}>${symbol("zurueck")}</a>
        ${f ? html`<h1>${f.name}</h1>` : html`<h1></h1>`}
        ${verweise
          ? html`<div class="verweise">
              <button type="button" class="knopf" @click=${() => this.oeffne("kosten")}>${t.kosten}</button>
              <button type="button" class="knopf" @click=${() => this.oeffne("tankungen")}>${t.ansicht_tankungen}</button>
              <a class="knopf" href=${`/car_cost_pilot/checkheft/${f.id}`}>${t.checkheft}</a>
              ${this.rechte.finanzdetails && this._daten.k
                ? html`<button type="button" class="knopf" ?disabled=${this._excel} @click=${() => this._excelBericht(f)}>
                    ${this._excel ? t.excel_laeuft : t.excel_bericht}
                  </button>`
                : nothing}
              ${this.rechte.verwalten
                ? html`<button type="button" class="knopf" @click=${() => (this._bearbeiten = true)}>${t.bearbeiten}</button>`
                : nothing}
            </div>`
          : nothing}
      </div>
      ${f && this._foto ? html`<img class="foto" src=${this._foto} alt=${f.name} />` : nothing}
    </div>
    ${this._bearbeiten
      ? html`<ccp-verwaltung-fahrzeuge .nurFahrzeug=${f.id} .dialogGanz=${true} ?dreispaltig=${!this.schmal} .api=${this.api} .sprache=${this.sprache}
          .heute=${this.heute} ?schmal=${this.schmal} .rechte=${this.rechte} .zeitzone=${this.zeitzone}
          @ccp-fertig=${() => { this._bearbeiten = false; this.lade(); }}></ccp-verwaltung-fahrzeuge>`
      : nothing}`;
  }

  /** Der Server erstellt die Datei; die Überschriften kommen aus der Sprache der Oberfläche. */
  async _excelBericht(f) {
    // Die Schaltfläche ist erst nach dem nächsten Zeichnen gesperrt.
    if (this._excel) return;
    this._excel = true;
    this._meldung = null;
    try {
      const { kategorien } = await this.api.auswahllisten();
      herunterladen((await this.api.excelVorbereiten(f.id, excelTexte(this.t, kategorien))).url);
    } catch (fehler) {
      this._meldeFehler(fehler);
    } finally {
      this._excel = false;
    }
  }

  inhalt() {
    const t = this.t;
    const { fahrzeug: f, k } = this._daten;
    if (!f) {
      return html`<p class="leer">${t.nicht_gefunden} <a href=${LISTE}>${t.zu_den_fahrzeugen}</a></p>`;
    }
    const fin = this.rechte?.finanzdetails;
    const kauf = istKauf(f);
    return html`${this.meldungHtml()}
      <div class="raster">
        <section class="karte ganz">${this._kennzahlen(f, k)}</section>
        ${this._hinweiskarte(k)}
        ${k?.kosten ? html`<section class="karte ganz">${this._kmKosten(f, k)}</section>` : nothing}
        ${fin ? html`<section class="karte">${this._kmVerlauf(f)}</section>` : nothing}
        ${fin ? html`<section class="karte">${this._jahre(f)}</section>` : nothing}
        <section class="karte">${this._kmStand()}</section>
        ${istElektro(f) ? nothing : html`<section class="karte">${this._preis(f, k)}</section>`}
        ${istElektro(f) ? nothing : html`<section class="karte">${this._verbrauch(f, k)}</section>`}
        ${istElektro(f) ? nothing : html`<section class="karte">${this._abweichungKraftstoff(f, k)}</section>`}
        ${laedtStrom(f) ? html`<section class=${f.antrieb === "phev" ? "karte ganz" : "karte"}>${this._strompreis(f.antrieb === "phev", k)}</section>` : nothing}
        ${istElektro(f) ? html`<section class="karte">${this._stromverbrauch(k)}</section>` : nothing}
        ${istElektro(f) ? html`<section class="karte">${this._abweichungStrom(k)}</section>` : nothing}
        <section class="karte ganz">${this._jahresueberblick(f)}</section>
        ${fin && kauf ? html`<section class="karte ganz">${this._wert(f, k)}</section>` : nothing}
        <section class="karte ganz">${this._daten_block(f, k)}</section>
      </div>
      ${this.dialogHtml()}`;
  }

  // ---- Kennzahlen ----
  _kz(name, wert, klein) {
    return html`<div><dt>${name}</dt><dd>${wert}${klein ? html` <small>${klein}</small>` : nothing}</dd></div>`;
  }

  _kennzahlen(f, k) {
    const t = this.t;
    if (!k) return html`<p class="meldung fehler" role="alert">${t.bereich_fehler}</p>`;
    const elektro = istElektro(f);
    const phev = f.antrieb === "phev";
    const zeilen = [
      this._kz(f.besitz && zustand(f.besitz, this.heute) === "zustand_beendet" ? t.besitzdauer : t.in_besitz, besitzdauer(k.zeit.besitzmonate, this.sprache)),
      this._kz(t.kilometerstand, mitEinheit(`${km(k.km.km_aktuell, this.sprache)} km`)),
      // Bei fast neu übernommenem Fahrzeug sagt die Strecke nichts über den Kilometerstand hinaus.
      f.besitz?.km_beginn < 20 ? nothing : this._kz(t.km_seit_uebernahme, mitEinheit(`${km(k.km.gefahren, this.sprache)} km`)),
      this._kz(t.fahrleistung, mitEinheit(k.km.fahrleistung_jahr == null ? "–" : `${km(k.km.fahrleistung_jahr, this.sprache)} ${t.km_jahr}`)),
    ];
    const verbrauch = verbrauchstext(k, f.kraftstoffart, this.sprache);
    const mengen = this._mengen(f);
    if (verbrauch || mengen.length) {
      zeilen.push(this._kz(t.energiebedarf, html`${verbrauch ?? "–"}${mengen.map((m) => html`<small class="unter">${m}</small>`)}`));
    }
    const energie = k.kosten?.je_km.energie;
    if ((elektro || phev) && energie != null) zeilen.push(this._kz(t.energiekosten, dezimal(energie, 2, 2, this.sprache), "€/100 km"));
    if (elektro && k.strom?.anzeige_vorhanden) zeilen.push(this._bordcomputer(k.strom));
    if (k.kosten) {
      const jeMonat = k.kosten.je_monat[this._mit(f) ? "gesamt" : "gesamt_ohne_wertverlust"];
      zeilen.push(this._kz(t.kosten, mitEinheit(jeMonat == null ? "–" : `${dezimal(jeMonat / 100, 2, 2, this.sprache)} ${t.euro_monat}`)));
    }
    if (k.km.prognose_ende != null) zeilen.push(this._kz(t.prognose, km(k.km.prognose_ende, this.sprache), "km"));
    return html`<dl class="kennzahlen">${zeilen}</dl>
      ${this._wertverlustWaehlbar(f)
        ? html`<div class="wertverlustwahl">${umschaltgruppe({
            eintraege: [{ wert: "mit", text: t.mit_wertverlust }, { wert: "ohne", text: t.ohne_wertverlust }],
            gewaehlt: this._mitWertverlust ? "mit" : "ohne",
            bei: (w) => (this._mitWertverlust = w === "mit"),
            beschriftung: t.kat_wertverlust,
          })}</div>`
        : nothing}`;
  }

  /** Getankte und geladene Menge seit Übernahme aus den Kalenderjahren; ohne Antwort leer. */
  _mengen(f) {
    const jahre = this._b.kalenderjahre?.w?.eintraege ?? [];
    return [
      ["liter_ml", this.t.menge_getankt, mengeneinheit(f.kraftstoffart)],
      ["geladen_wh", this.t.menge_geladen, "kWh"],
    ].flatMap(([feld, text, einheit]) => {
      const summe = jahre.reduce((s, j) => s + (j[feld] ?? 0), 0);
      return summe ? [text.replace("{menge}", `${dezimal(summe / 1000, 0, 0, this.sprache)} ${einheit}`)] : [];
    });
  }

  /** Tag eines Zeitpunkts in der Zeitzone von Home Assistant. */
  _tag(zeitpunkt) {
    return datumUhrzeitAus(zeitpunkt, this.zeitzone).datum;
  }

  // ---- Hinweise ----
  /** Datum des Eintrags, auf den sich ein Hinweis bezieht; ohne Fundstelle null. */
  _bezug(ref) {
    const quellen = [
      ["tankungen", "tankung", "zeitpunkt"],
      ["ladungen", "ladung", "start"],
      ["posten", "posten", "datum"],
      ["restwerte", "wert", "datum"],
    ];
    // Die Kennungen gelten je Tabelle; der Code grenzt ein, welche Quelle gemeint sein kann.
    for (const [bereich, art, feld] of quellen.filter(([, art]) => ref.arten.includes(art))) {
      const eintrag = this._b[bereich]?.w?.eintraege.find((e) => e.id === ref.id);
      // Nur Zeitpunkte haben eine Uhrzeit; ein reines Datum bleibt, wie es ist.
      if (!eintrag) continue;
      const tag = feld === "datum" ? eintrag.datum : this._tag(eintrag[feld]);
      return this.t.hinweis_bezug[art].replace("{datum}", datum(tag, this.sprache));
    }
    return null;
  }

  /** Hinweise, die nicht schon an ihrer eigenen Stelle stehen, ab dem vierten je Art zusammengefasst. */
  _hinweiskarte(k) {
    const t = this.t;
    const woanders = ["restwert_fehlt", "restwert_veraltet", "ladungen_fehlen", "nachzahlung_nicht_berechnet"];
    const arten = {
      km_nicht_monoton: ["tankung", "ladung", "posten"],
      einnahme_positiv: ["posten"],
      fremdwaehrung_abweichung: ["tankung"],
      tankung_vor_referenz: ["tankung"],
      segment_km_ungueltig: ["tankung"],
      ladung_km_ungueltig: ["ladung"],
      restwert_ignoriert: ["wert"],
      restwert_doppelt: ["wert"],
    };
    const gruppen = new Map();
    for (const h of k?.hinweise ?? []) {
      if (woanders.includes(h.code)) continue;
      if (!gruppen.has(h.code)) gruppen.set(h.code, []);
      gruppen.get(h.code).push(h);
    }
    if (!gruppen.size) return nothing;
    const zeilen = [...gruppen].flatMap(([code, liste]) => {
      const einzeln = liste.slice(0, 3).map((h) => {
        const bezug = arten[code] ? this._bezug({ arten: arten[code], id: h.bezug_id }) : null;
        return bezug ? `${bezug}: ${t.hinweis[code]}` : t.hinweis[code];
      });
      if (liste.length > 3) einzeln.push(`${t.hinweis[code]} (${t.hinweis_weitere.replace("{n}", liste.length - 3)})`);
      return einzeln;
    });
    return html`<section class="karte ganz">
      <h2>${t.hinweise_titel}</h2>
      <ul class="hinweise">${zeilen.map((z) => html`<li class="hinweis">${z}</li>`)}</ul>
    </section>`;
  }

  // ---- Jahre im Überblick ----
  _jahresueberblick(f) {
    const t = this.t;
    const art = jahresWahl.get(this.api) ?? "kalender";
    const e = this._b[art === "besitz" ? "besitzjahre" : "kalenderjahre"];
    let inhalt;
    if (e?.fehler) inhalt = html`<p class="meldung fehler" role="alert">${t.bereich_fehler}</p>`;
    else if (e === undefined) inhalt = html`<p class="leise">${t.laedt}</p>`;
    else inhalt = this._jahresTabelle(f, art, [...e.w.eintraege].sort((a, b) => b.jahr - a.jahr));
    return html`<div class="jahreskopf">
        <h2 class="abschnitt">${t.jahre_titel}</h2>
        ${umschaltgruppe({
          eintraege: [{ wert: "kalender", text: t.jahre_kalender }, { wert: "besitz", text: t.jahre_besitz }],
          gewaehlt: art,
          bei: (wert) => this._waehleJahre(wert),
          beschriftung: t.jahre_art,
        })}
      </div>
      ${inhalt}`;
  }

  /** Ein Jahr je Zeile, das neueste oben; die Einheit steht einmal im Spaltenkopf. */
  _jahresTabelle(f, art, jahre) {
    const t = this.t;
    const s = this.sprache;
    if (!jahre.length) return html`<p class="leer">${t.keine_daten_bereich}</p>`;
    const spalte = (name, einheit, wert, stellen, teiler = 1) => ({
      name,
      einheit,
      zelle: (j) => {
        const w = wert(j);
        return w === null || w === undefined ? "–" : dezimal(w / teiler, stellen, stellen, s);
      },
    });
    const einheit = `${mengeneinheit(f.kraftstoffart)}/100 km`;
    let spalten;
    if (istElektro(f)) {
      spalten = [spalte(t.jahre_verbrauch, "kWh/100 km", (j) => j.real_kwh_100km, 1)];
    } else if (f.antrieb === "phev") {
      const strom = spalte(t.jahre_strom, "kWh/100 km", (j) => j.mix?.kwh_100km, 1);
      spalten = [
        spalte(t.jahre_kraftstoff, einheit, (j) => j.mix?.l_100km ?? j.real_l_100km, 1),
        {
          ...strom,
          // Der Stromverbrauch je Jahr ist eine Näherung; der Hinweis bleibt am Wert.
          zelle: (j) => {
            const w = strom.zelle(j);
            return w === "–" ? w : html`<span class="nur-leser">${t.naeherung} </span><span title=${t.naeherung}>${w}</span>`;
          },
        },
      ];
    } else {
      spalten = [spalte(t.jahre_verbrauch, einheit, (j) => j.real_l_100km, 2)];
    }
    spalten.unshift(spalte(t.jahre_km, "km", (j) => j.km, 0));
    if (this.rechte?.finanzdetails) {
      const ohne = this._mit(f) ? "" : "_ohne_wertverlust";
      spalten.push(
        spalte(t.jahre_energie, "€", (j) => j.energie_cent, 2, 100),
        spalte(t.jahre_gesamt, "€", (j) => j[`gesamt${ohne}_cent`], 2, 100),
        spalte(t.jahre_ct, t.cent_km_kurz, (j) => j[`je_km${ohne}`], 1),
        spalte(t.jahre_monat, "€", (j) => j[`je_monat${ohne}`], 2, 100),
      );
    }
    // Angebrochene Kalenderjahre nennen ihren ersten oder letzten Tag, Besitzjahre ihren Zeitraum.
    const rand = (j) => {
      if (art === "besitz") {
        return t.besitzjahr_von_bis
          .replace("{von}", kurzdatum(j.von, s))
          .replace("{bis}", j.bis === this.heute ? t.besitzjahr_heute : kurzdatum(j.bis, s));
      }
      if (!j.von.endsWith("-01-01")) return `${t.ab_datum} ${tagMonat(j.von, s)}`;
      return j.bis.endsWith("-12-31") ? nothing : `${t.bis_datum} ${tagMonat(j.bis, s)}`;
    };
    const jahr = (j) => (art === "besitz" ? t.besitzjahr_kopf.replace("{n}", j.jahr) : j.jahr);
    return html`<div class="rollt" data-rollt tabindex="0" role="region" aria-label=${t.jahre_titel}>
      <table class="jahre">
        <thead><tr>
          <th class="fest" scope="col">${t.jahr_spalte}</th>
          ${spalten.map((x) => html`<th class="r" scope="col">${x.name} <small>${x.einheit}</small></th>`)}
        </tr></thead>
        <tbody>
          ${jahre.map((j) => html`<tr>
            <th class="fest" scope="row">${jahr(j)} <small>${rand(j)}</small></th>
            ${spalten.map((x) => html`<td class="r">${x.zelle(j)}</td>`)}
          </tr>`)}
        </tbody>
      </table>
    </div>`;
  }

  /** Bordcomputer beim Elektrofahrzeug: Mittel der abgedeckten Abschnitte und Abweichung zur Ladung. */
  _bordcomputer(strom) {
    const t = this.t;
    const s = this.sprache;
    const offen = strom.anzeige_kwh_100km == null;
    const unter = offen
      ? t.bordcomputer_noch_offen
      : t.bordcomputer_vergleich.replace("{km}", km(strom.anzeige_km, s)).replace("{abweichung}", `${abweichungstext(strom.abweichung_kwh_100km, s)} kWh/100 km`);
    return html`<div class="breit">
      <dt>${t.anzeigeverbrauch}</dt>
      <dd>
        ${offen ? "–" : html`${dezimal(strom.anzeige_kwh_100km, 1, 1, s)} <small>kWh/100 km</small>`}
        <small class="unter">${unter}</small>
      </dd>
    </div>`;
  }

  // ---- Was ein Kilometer kostet ----
  _kmKosten(f, k) {
    const t = this.t;
    const hinweise = k.hinweise
      .map((h) => ({ restwert_fehlt: t.hinweis.restwert_fehlt, nachzahlung_nicht_berechnet: t.hinweis.nachzahlung_nicht_berechnet, ladungen_fehlen: t.hinweis.ladungen_fehlen })[h.code])
      .filter(Boolean);
    // Je Fahrzeug gemerkt, bis die Ansicht verlassen wird.
    if (!this._aufgeklappt.has(f.id)) this._aufgeklappt.set(f.id, new Set());
    return html`<ccp-kostenband
      .offen=${this._aufgeklappt.get(f.id)}
      .sprache=${this.sprache}
      ?schmal=${this.schmal}
      .kosten=${k.kosten}
      .mit=${this._mit(f)}
      .gefahren=${k.km.gefahren}
      .besitzart=${f.besitz?.art}
      .hinweise=${hinweise}
    ></ccp-kostenband>`;
  }

  // ---- Diagramme ----
  _bereich(titel, schluessel, inhalt) {
    const t = this.t;
    const e = this._b[schluessel];
    if (e?.fehler) return html`<h2 class="abschnitt">${titel}</h2><p class="meldung fehler" role="alert">${t.bereich_fehler}</p>`;
    if (e === undefined) return html`<h2 class="abschnitt">${titel}</h2><p class="leise">${t.laedt}</p>`;
    return inhalt(e.w);
  }

  /** Bereich ohne Diagramm: eigene Überschrift mit Hinweis. */
  _leer(titel, text) {
    return html`<h2 class="abschnitt">${titel}</h2><p class="leer">${text}</p>`;
  }

  _kmVerlauf(f) {
    const t = this.t;
    const kauf = istKauf(f);
    return this._bereich(t.kosten_je_km, "verlauf", (w) => {
      const pk = w.eintraege
        .filter((p) => p.je_km != null && (!kauf || p.je_km_ohne_wertverlust != null))
        .map((p) => ({ datum: p.datum, text: datum(p.datum, this.sprache), werte: kauf ? [p.je_km, p.je_km_ohne_wertverlust] : [p.je_km] }));
      if (w.eintraege.length === 0) return this._leer(t.kosten_je_km, t.keine_daten_bereich);
      if (pk.length < 2) return this._leer(t.kosten_je_km, t.ab_km.replace("{km}", zahl(f.mindest_km_verlauf ?? 2000, this.sprache)));
      const reihen = kauf
        ? [{ name: t.mit_wertverlust, farbe: "--ccp-akzent" }, { name: t.ohne_wertverlust, farbe: "--ccp-leise" }]
        : [{ name: t.kosten_je_km, farbe: "--ccp-akzent" }];
      return html`<ccp-diagramm
        .sprache=${this.sprache}
        ?schmal=${this.schmal}
        .konfig=${{ art: "linien", titel: t.kosten_je_km, kopf: t.daten_x_achse, einheit: t.cent_km_kurz, stellen: 1, punkte: pk, reihen }}
      ></ccp-diagramm>`;
    });
  }

  _jahre(f) {
    const t = this.t;
    const mit = this._mit(f);
    return this._bereich(t.kosten_je_jahr, "kalenderjahre", (w) => {
      const jahre = [...w.eintraege].sort((a, b) => a.jahr - b.jahr);
      const namen = [...new Set(jahre.flatMap((j) => Object.keys(j.kategorien)))].filter((n) => n !== "einnahme");
      const wert = (j, n) => n === "wertverlust" ? j.wertverlust_cent : (j.kategorien[n]?.angerechnet_cent ?? 0);
      const alle = [...namen, ...(mit ? ["wertverlust"] : [])].filter((n) => jahre.some((j) => wert(j, n) > 0));
      if (!alle.length) return this._leer(t.kosten_je_jahr, t.keine_daten_bereich);
      const einnahme = (j) => Math.abs(j.kategorien.einnahme?.angerechnet_cent ?? 0);
      const nurText = jahre.some((j) => einnahme(j) > 0) ? [{ name: kategorieName(t, "einnahme"), nurText: true }] : [];
      return html`<ccp-diagramm
        .sprache=${this.sprache}
        ?schmal=${this.schmal}
        .konfig=${{
          art: "saeulen",
          titel: t.kosten_je_jahr,
          kopf: t.jahr_spalte,
          einheit: "€",
          stellen: 0,
          punkte: jahre.map((j) => ({
            text: String(j.jahr),
            werte: [...alle.map((n) => wert(j, n) / 100), ...nurText.map(() => einnahme(j) / 100)],
            gesamt: (mit ? j.gesamt_cent : j.gesamt_ohne_wertverlust_cent) / 100,
          })),
          reihen: [
            ...alle.map((n) => ({ name: n === "wertverlust" ? t.kat_wertverlust : kategorieName(t, n), farbe: `--ccp-d-${n}` })),
            ...nurText,
          ],
        }}
      ></ccp-diagramm>`;
    });
  }

  _sortiert(w) {
    return [...w.eintraege].sort((a, b) => String(a.zeitpunkt).localeCompare(String(b.zeitpunkt)));
  }

  _linie(titel, punkte, einheit, stellen, ganz = false) {
    const t = this.t;
    if (punkte.length < 1) return this._leer(titel, t.keine_daten_bereich);
    return html`<ccp-diagramm
      .sprache=${this.sprache}
      ?schmal=${this.schmal}
      ?ganz=${ganz}
      .konfig=${{
        art: "linien",
        titel,
        kopf: t.daten_x_achse,
        einheit,
        stellen,
        punkte: punkte.map((p) => ({ datum: p.tag, text: datum(p.tag, this.sprache), werte: [p.wert] })),
        reihen: [{ name: titel, farbe: "--ccp-akzent" }],
      }}
    ></ccp-diagramm>`;
  }

  /** Nach Menge gewichteter Preis seit Übernahme; ohne Wert entfällt der Satz. */
  _durchschnitt(cent, einheit) {
    if (cent == null || !this.rechte?.finanzdetails) return nothing;
    const satz = this.t.abweichung_schnitt.replace("{wert}", dezimal(cent / 100, 3, 3, this.sprache)).replace("{einheit}", einheit);
    return html`<p class="leise">${mitEinheit(satz)}</p>`;
  }

  _preis(f, k) {
    const t = this.t;
    return this._bereich(t.kraftstoffpreis, "tankungen", (w) => {
      const p = this._sortiert(w)
        .filter((x) => x.menge_ml > 0 && x.betrag_cent != null)
        .map((x) => ({ tag: this._tag(x.zeitpunkt), wert: (x.betrag_cent * 10) / x.menge_ml }));
      const einheit = `€/${mengeneinheit(f.kraftstoffart)}`;
      return html`${this._linie(t.kraftstoffpreis, p, einheit, 3)}${this._durchschnitt(k?.verbrauch?.preis_je_liter_cent, einheit)}`;
    });
  }

  _strompreis(ganz, k) {
    const titel = this.t.strompreis;
    return this._bereich(titel, "ladungen", (w) => {
      const punkte = [...w.eintraege]
        .sort((a, b) => String(a.start).localeCompare(String(b.start)))
        .filter((x) => x.cent_je_kwh != null)
        .map((x) => ({ tag: this._tag(x.start), wert: x.cent_je_kwh / 100 }));
      return html`${this._linie(titel, punkte, "€/kWh", 3, ganz)}${this._durchschnitt(k?.strom?.preis_je_kwh_cent, "€/kWh")}`;
    });
  }

  /** Verbrauch je Teilstück aus den Kennzahlen; Datum der beendenden Ladung über ende_id. */
  _stromverbrauch(k) {
    const titel = this.t.verbrauch;
    return this._bereich(titel, "ladungen", (w) => {
      const tage = new Map(w.eintraege.map((x) => [x.id, this._tag(x.start)]));
      const punkte = (k?.strom?.segmente ?? [])
        .filter((s) => !s.ausgeschlossen && tage.has(s.ende_id))
        .map((s) => ({ tag: tage.get(s.ende_id), wert: Number(s.kwh_100km) }))
        .sort((a, b) => a.tag.localeCompare(b.tag));
      return this._linie(titel, punkte, "kWh/100 km", 1);
    });
  }

  /** Verbrauch je Segment aus den Kennzahlen: berechnet und, wenn überall vorhanden, Bordcomputer; Datum über ende_id. */
  _verbrauch(f, k) {
    const t = this.t;
    const titel = f.antrieb === "phev" ? t.kraftstoffverbrauch : t.verbrauch;
    return this._bereich(titel, "tankungen", (w) => {
      const tage = new Map(w.eintraege.map((x) => [x.id, this._tag(x.zeitpunkt)]));
      const alle = k?.verbrauch.segmente ?? [];
      const segmente = alle.filter((s) => s.l_100km !== null && tage.has(s.ende_id));
      // Zwischenstücke aus dem Füllstand (R5a), soweit dort kein Segment endet.
      const enden = new Set(alle.map((s) => s.ende_id));
      const stuecke = (k?.verbrauch.zwischenstuecke ?? []).filter(
        (z) => z.aus_fuellstand && z.l_100km !== null && !enden.has(z.ende_id) && tage.has(z.ende_id),
      );
      if (segmente.length + stuecke.length < 1) return this._leer(titel, t.keine_daten_bereich);
      const mitAnzeige = segmente.length > 0 && segmente.every((s) => s.anzeige !== null);
      const reihen = [{ name: t.berechnet, farbe: "--ccp-akzent" }, { name: t.anzeigeverbrauch, farbe: "--ccp-leise" }].slice(0, mitAnzeige ? 2 : 1);
      return html`<ccp-diagramm
        .sprache=${this.sprache}
        ?schmal=${this.schmal}
        .konfig=${{
          art: "linien",
          titel,
          kopf: t.daten_x_achse,
          einheit: `${mengeneinheit(f.kraftstoffart)}/100 km`,
          stellen: 2,
          punkte: [...segmente, ...stuecke]
            .map((s) => ({ ende: tage.get(s.ende_id), s }))
            .sort((a, b) => a.ende.localeCompare(b.ende))
            .map(({ ende, s }) => ({
              datum: ende,
              text: datum(ende, this.sprache),
              werte: [s.l_100km, s.anzeige ?? null].slice(0, reihen.length),
              marke: !!s.aus_fuellstand,
              quelle: s.aus_fuellstand ? t.aus_fuellstand : t.volltankung,
            })),
          reihen,
          quelle: stuecke.length > 0 ? t.quelle : null,
        }}
      ></ccp-diagramm>`;
    });
  }

  _kmStand() {
    const titel = this.t.km_karte;
    return this._bereich(titel, "kmverlauf", (w) =>
      this._linie(titel, w.eintraege.map((p) => ({ tag: p.datum, wert: p.km })), "km", 0));
  }

  // ---- Abweichung Bordcomputer ----
  _abweichungKraftstoff(f, k) {
    const titel = this.t.abweichung_karte;
    return this._bereich(titel, "tankungsliste", (liste) =>
      this._bereich(titel, "tankungen", (w) => {
        const tage = new Map(w.eintraege.map((x) => [x.id, this._tag(x.zeitpunkt)]));
        const punkte = liste.eintraege
          .filter((z) => z.abweichung != null && !z.gemerkt && tage.has(z.tankung_id))
          .map((z) => ({ tag: tage.get(z.tankung_id), werte: [Number(z.abweichung)] }));
        const einheit = `${mengeneinheit(f.kraftstoffart)}/100 km`;
        const reihen = [{ name: titel, farbe: "--ccp-akzent" }];
        return this._abweichungBild(punkte, reihen, einheit, 2, k?.verbrauch?.abweichung_l_100km);
      }));
  }

  _abweichungStrom(k) {
    const t = this.t;
    return this._bereich(t.abweichung_karte, "ladungen", (w) => {
      const reihen = [
        { feld: "abweichung", name: t.abweichung_ab_laden, farbe: "--ccp-akzent" },
        { feld: "abweichung_ab_reset", name: t.abweichung_ab_reset, farbe: "--ccp-leise" },
      ].filter((r) => w.eintraege.some((x) => x[r.feld] != null));
      const punkte = w.eintraege
        .filter((x) => reihen.some((r) => x[r.feld] != null))
        .map((x) => ({ tag: this._tag(x.start), werte: reihen.map((r) => (x[r.feld] == null ? null : Number(x[r.feld]))) }));
      return this._abweichungBild(punkte, reihen, "kWh/100 km", 1, k?.strom?.abweichung_kwh_100km, t.abweichung_ladeverluste);
    });
  }

  _abweichungBild(punkte, reihen, einheit, stellen, schnitt, zusatz) {
    const t = this.t;
    const titel = t.abweichung_karte;
    if (!punkte.length) return this._leer(titel, t.abweichung_leer);
    return html`<ccp-diagramm
        .sprache=${this.sprache}
        ?schmal=${this.schmal}
        .konfig=${{
          art: "linien",
          titel,
          kopf: t.daten_x_achse,
          einheit,
          stellen,
          nulllinie: true,
          vorzeichen: true,
          legende: !!zusatz,
          punkte: [...punkte]
            .sort((a, b) => a.tag.localeCompare(b.tag))
            .map((p) => ({ datum: p.tag, text: datum(p.tag, this.sprache), werte: p.werte })),
          reihen,
        }}
      ></ccp-diagramm>
      <p class="leise">${t.abweichung_unter_null}</p>
      ${schnitt == null
        ? nothing
        : html`<p class="leise">${t.abweichung_schnitt.replace("{wert}", abweichungstext(schnitt, this.sprache).replace("-", "−")).replace("{einheit}", einheit)}</p>`}
      ${zusatz ? html`<p class="leise">${zusatz}</p>` : nothing}`;
  }

  // ---- Aktueller Wert ----
  _wertEintraege() {
    return [...(this._b.restwerte.w.eintraege)].sort((a, b) => b.datum.localeCompare(a.datum));
  }

  _wert(f, k) {
    const t = this.t;
    const verkauft = zustand(f.besitz, this.heute) === "zustand_beendet";
    const e = this._b.restwerte;
    const zeile = (name, cent, gross) => html`<dt>${name}</dt><dd class=${gross ? "gross" : ""}>${mitEinheit(betrag(cent, this.sprache))}</dd>`;
    const aktuell = verkauft
      ? f.besitz.verkaufspreis_cent != null && zeile(t.verkaufspreis, f.besitz.verkaufspreis_cent, true)
      : k?.kosten && zeile(t.aktueller_wert_geschaetzt, k.kosten.wertverlust.restwert_cent, true);
    const ohneEintrag = !verkauft && e?.w && e.w.eintraege.length === 0;
    const veraltet = !verkauft && (k?.hinweise ?? []).some((h) => h.code === "restwert_veraltet");
    return html`<h2 class="abschnitt">${verkauft ? t.wertverlauf : t.aktueller_wert}</h2>
      <dl class="wertkurz">
        ${f.besitz.kaufpreis_cent != null ? zeile(t.kaufpreis, f.besitz.kaufpreis_cent) : nothing}
        ${aktuell || nothing}
      </dl>
      ${verkauft ? html`<p class="leise">${t.verkauft_am} ${datum(f.besitz.ende, this.sprache)}</p>` : nothing}
      ${ohneEintrag ? html`<p class="leise">${t.kein_wert}</p>` : nothing}
      ${veraltet ? html`<p class="hinweis">${t.hinweis.restwert_veraltet}</p>` : nothing}
      ${e === undefined ? html`<p class="leise">${t.laedt}</p>` : nothing}
      ${e?.fehler ? html`<p class="meldung fehler" role="alert">${t.bereich_fehler}</p>` : nothing}
      <div class="wertfuss">
        <button type="button" class="knopf ohne" @click=${() => this.oeffne("wertverlauf")}>${t.details}</button>
        ${this.rechte?.verwalten
          ? html`<button type="button" class="knopf" @click=${() => this._wertOeffnen(null)}>${t.wert_eintragen}</button>`
          : nothing}
      </div>`;
  }

  /** Linie vom Kaufpreis über die eingetragenen Werte bis heute (verkauft: bis zum Verkauf). */
  _wertDiagramm(b, eintraege) {
    const t = this.t;
    const ende = b.ende
      ? { datum: b.ende, wert_cent: b.verkaufspreis_cent }
      : { datum: this.heute, wert_cent: this._daten.k?.kosten?.wertverlust.restwert_cent };
    const punkte = [{ datum: b.beginn, wert_cent: b.kaufpreis_cent }, ...[...eintraege].reverse(), ende]
      .filter((p) => p.wert_cent != null)
      .map((p) => ({ datum: p.datum, text: datum(p.datum, this.sprache), werte: [p.wert_cent / 100] }));
    if (punkte.length < 2) return nothing;
    const reihen = [{ name: t.wert, farbe: "--ccp-akzent" }];
    return html`<ccp-diagramm
      .sprache=${this.sprache}
      ?schmal=${this.schmal}
      .konfig=${{ art: "linien", titel: t.wertverlauf, kopf: t.datum, einheit: "€", stellen: 0, punkte, reihen, ohneTabelle: true, ohneTitel: true }}
    ></ccp-diagramm>`;
  }

  /** Inhalt des Dialogs "Wertverlauf": Unterzeile, Datenpunkte, zuletzt der Kaufpreis. */
  _wertListe() {
    const t = this.t;
    const b = this._daten.fahrzeug.besitz;
    const e = this._b.restwerte;
    if (e === undefined) return html`<p class="leise">${t.laedt}</p>`;
    if (e.fehler) return html`<p class="meldung fehler" role="alert">${t.bereich_fehler}</p>`;
    const eintraege = this._wertEintraege();
    const n = eintraege.length;
    const sub = n === 0 ? t.kein_wert : (n === 1 ? t.geschaetzt_aus_1 : t.geschaetzt_aus_n.replace("{n}", n)).replace("{datum}", datum(eintraege[0].datum, this.sprache));
    const seit = this._daten.k?.kosten?.wertverlust.rate_seit;
    return html`<p class="leise">${sub}</p>
      <p class="leise">${seit ? t.wert_rate_seit.replace("{datum}", datum(seit, this.sprache)) : t.wert_bleibt}</p>
      ${this._wertDiagramm(b, eintraege)}
      <div class="wertverlauf" style="max-height: calc(var(--ccp-hoehe) * 6 + 4px); overflow-y: auto">
        <table>
          <tbody>
            ${eintraege.map(
              (x) => html`<tr>
                <td>${datum(x.datum, this.sprache)}</td>
                <td>${x.quelle_art === "verkauf" ? t.daten.quelle_verkauf : (t.quelle_art[x.quelle_art] ?? "")}</td>
                <td class="r">${betrag(x.wert_cent, this.sprache)}</td>
                <td class="stift">
                  ${this.rechte?.verwalten
                    ? html`<button type="button" class="symbolknopf" aria-label=${t.wert_bearbeiten} title=${t.wert_bearbeiten} @click=${() => this._wertOeffnen(x)}>${symbol("stift")}</button>`
                    : nothing}
                </td>
              </tr>`,
            )}
          </tbody>
        </table>
      </div>
      ${b.kaufpreis_cent != null
        ? html`<p class="leise">${t.kaufpreis}: ${betrag(b.kaufpreis_cent, this.sprache)} (${datum(b.beginn, this.sprache)})</p>`
        : nothing}`;
  }

  // ---- Fahrzeugdaten ----
  _daten_block(f, k) {
    const t = this.t;
    const b = f.besitz;
    const fin = this.rechte?.finanzdetails;
    const z = [];
    const add = (name, wert) => {
      if (wert != null && wert !== "") z.push(html`<div><dt>${name}</dt><dd>${typeof wert === "string" ? mitEinheit(wert) : wert}</dd></div>`);
    };
    add(t.fin, f.fin);
    add(t.hersteller, f.hersteller);
    add(t.modell, f.modell);
    add(t.antrieb_name, t.antrieb?.[f.antrieb]);
    add(t.kraftstoffsorte_standard, f.kraftstoffsorte_standard);
    add(t.kennzeichen, f.kennzeichen);
    add(t.baujahr, f.baujahr);
    add(t.besitz_seit, b?.beginn ? datum(b.beginn, this.sprache) : t.kein_besitz);
    if (b?.vereinbarte_laufleistung_km != null) {
      const bezug = { laufzeit: t.km_fuer_laufzeit, jahr: t.en_km_jahr }[b.laufleistung_bezug] ?? "";
      add(t.km_vereinbart, `${km(b.vereinbarte_laufleistung_km, this.sprache)} km ${bezug}`.trim());
    }
    if (!istElektro(f) && f.tankvolumen_ml != null) add(t.tankvolumen, `${zahl(f.tankvolumen_ml / 1000, this.sprache)} ${mengeneinheit(f.kraftstoffart)}`);
    if (f.akku_netto_wh != null) add(t.akku, `${zahl(f.akku_netto_wh / 1000, this.sprache)} kWh`);
    if (fin) {
      if (b?.kaufpreis_cent != null) add(t.kaufpreis, betrag(b.kaufpreis_cent, this.sprache));
      if (b?.rate_cent != null) add(t.rate, betrag(b.rate_cent, this.sprache));
      if (istKauf(f) && k?.kosten && !b.ende) add(t.aktueller_wert_geschaetzt, betrag(k.kosten.wertverlust.restwert_cent, this.sprache));
      if (b?.ende) {
        const leasing = b.art === "leasing_miete";
        const beendet = zustand(b, this.heute) === "zustand_beendet";
        if (b.verkaufspreis_cent != null) add(t.verkaufspreis, betrag(b.verkaufspreis_cent, this.sprache));
        const name = beendet
          ? leasing ? t.en_zurueckgegeben_am : t.verkauft_am
          : leasing ? t.en_geplante_rueckgabe : t.en_geplantes_ende;
        add(name, datum(b.ende, this.sprache));
      }
    }
    return html`<h2 class="abschnitt">${t.fahrzeugdaten}</h2><dl class="steckbrief">${z}</dl>`;
  }

  // ---- Dialoge ----
  dialogTitel(art) {
    const t = this.t;
    return { restwert: t.wert_dialog, wertverlauf: t.wertverlauf, kosten: t.kosten, tankungen: t.ansicht_tankungen }[art];
  }

  /** Der Wert-Dialog hat seine Schaltflächen im Formular. */
  formularFuss(art, eintrag) {
    if (art !== "wertverlauf") return nothing;
    return this.rechte?.verwalten
      ? html`<div slot="fuss" class="dialogfuss-inhalt">
          <button type="button" class="knopf haupt" @click=${() => this._wertOeffnen(null)}>${this.t.wert_eintragen}</button>
        </div>`
      : nothing;
  }

  formular(art, eintrag) {
    if (art === "kosten" || art === "tankungen") return this._eingebettet(art);
    return art === "wertverlauf" ? this._wertListe() : this._wertFormular(eintrag);
  }

  _wertOeffnen(x) {
    this._w = x
      ? { datum: x.datum, wert: festText(x.wert_cent, 2, dezimaltrenner(this.sprache)), quelle: x.quelle_art ?? "schaetzung" }
      : { datum: "", wert: "", quelle: "schaetzung" };
    this._fe = {};
    this.oeffne("restwert", x);
  }

  _setze(feld, wert) {
    this._w = { ...this._w, [feld]: wert };
  }

  _wertFormular(eintrag) {
    const t = this.t;
    const w = this._w;
    const fe = this._fe;
    return html`<form class="formular" novalidate @submit=${(ev) => this._wertSpeichern(ev, eintrag)}>
      ${eingabefeld({ id: "w-datum", label: t.datum, art: "date", wert: w.datum, bei: (v) => this._setze("datum", v), pflicht: true, fehler: fe.datum })}
      ${eingabefeld({ id: "w-wert", label: t.wert, stellen: 2, modus: "decimal", wert: w.wert, bei: (v) => this._setze("wert", v), pflicht: true, einheit: "€", fehler: fe.wert })}
      ${schluesselfeld({
        id: "w-quelle",
        label: t.quelle,
        wert: w.quelle,
        bei: (v) => this._setze("quelle", v),
        optionen: QUELLEN.map((q) => ({ wert: q, text: t.quelle_art[q] })),
        leer: false,
      })}
      ${this._frage
        ? nothing
        : html`<div class="aktionen">
            ${eintrag
              ? html`<button
                  type="button"
                  class="knopf"
                  @click=${() => (this._frage = { text: t.papierkorb_frage, ja: t.wert_loeschen, tun: () => this._wertLoeschen(eintrag) })}
                >
                  ${t.wert_loeschen}
                </button>`
              : nothing}
            <button type="button" class="knopf" @click=${() => this.schliesse()}>${t.abbrechen}</button>
            <button type="submit" class="knopf haupt" ?disabled=${this._laeuft}>${t.speichern}</button>
          </div>`}
    </form>`;
  }

  async _wertSpeichern(ev, eintrag) {
    ev.preventDefault();
    const t = this.t;
    const f = this._daten.fahrzeug;
    const w = this._w;
    const fe = {};
    if (!w.datum || w.datum < f.besitz.beginn || w.datum > this.heute) fe.datum = t.datum_wert_fehler;
    const cent = betragZuCent(w.wert);
    if (cent === null) fe.wert = t.wert_fehler;
    this._fe = fe;
    if (Object.keys(fe).length) return;
    const werte = { fahrzeug_id: f.id, datum: w.datum, wert_cent: cent, quelle_art: w.quelle };
    this._laeuft = true;
    try {
      await this.api.restwertSpeichern(werte, eintrag?.id);
      this.schliesse();
      await this.neuLaden();
    } catch (err) {
      this._meldeFehler(err);
    } finally {
      this._laeuft = false;
    }
  }

  async _wertLoeschen(eintrag) {
    this._laeuft = true;
    try {
      await this.api.restwertLoeschen(eintrag.id);
      this.schliesse();
      await this.neuLaden();
    } catch (err) {
      this._frage = false;
      this._meldeFehler(err);
    } finally {
      this._laeuft = false;
    }
  }
}

if (!customElements.get("ccp-fahrzeug-detail")) customElements.define("ccp-fahrzeug-detail", FahrzeugDetail);
