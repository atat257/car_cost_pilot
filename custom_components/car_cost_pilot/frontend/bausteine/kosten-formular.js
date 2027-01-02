// Formular zum Erfassen und Ändern eines Kostenpostens. Die Eingaben liegen in diesem Element,
// damit sie ein Neuladen der umgebenden Ansicht überstehen.
import { LitElement, css, html, keyed, nothing } from "../vendor/lit/lit-all.min.js";
import { auswahl, formularstile, grundstile, knoepfe } from "../stile.js";
import { symbol } from "../symbole.js";
import { texte } from "../texte.js";
import { dezimaltrenner, heute } from "../format.js";
import { betragZuCent, kilometer } from "../eingabe.js";
import { auswahlfeld, eingabefeld, festText, schalterfeld, schluesselfeld } from "../formular.js";
import "./auswahlfeld.js";
import { fahrzeugwahl, istInaktiv } from "./wahl.js";
import { KATEGORIEN, MIT_ZEITRAUM, regelPruefen, regelfelder } from "./regelfelder.js";
import { kmFrage, kmMeldung, kmRahmen, kmSprung } from "./kilometer.js";

const EINNAHME = ["einnahme", "einnahme_energie"];
const MAX_POSITIONEN = 100;
const VORSCHLAGSFELDER = ["durchgefuehrt_von", "material"];
const TEXTFELDER = ["durchgefuehrt_von", "bemerkung"];
const IN_DETAILS = ["leistung_von", "leistung_bis", ...TEXTFELDER];

function ereignis(name, detail) {
  return new CustomEvent(name, { detail, bubbles: true, composed: true });
}

const nz = (n) => (n === 0 ? 0 : n);

/** Betrag mit optionalem Minuszeichen in Cent, sonst null. */
function vorzeichenCent(text) {
  const t = text.trim();
  const minus = t.startsWith("-");
  const c = betragZuCent(minus ? t.slice(1).trim() : t);
  if (c === null) return null;
  return minus ? -c : c;
}

function betragText(cent, sprache) {
  return `${cent < 0 ? "-" : ""}${festText(Math.abs(cent), 2, dezimaltrenner(sprache))}`;
}

function gueltigesDatum(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

export class KostenFormular extends LitElement {
  static properties = {
    api: { attribute: false },
    sprache: {},
    fahrzeuge: { attribute: false },
    auswahl: { attribute: false },
    zeitzone: {},
    rechte: { attribute: false },
    benutzer: {},
    schmal: { type: Boolean, reflect: true },
    eintrag: { attribute: false },
    fahrzeugId: { attribute: false },
    _vorschlaege: { state: true },
    _zeitraumHinweis: { state: true },
    _w: { state: true },
    _fehler: { state: true },
    _offen: { state: true },
    _laeuft: { state: true },
    _rueckfrage: { state: true },
    _meldung: { state: true },
    _info: { state: true },
  };

  static styles = [
    grundstile,
    knoepfe,
    formularstile,
    auswahl,
    css`
      .aktionen {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 12px;
        align-items: center;
      }
      .aktionen {
        margin-top: 16px;
        justify-content: flex-end;
      }
      .inhalt {
        display: flex;
        flex-direction: column;
        gap: 12px;
        margin-top: 8px;
      }
      .position {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px 12px;
        border: 1px solid var(--ccp-rand);
        border-radius: 8px;
        background: var(--ccp-ton);
      }
      .kopf {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-weight: 600;
      }
      .zeile {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
        gap: 8px;
        align-items: start;
      }
      :host([schmal]) .zeile {
        grid-template-columns: minmax(0, 1fr);
      }
      .hinzu {
        align-self: flex-start;
      }
    `,
  ];

  constructor() {
    super();
    this._w = null;
    this._fehler = {};
    this._offen = false;
    this._laeuft = false;
    this._meldung = null;
    this._unklar = false;
    this._eid = null;
    this._anfang = null;
    this._vorschlaege = { durchgefuehrt_von: [], material: [] };
    this._geladen = {};
    this._zeitraumHinweis = false;
    this._info = {};
  }

  get t() {
    return texte(this.sprache);
  }

  /** Wurde seit dem Öffnen etwas geändert? */
  get geaendert() {
    return JSON.stringify(this._w) !== this._anfang;
  }

  /** Kategorien mit Namen aus den Auswahllisten; inaktive nur, wenn sie gewählt sind. */
  _kategorien() {
    const t = this.t;
    const liste = this.auswahl.kategorien;
    return KATEGORIEN.map((k) => ({ wert: k, text: liste.find((x) => x.schluessel === k)?.name ?? t.kat[k] })).filter(
      (o) => this._w.kategorie === o.wert || liste.find((x) => x.schluessel === o.wert)?.aktiv !== false,
    );
  }

  _leer(fid) {
    return {
      fid,
      datum: heute(this.zeitzone),
      kategorie: "",
      unterart: "",
      bezeichnung: "",
      betrag: "",
      art: "ausgabe",
      pos: [],
      km: "",
      zeitraum: false,
      leistung_von: "",
      leistung_bis: "",
      durchgefuehrt_von: "",
      bemerkung: "",
      material: "",
      wiederholen: false,
      rhythmus: "12",
      monate: "",
      faelligkeitstag: "1",
      erste: null,
      ende: "",
      modus: "automatisch",
    };
  }

  _ausEintrag(e) {
    const einnahme = typeof e.betrag_cent === "number" && e.betrag_cent < 0;
    const anzeige = (c) => betragText(einnahme ? nz(-c) : c, this.sprache);
    return {
      ...this._leer(e.fahrzeug_id),
      fid: e.fahrzeug_id,
      datum: e.datum,
      kategorie: e.kategorie ?? "",
      unterart: e.unterart ?? "",
      bezeichnung: e.bezeichnung ?? "",
      betrag: Number.isInteger(e.betrag_cent) ? festText(Math.abs(e.betrag_cent), 2, dezimaltrenner(this.sprache)) : "",
      art: einnahme ? "einnahme" : "ausgabe",
      pos: (e.positionen ?? []).map((p) => ({
        bezeichnung: p.bezeichnung ?? "",
        betrag: anzeige(p.betrag_cent),
        material: p.material ?? "",
      })),
      km: e.km == null ? "" : String(e.km),
      zeitraum: !!(e.leistung_von || e.leistung_bis),
      leistung_von: e.leistung_von ?? "",
      leistung_bis: e.leistung_bis ?? "",
      durchgefuehrt_von: e.durchgefuehrt_von ?? "",
      bemerkung: e.bemerkung ?? "",
      material: e.material ?? "",
    };
  }

  updated(geaendert) {
    if (geaendert.has("_laeuft")) this.dispatchEvent(new CustomEvent("laeuft", { detail: this._laeuft, bubbles: true, composed: true }));
    this._ladeVorschlaege();
  }

  /** Je Feld ein Befehl; das Material gehört zum gewählten Fahrzeug und wird mit ihm neu geladen. */
  _ladeVorschlaege() {
    for (const feld of VORSCHLAGSFELDER) {
      const fid = feld === "material" ? this._w.fid : null;
      if (fid === "" || this._geladen[feld] === fid) continue;
      this._geladen[feld] = fid;
      this._hole(feld, fid);
    }
  }

  async _hole(feld, fid) {
    let werte = [];
    try {
      werte = (await this.api.kostenpostenVorschlaege(feld, fid)).werte;
    } catch {
      // Ohne Vorschläge bleibt das Feld ein gewöhnliches Textfeld.
    }
    if (this._geladen[feld] === fid) this._vorschlaege = { ...this._vorschlaege, [feld]: werte };
  }

  willUpdate() {
    const eid = this.eintrag?.id ?? null;
    if (this._w === null || eid !== this._eid) {
      this._eid = eid;
      const liste = this.fahrzeuge;
      const vorwahl = liste.length === 1 ? liste[0].id : (liste.find((x) => x.id === this.fahrzeugId)?.id ?? "");
      this._w = this.eintrag ? this._ausEintrag(this.eintrag) : this._leer(vorwahl);
      this._zeitraumHinweis = false;
      this._fehler = {};
      this._meldung = null;
      this._unklar = false;
      this._anfang = JSON.stringify(this._w);
      const w = this._w;
      this._offen = !!this.eintrag && (w.pos.length > 0 || !!w.material || IN_DETAILS.some((k) => !!w[k]));
    }
  }

  _setze(name, wert) {
    this._w = { ...this._w, [name]: wert };
    if (this._fehler[name]) {
      const rest = { ...this._fehler };
      delete rest[name];
      this._fehler = rest;
    }
  }

  _setzeKategorie(kategorie) {
    const liste = this._unterarten({ kategorie });
    const unterart = liste.includes(this._w.unterart) ? this._w.unterart : "";
    this._setze("kategorie", kategorie);
    this._w = { ...this._w, unterart, art: EINNAHME.includes(kategorie) ? "einnahme" : this._w.art };
    const ohne = !MIT_ZEITRAUM.includes(kategorie);
    this._zeitraumHinweis = ohne && !!(this._w.leistung_von || this._w.leistung_bis);
    // Beim neuen wiederholten Posten bleibt die Wahl des Schalters über den Kategoriewechsel erhalten.
    const zeitraum = this._w.wiederholen && !this.eintrag && this._w.zeitraum;
    if (ohne) this._w = { ...this._w, zeitraum, leistung_von: "", leistung_bis: "" };
    if (this._fehler.unterart) this._setze("unterart", unterart);
  }

  _setzePosition(i, name, wert) {
    this._w = { ...this._w, pos: this._w.pos.map((p, k) => (k === i ? { ...p, [name]: wert } : p)) };
    const schluessel = { bezeichnung: `pb${i}`, betrag: `pc${i}` }[name];
    if (this._fehler[schluessel]) {
      const rest = { ...this._fehler };
      delete rest[schluessel];
      this._fehler = rest;
    }
  }

  _wiederholen(an) {
    const tag = /-(\d\d)$/.exec(this._w.datum)?.[1];
    this._w = { ...this._w, wiederholen: an, faelligkeitstag: an && tag ? String(Number(tag)) : this._w.faelligkeitstag };
    // Nur beim neuen Posten vorbelegt; beim vorhandenen bleibt, was gespeichert ist.
    if (!this.eintrag) this._w = { ...this._w, zeitraum: an || !!(this._w.leistung_von || this._w.leistung_bis) };
  }

  /** Außer bei den verteilbaren Kategorien auch, solange der Posten selbst einen Zeitraum hat. */
  _mitSchalter(w) {
    const e = this.eintrag;
    return MIT_ZEITRAUM.includes(w.kategorie) || (!!(e?.leistung_von || e?.leistung_bis) && w.kategorie === e.kategorie);
  }

  /** Erster Termin nach heute: Monat des Postens plus ganze Vielfache des Rhythmus, am Fälligkeitstag. */
  _naechste(w) {
    const n = kilometer(w.rhythmus === "andere" ? w.monate.trim() : w.rhythmus);
    if (!(n > 0) || !gueltigesDatum(w.datum)) return "";
    const [j, m] = w.datum.split("-").map(Number);
    const t = kilometer(w.faelligkeitstag.trim());
    if (!(t >= 1 && t <= 31)) return "";
    for (let k = 1; ; k += 1) {
      const letzter = new Date(Date.UTC(j, m - 1 + k * n + 1, 0)).getUTCDate();
      const termin = new Date(Date.UTC(j, m - 1 + k * n, Math.min(t, letzter)));
      // Jenseits des Jahres 9999 (oder ungültig) gibt es keinen Vorschlag.
      if (!(termin.getUTCFullYear() <= 9999)) return "";
      const tag = termin.toISOString().slice(0, 10);
      if (tag > heute(this.zeitzone)) return tag;
    }
  }

  _fahrzeug(w) {
    return this.fahrzeuge.find((f) => f.id === w.fid);
  }

  _pflicht(w) {
    const pf = this._fahrzeug(w)?.pflichtfelder;
    const s = new Set(pf?.kostenposten ?? []);
    if (w.kategorie === "wartung" && (pf?.wartung?.includes("km") ?? true)) s.add("km");
    return s;
  }

  _unterarten(w) {
    return this.auswahl?.unterarten?.[w.kategorie] ?? [];
  }

  /** Prüft die Eingaben; liefert Fehlerschlüssel je Feld und die gültigen Werte. */
  _pruefe(w) {
    const pflicht = this._pflicht(w);
    const fehler = {};
    const werte = {};

    if (!this.eintrag) {
      if (!w.fid) fehler.fid = "fehler_fahrzeug";
      else werte.fahrzeug_id = w.fid;
    }
    if (!gueltigesDatum(w.datum)) fehler.datum = w.datum === "" ? "fehler_pflicht" : "fehler_datum";
    else werte.datum = w.datum;

    if (!w.kategorie) fehler.kategorie = "fehler_pflicht";
    else werte.kategorie = w.kategorie;

    if (w.unterart === "") {
      if (pflicht.has("unterart") && this._unterarten(w).length) fehler.unterart = "fehler_pflicht";
      werte.unterart = null;
    } else werte.unterart = w.unterart;

    const bez = w.bezeichnung.trim();
    if (bez === "") fehler.bezeichnung = "fehler_pflicht";
    else werte.bezeichnung = bez;

    const vz = w.art === "einnahme" ? -1 : 1;
    if (w.pos.length) {
      let summe = 0;
      const positionen = [];
      w.pos.forEach((p, i) => {
        const pb = p.bezeichnung.trim();
        if (pb === "") fehler[`pb${i}`] = "fehler_pflicht";
        const c = vorzeichenCent(p.betrag);
        if (c === null) fehler[`pc${i}`] = p.betrag.trim() === "" ? "fehler_pflicht" : "fehler_betrag";
        else summe += c;
        const material = p.material.trim();
        positionen.push({ bezeichnung: pb, betrag_cent: c === null ? 0 : nz(vz * c), ...(material && { material }) });
      });
      if (Math.abs(summe) > 99999999) fehler.betrag = "fehler_betrag";
      werte.betrag_cent = nz(vz * summe);
      werte.positionen = positionen;
    } else {
      const c = betragZuCent(w.betrag.trim());
      if (c === null) fehler.betrag = w.betrag.trim() === "" ? "fehler_pflicht" : "fehler_betrag";
      else werte.betrag_cent = nz(vz * c);
      werte.positionen = null;
    }

    const km = w.km.trim();
    if (km === "") {
      if (pflicht.has("km")) fehler.km = "fehler_pflicht";
      werte.km = null;
    } else if (kilometer(km) === null) fehler.km = "fehler_km";
    else werte.km = kilometer(km);

    const von = w.zeitraum ? w.leistung_von : "";
    const bis = w.zeitraum ? w.leistung_bis : "";
    if (von === "" && bis === "") {
      werte.leistung_von = null;
      werte.leistung_bis = null;
    } else if (!gueltigesDatum(von) || !gueltigesDatum(bis)) {
      if (!gueltigesDatum(von)) fehler.leistung_von = "fehler_zeitraum";
      if (!gueltigesDatum(bis)) fehler.leistung_bis = "fehler_zeitraum";
    } else if (bis < von) fehler.leistung_bis = "fehler_zeitraum";
    else {
      werte.leistung_von = von;
      werte.leistung_bis = bis;
    }

    for (const k of TEXTFELDER) {
      const v = w[k].trim();
      if (v === "") {
        if (pflicht.has(k)) fehler[k] = "fehler_pflicht";
        werte[k] = null;
      } else werte[k] = v;
    }
    // Material am ganzen Beleg gibt es nur am vorhandenen Posten; unverändert bleibt es zeichengenau.
    const beleg = this.eintrag?.material;
    if (beleg) werte.material = w.material === beleg ? beleg : w.material.trim() || null;

    return { fehler, werte };
  }

  _erste(w) {
    return w.erste ?? (this.eintrag ? this._naechste(w) : w.datum);
  }

  /**
   * Beim Anlegen wird aus den Eingaben nur eine Regel: Datum und Betrag sind Start und erster Betrag.
   * Beim Bearbeiten bleibt der Posten; `werte` sind dann seine geänderten Angaben.
   */
  _pruefeRegel(w) {
    const eingaben = this.eintrag ? w : { ...w, pos: [], km: "", zeitraum: false, durchgefuehrt_von: "" };
    const { fehler, werte } = this._pruefe(eingaben);
    if (!this.eintrag) for (const k of ["km", "durchgefuehrt_von", "bemerkung"]) delete fehler[k];
    const start = this._erste(w);
    if (!gueltigesDatum(start)) fehler.erste = start === "" ? "fehler_pflicht" : "fehler_datum";
    else if (this.eintrag && start <= w.datum) fehler.erste = "fehler_nach_datum";
    const takt = regelPruefen(w, start, this.t);
    for (const k of Object.keys(takt.fehler)) fehler[k] = takt.fehler[k];
    const regel = {
      fahrzeug_id: werte.fahrzeug_id,
      kategorie: werte.kategorie,
      unterart: werte.unterart,
      bezeichnung: werte.bezeichnung,
      betraege: [{ ab: start, betrag_cent: werte.betrag_cent }],
      intervall_monate: takt.monate,
      faelligkeitstag: takt.tag,
      start,
      ende: w.ende || null,
      modus: w.modus,
      leistungszeitraum: this._mitSchalter(w) && w.zeitraum ? 1 : 0,
    };
    for (const k of Object.keys(regel)) if (regel[k] == null) delete regel[k];
    return { fehler, werte, regel };
  }

  /** Nur geänderte Felder gegenüber dem bearbeiteten Eintrag. */
  _unterschied(werte) {
    const e = this.eintrag;
    const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const diff = {};
    for (const [k, v] of Object.entries(werte)) {
      if (k === "positionen") {
        const alt = e.positionen
          ? e.positionen.map((p) => ({
              bezeichnung: p.bezeichnung,
              betrag_cent: p.betrag_cent,
              ...(p.material && { material: p.material }),
            }))
          : null;
        if (!gleich(alt, v)) diff[k] = v;
      } else if (!gleich(e[k], v)) diff[k] = v;
    }
    return diff;
  }

  _sichtbar(name, pflicht) {
    if (/^p[bcm]\d+$/.test(name)) return false;
    return !IN_DETAILS.includes(name) || pflicht.has(name);
  }

  async _speichern() {
    if (this._laeuft) return;
    this._laeuft = true;
    try {
      const wiederholen = this._w.wiederholen;
      const { fehler, werte, regel } = wiederholen ? this._pruefeRegel(this._w) : this._pruefe(this._w);
      this._fehler = fehler;
      this._meldung = null;
      if (Object.keys(fehler).length) {
        const pflicht = this._pflicht(this._w);
        if (Object.keys(fehler).some((k) => !this._sichtbar(k, pflicht))) this._offen = true;
        await this._fokusAufFehler();
        return;
      }
      if (!wiederholen && (await this._fragtNach(werte))) return;
      if (wiederholen) {
        const { gebucht } = this.eintrag
          ? await this.api.kostenpostenSpeichern(this._unterschied(werte), this.eintrag.id, regel)
          : await this.api.befehl("regel_speichern", { werte: regel });
        const text = this.t.regel_angelegt.replace("{n}", gebucht);
        this.dispatchEvent(ereignis("ccp-gespeichert", { text, geaendert: !!this.eintrag }));
        return;
      }
      if (this.eintrag) {
        const diff = this._unterschied(werte);
        if (Object.keys(diff).length === 0) {
          this.dispatchEvent(ereignis("ccp-geschlossen"));
          return;
        }
        await this.api.kostenpostenSpeichern(diff, this.eintrag.id);
        this.dispatchEvent(ereignis("ccp-gespeichert", { geaendert: true }));
        return;
      }
      const voll = { ...werte };
      for (const [k, v] of Object.entries(voll)) {
        if (v === null) delete voll[k];
      }
      if (this._unklar && (await this._schonGespeichert(voll))) {
        this._unklar = false;
        this.dispatchEvent(ereignis("ccp-gespeichert", {}));
        return;
      }
      await this.api.kostenpostenSpeichern(voll);
      this._unklar = false;
      this.dispatchEvent(ereignis("ccp-gespeichert", {}));
    } catch (err) {
      if (err?.text?.includes("km_folge")) await this._kmAblehnung();
      else this._fehlerBehandeln(err);
    } finally {
      this._laeuft = false;
    }
  }

  async _fokusAufFehler() {
    await this.updateComplete;
    const ziel = this.renderRoot.querySelector('[aria-invalid="true"]');
    (ziel?.shadowRoot?.querySelector("input") ?? ziel)?.focus();
  }

  _kmAnfrage() {
    const w = this._w;
    return {
      fahrzeug_id: w.fid,
      zeit: w.datum,
      ...(this.eintrag && { tabelle: "kostenposten", eintrag_id: this.eintrag.id }),
    };
  }

  /** Fragt vor dem Speichern nach, wenn ein neuer oder geänderter Kilometerstand einen Sprung bedeutet. */
  async _fragtNach({ km }) {
    const w = this._w;
    this._rahmen = null;
    this._rueckfrage = null;
    const neu = !this.eintrag || km !== this.eintrag.km || w.datum !== this.eintrag.datum;
    if (km == null || !neu || km === this._trotz) return false;
    this._rahmen = await kmRahmen(this.api, this._kmAnfrage());
    const satz = kmSprung(this._rahmen, km, w.datum, this.sprache);
    if (satz) this._rueckfrage = { satz, stand: `${w.km}|${w.datum}`, km };
    return !!satz;
  }

  _frageHtml() {
    const f = this._rueckfrage;
    if (!f || f.stand !== `${this._w.km}|${this._w.datum}`) return nothing;
    const trotzdem = () => {
      this._trotz = f.km;
      this._speichern();
    };
    return kmFrage(f.satz, this.sprache, trotzdem, () => (this._rueckfrage = null));
  }

  async _kmAblehnung() {
    const km = kilometer(this._w.km.trim());
    this._fehler = { km: await kmMeldung(this.api, this._kmAnfrage(), km, this.sprache, this._rahmen) };
    await this._fokusAufFehler();
  }

  /** Nach unklarem Ausgang: prüft, ob der Eintrag inzwischen gespeichert ist. */
  async _schonGespeichert(voll) {
    let liste;
    try {
      liste = await this.api.kostenposten(voll.fahrzeug_id);
    } catch {
      return false;
    }
    return liste.eintraege.some(
      (e) =>
        e.erstellt_von === this.benutzer &&
        e.datum === voll.datum &&
        e.kategorie === voll.kategorie &&
        e.bezeichnung === voll.bezeichnung &&
        e.betrag_cent === voll.betrag_cent,
    );
  }

  _fehlerBehandeln(err) {
    const code = err?.code;
    if (code === "verbindung") {
      this._unklar = true;
      this._meldung = { art: "alert", text: this.t.unklar_kosten };
    } else {
      let text = err?.text ?? this.t.fehler_intern;
      if (err?.text?.includes("regel_start")) text = this.t.fehler_nach_datum;
      else if (err?.text?.includes("regel_vorhanden")) text = this.t.regel_gebunden;
      this._meldung = { art: "alert", text };
    }
    if (code === "unauthorized") this.dispatchEvent(ereignis("ccp-unauthorized"));
    if (this.eintrag && (code === "unauthorized" || code === "not_found")) {
      this.dispatchEvent(ereignis("ccp-neuladen", { text: this._meldung.text }));
    }
  }

  /** Öffentlich für die Fußzeile des Dialogs. */
  speichere() {
    return this._speichern();
  }

  async _positionNeu() {
    const i = this._w.pos.length;
    if (i >= MAX_POSITIONEN) return;
    this._w = { ...this._w, pos: [...this._w.pos, { bezeichnung: "", betrag: "", material: "" }] };
    await this.updateComplete;
    this.renderRoot.querySelector(`#pos${i}-bezeichnung`).focus();
  }

  _positionWeg(i) {
    this._w = { ...this._w, pos: this._w.pos.filter((_p, k) => k !== i) };
    const rest = {};
    for (const [k, v] of Object.entries(this._fehler)) if (!/^p[bc]\d+$/.test(k)) rest[k] = v;
    this._fehler = rest;
  }

  _fahrzeugwahl(t) {
    const tag = heute(this.zeitzone);
    return html`<div class="feld ganz" tabindex="-1" aria-invalid=${this._fehler.fid ? "true" : nothing}>
      ${fahrzeugwahl({
        fahrzeuge: this.fahrzeuge.filter((f) => f.id === this._w.fid || !istInaktiv(f, tag)),
        gewaehlt: this._w.fid,
        bei: (id) => this._setze("fid", id),
        t,
        heute: tag,
        sprache: this.sprache,
      })}
      ${this._fehler.fid ? html`<span class="fehlertext">${t[this._fehler.fid]}</span>` : nothing}
    </div>`;
  }

  render() {
    const t = this.t;
    const w = this._w;
    const f = this._fehler;
    // Die Kilometermeldung ist ein fertiger Satz, alle übrigen Fehler sind Textschlüssel.
    const fehlertext = (name) => (f[name] ? (t[f[name]] ?? f[name]) : "");
    const erste = this._erste(w);
    const sofort = this.eintrag && erste && erste <= heute(this.zeitzone);
    const pflicht = this._pflicht(w);
    const unterarten = [...this._unterarten(w)];
    if (w.unterart && !unterarten.includes(w.unterart)) unterarten.push(w.unterart);
    const nurRegel = w.wiederholen && !this.eintrag;
    const mitPositionen = w.pos.length > 0 && !nurRegel;
    let summe = 0;
    for (const p of w.pos) summe += vorzeichenCent(p.betrag) ?? 0;

    const kmFeld = () =>
      html`${eingabefeld({
        id: "km",
        stellen: 0,
        label: t.kilometerstand,
        wert: w.km,
        modus: "numeric",
        pflicht: pflicht.has("km"),
        einheit: "km",
        fehler: fehlertext("km"),
        bei: (v) => this._setze("km", v),
      })}${this._frageHtml()}`;
    const mitSchalter = this._mitSchalter(w);
    const zeitraum = () => html`<div class="zeile">${eingabefeld({
        id: "leistung_von",
        label: t.von,
        art: "date",
        wert: w.leistung_von,
        fehler: fehlertext("leistung_von"),
        bei: (v) => this._setze("leistung_von", v),
      })}
      ${eingabefeld({
        id: "leistung_bis",
        label: t.bis,
        art: "date",
        wert: w.leistung_bis,
        fehler: fehlertext("leistung_bis"),
        bei: (v) => this._setze("leistung_bis", v),
      })}</div>`;
    // Ein Schalter für Posten und Regel; die neue Regel braucht kein Von und Bis.
    const zeitraumTeil = () =>
      mitSchalter
        ? html`${schalterfeld({ label: t.zeitraum_schalter, an: w.zeitraum, bei: (v) => this._setze("zeitraum", v) })}
          ${w.zeitraum && !nurRegel ? zeitraum() : nothing}`
        : nothing;
    const textFeld = (k) =>
      VORSCHLAGSFELDER.includes(k)
        ? html`<ccp-auswahlfeld
            art="frei"
            .sprache=${this.sprache}
            .beschriftung=${t[k]}
            .wert=${w[k]}
            .eintraege=${this._vorschlaege[k].map((x) => ({ schluessel: x, text: x }))}
            .fehlertext=${fehlertext(k)}
            .pflicht=${pflicht.has(k)}
            .optional=${pflicht.has(k) ? "" : t.optional}
            aria-invalid=${f[k] ? "true" : nothing}
            @input=${(e) => this._setze(k, e.composedPath()[0].value)}
            @ccp-geaendert=${(e) => this._setze(k, e.detail.wert)}
          ></ccp-auswahlfeld>`
        : eingabefeld({
            id: k,
            label: t[k],
            wert: w[k],
            zeilen: 3,
            pflicht: pflicht.has(k),
            fehler: fehlertext(k),
            bei: (v) => this._setze(k, v),
          });
    const draussen = (k) => pflicht.has(k);
    const materialPosition = (p, i) => html`<ccp-auswahlfeld
      art="frei"
      .sprache=${this.sprache}
      .beschriftung=${t.material_position}
      .wert=${p.material}
      .eintraege=${this._vorschlaege.material.map((x) => ({ schluessel: x, text: x }))}
      .teile=${true}
      .hinweis=${t.material_hinweis}
      .optional=${t.optional}
      @input=${(e) => this._setzePosition(i, "material", e.composedPath()[0].value)}
      @ccp-geaendert=${(e) => this._setzePosition(i, "material", e.detail.wert)}
    ></ccp-auswahlfeld>`;
    const position = (p, i) => {
      const name = t.position_nr.replace("{nr}", i + 1);
      return html`<div class="position" role="group" aria-label=${name}>
        <div class="kopf">
          <span>${name}</span>
          <button
            type="button"
            class="knopf"
            aria-label=${t.position_entfernen_nr.replace("{nr}", i + 1)}
            @click=${() => this._positionWeg(i)}
          >
            ${t.entfernen}
          </button>
        </div>
        <div class="zeile">
          ${eingabefeld({
            id: `pos${i}-bezeichnung`,
            label: t.bezeichnung,
            wert: p.bezeichnung,
            pflicht: true,
            fehler: fehlertext(`pb${i}`),
            bei: (v) => this._setzePosition(i, "bezeichnung", v),
          })}
          ${eingabefeld({
            id: `pos${i}-betrag`,
            stellen: 2,
            label: t.betrag,
            wert: p.betrag,
            modus: "text",
            einheit: "€",
            pflicht: true,
            fehler: fehlertext(`pc${i}`),
            bei: (v) => this._setzePosition(i, "betrag", v),
          })}
        </div>
        ${materialPosition(p, i)}
      </div>`;
    };

    return html`<form class="formular" novalidate @submit=${(e) => e.preventDefault()}>
      ${this.eintrag ? nothing : this._fahrzeugwahl(t)}
      ${eingabefeld({
        id: "datum",
        label: t.datum,
        art: "date",
        wert: w.datum,
        pflicht: true,
        fehler: fehlertext("datum"),
        bei: (v) => this._setze("datum", v),
      })}
      <div class=${this.schmal ? "ganz" : ""}>
        ${schluesselfeld({
          id: "kategorie",
          label: t.kategorie,
          wert: w.kategorie,
          optionen: this._kategorien(),
          pflicht: true,
          fehler: fehlertext("kategorie"),
          bei: (v) => this._setzeKategorie(v),
        })}
      </div>
      ${this._zeitraumHinweis ? html`<p class="hinweis ganz" role="status">${t.hinweis_zeitraum_entfernt}</p>` : nothing}
      ${unterarten.length
        ? keyed(
            w.kategorie,
            auswahlfeld({
              id: "unterart",
              label: t.unterart,
              wert: w.unterart,
              optionen: unterarten,
              pflicht: pflicht.has("unterart"),
              fehler: fehlertext("unterart"),
              bei: (v) => this._setze("unterart", v),
            }),
          )
        : nothing}
      ${eingabefeld({
        id: "bezeichnung",
        label: t.bezeichnung,
        wert: w.bezeichnung,
        pflicht: true,
        fehler: fehlertext("bezeichnung"),
        bei: (v) => this._setze("bezeichnung", v),
      })}
      ${mitPositionen
        ? nothing
        : eingabefeld({
            id: "betrag",
            stellen: 2,
            label: t.betrag,
            wert: w.betrag,
            modus: "decimal",
            einheit: "€",
            pflicht: true,
            fehler: fehlertext("betrag"),
            bei: (v) => this._setze("betrag", v),
          })}
      ${schluesselfeld({
        id: "art",
        label: t.art_betrag,
        wert: w.art,
        leer: false,
        optionen: [
          { wert: "ausgabe", text: t.art_ausgabe },
          { wert: "einnahme", text: t.art_einnahme },
        ],
        bei: (v) => this._setze("art", v),
      })}
      ${this.rechte?.verwalten && !this.eintrag?.regel_id
        ? html`<div class="schalterzelle ganz">
            ${schalterfeld({ label: t.wiederholen, an: w.wiederholen, bei: (v) => this._wiederholen(v) })}
          </div>`
        : nothing}
      ${this.rechte?.verwalten && this.eintrag?.regel_id ? html`<p class="hinweis ganz">${t.regel_gebunden}</p>` : nothing}
      ${w.wiederholen
        ? regelfelder({
            w,
            f: Object.fromEntries(["rhythmus", "monate", "faelligkeitstag", "ende", "modus"].map((k) => [k, f[k]])),
            t,
            sprache: this.sprache,
            bei: (k, v) => this._setze(k, v),
            info: this._info,
            umschalten: (k) => (this._info = { ...this._info, [k]: !this._info[k] }),
            start: eingabefeld({
              id: "erste",
              label: this.eintrag ? t.naechste_faelligkeit : t.erste_faelligkeit,
              art: "date",
              wert: erste,
              hinweis: !this.eintrag
                ? undefined
                : sofort
                  ? html`${t.naechste_hinweis}<br /><span role="status">${t.faellig_sofort}</span>`
                  : t.naechste_hinweis,
              pflicht: true,
              fehler: fehlertext("erste"),
              bei: (v) => this._setze("erste", v),
            }),
          })
        : nothing}
      ${w.wiederholen && mitSchalter ? html`<div class="inhalt ganz">${zeitraumTeil()}</div>` : nothing}
      ${nurRegel ? nothing : html`${kmFeld()} ${TEXTFELDER.filter(draussen).map(textFeld)}`}
      <details ?hidden=${nurRegel} class="ganz" ?open=${this._offen} @toggle=${(e) => (this._offen = e.target.open)}>
        <summary>${symbol("winkel")}${t.bereich_kosten}</summary>
        <div class="inhalt">
          ${w.pos.map(position)}
          <button
            type="button"
            class="knopf hinzu"
            ?disabled=${w.pos.length >= MAX_POSITIONEN}
            @click=${() => this._positionNeu()}
          >
            ${t.position_hinzu}
          </button>
          ${mitPositionen
            ? eingabefeld({
                id: "betrag",
                stellen: 2,
                label: t.summe_positionen,
                wert: betragText(summe, this.sprache),
                nurLesen: true,
                berechnet: true,
                fehler: fehlertext("betrag"),
                einheit: "€",
                bei: () => {},
              })
            : nothing}
          ${this.eintrag?.material
            ? eingabefeld({
                id: "material",
                label: t.material_beleg,
                wert: w.material,
                zeilen: 3,
                fehler: fehlertext("material"),
                bei: (v) => this._setze("material", v),
              })
            : nothing}
          ${w.wiederholen ? nothing : zeitraumTeil()}
          ${TEXTFELDER.filter((k) => !draussen(k)).map(textFeld)}
        </div>
      </details>
      ${this._meldung
        ? html`<p class="meldung" role="alert">${this._meldung.text}</p>`
        : nothing}
    </form>`;
  }
}

if (!customElements.get("ccp-kosten-formular")) customElements.define("ccp-kosten-formular", KostenFormular);
