import { css, html, nothing } from "../vendor/lit/lit-all.min.js";
import "../bausteine/auswahlfeld.js";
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
  };

  static styles = [
    AnsichtBasis.styles,
    knoepfe,
    auswahl,
    karten,
    tabellen,
    formular,
    css`
      .kopfzeile { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
      .titel { display: flex; align-items: center; gap: 8px; }
      h1 { margin: 0; font-size: 20px; }
      .karte { margin-bottom: 12px; }
      h2 { margin: 0 0 8px; font-size: 14px; }
      .werte { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 0; }
      :host([schmal]) .werte { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      dt { font-size: 12px; color: var(--ccp-leise); }
      dd { margin: 0; font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
      dd small, .art { font-size: 12px; font-weight: 400; color: var(--ccp-leise); }
      .art { display: block; }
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
  }

  updated(geaendert) {
    const pfad = geaendert.has("unterpfad") && geaendert.get("unterpfad") !== undefined;
    const inaktiv = geaendert.has("inaktivAnzeigen") && geaendert.get("inaktivAnzeigen") !== undefined;
    if (pfad) this._daten = null;
    if (pfad || inaktiv) this.lade();
  }

  async laden() {
    const [liste, vergleich, haushalt] = await Promise.all([
      this.api.fahrzeuge(true),
      this.api.vergleich(),
      this.rechte?.finanzdetails
        ? this.api.haushalt(Boolean(this.inaktivAnzeigen)).catch(() => ({ fehler: true }))
        : null,
    ]);
    return { fahrzeuge: liste.eintraege, kennzahlen: new Map(vergleich.eintraege.map((k) => [k.fahrzeug_id, k])), haushalt };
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
      ${this.rechte?.finanzdetails
        ? umschaltgruppe({
            eintraege: [{ wert: "mit", text: t.mit_wertverlust }, { wert: "ohne", text: t.ohne_wertverlust }],
            gewaehlt: this._mit ? "mit" : "ohne",
            bei: (w) => (this._mit = w === "mit"),
            beschriftung: t.kat_wertverlust,
          })
        : nothing}
    </div>`;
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
  _haushalt(h) {
    const t = this.t;
    const s = this.sprache;
    const geld = (x) => (x === null || x === undefined ? "–" : betrag(x, s));
    const strecke = (x) => (x === null || x === undefined ? "–" : dezimal(x, 0, 0, s));
    const wert = (name, inhalt, klein) => html`<div><dt>${name}</dt><dd>${inhalt}${klein ? html` <small>${klein}</small>` : nothing}</dd></div>`;
    if (h.fehler) {
      return html`<section class="karte"><h2>${t.haushalt}</h2><p class="meldung fehler" role="alert">${t.bereich_fehler}</p></section>`;
    }
    const gesamt = this._mit ? "gesamt" : "gesamt_ohne_wertverlust";
    const aktiv = h.summe_aktiv;
    const alle = this.inaktivAnzeigen ? h.summe_alle : null;
    const n = h.fahrzeuge.filter((f) => f.aktiv).length;
    return html`<section class="karte">
      <h2>${t.haushalt}</h2>
      <dl class="werte">
        ${wert(t.kosten_im_monat, geld(aktiv.je_monat[gesamt]))}
        ${wert(t.kosten_im_jahr, geld(aktiv.je_jahr[gesamt]))}
        ${wert(t.energie_im_jahr, geld(aktiv.je_jahr.energie))}
        ${wert(t.fahrleistung, strecke(aktiv.fahrleistung_jahr), t.je_jahr_einheit)}
        ${alle
          ? html`${wert(t.bisher_gesamt, geld(this._mit ? alle.gesamt_cent : alle.gesamt_ohne_wertverlust_cent))}
              ${wert(t.bisher_gefahren, strecke(alle.gefahren), "km")}`
          : nothing}
      </dl>
      <p class="fuss">${n === 1 ? t.haushalt_fuss_eins : t.haushalt_fuss.replace("{n}", n)}</p>
    </section>`;
  }

  _zeile(f) {
    const k = this._daten.kennzahlen.get(f.id);
    const kosten = k?.kosten;
    const gesamt = this._mit ? "gesamt" : "gesamt_ohne_wertverlust";
    return {
      f,
      k,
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

  /** Nach der gewählten Spalte; fehlende Werte stehen immer am Ende, nicht berechenbare Fahrzeuge zuletzt. */
  _zeilenSortiert() {
    const { spalte, auf } = this._sortiert();
    const vergleiche = (a, b) => {
      if (!a.k !== !b.k) return a.k ? -1 : 1;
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

  _name({ f, k }, wahl) {
    return html`${k ? this._kaestchen(f, wahl) : nothing}
      <span><a href=${`${LISTE}/${f.id}`}>${f.name}</a><span class="art">${this._antrieb(f)}</span></span>`;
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
            : html`<td class="r leise" colspan=${spalten.length}>${t.noch_nicht_berechenbar}</td>`}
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
            <span class="art">${this._antrieb(z.f)}</span>
            ${z.k ? html`<span class="art">${verbrauchstext(z.k, z.f.kraftstoffart, this.sprache, true) ?? "–"}</span>` : nothing}
          </div>
          <div class="rechts">
            ${!z.k
              ? html`<span class="leise">${t.noch_nicht_berechenbar}</span>`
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
    const haushalt = this._daten.haushalt;
    return html`${this._leasingHinweis(zeilen.map((z) => z.f))}
      ${haushalt ? this._haushalt(haushalt) : nothing}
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
    const ks = fahrzeuge.map((f) => this._daten.kennzahlen.get(f.id));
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
        schlicht(t.in_besitz, ks.map((k) => besitzdauer(k.zeit.besitzmonate, s))),
        schlicht(t.km_seit_uebernahme, ks.map((k) => dez(zahlOderNull(k.km.gefahren), 0))),
        schlicht(t.zeile_fahrleistung, ks.map((k) => dez(zahlOderNull(k.km.fahrleistung_jahr), 0))),
        schlicht(t.verbrauch, ks.map((k, i) => verbrauchstext(k, fahrzeuge[i].kraftstoffart, s) ?? "–")),
      ],
    };
    if (!this.rechte?.finanzdetails) return [nutzung];

    const kosten = (feld, art) => ks.map((k) => zahlOderNull(k.kosten[feld][art]));
    const jeFahrzeug = fahrzeuge.map((f, i) => {
      const { ausgaben, einnahmen } = kostenzeilen(ks[i].kosten, f.besitz?.art, this._mit && f.besitz?.art === "kauf", t);
      return new Map([...ausgaben, ...einnahmen].map((z) => [z.schluessel, z]));
    });
    const kategorien = new Map(jeFahrzeug.flatMap((m) => [...m.values()].map((z) => [z.schluessel, z.name])));
    const kategoriezeilen = [...kategorien].map(([schluessel, name]) => {
      const werte = fahrzeuge.map((f, i) => {
        const k = ks[i];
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
      <section class="karte">
        <table class="nebeneinander">
          <thead><tr>
            ${oben ? nothing : html`<td></td>`}
            ${fahrzeuge.map((f) => html`<th scope="col">${f.name}<span class="art">${this._antrieb(f)}</span></th>`)}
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
