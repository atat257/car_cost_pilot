// Hilfen für die Tests der Fahrzeugansichten (AP7b Teil D): erfundene Kennzahlen und Antworten.
import { besitz, fahrzeug, ruhe, suche, text } from "./hilfen.js";
import { benziner } from "./hilfen-erfassung.js";
import { adr, antwortenFuer, rahmen } from "./hilfen-ap7b.js";
import { AUSWAHL } from "./hilfen-erfassung.js";

export const ELEKTRISCH = { antrieb: "elektro", kraftstoffart: "strom", tankvolumen_ml: null, kraftstoffsorte_standard: null, akku_netto_wh: 60000 };
export const HYBRID = { antrieb: "phev", kraftstoffart: "benzin", akku_netto_wh: 12000 };

/** Anteil einer Kategorie in Cent. */
const kat = (cent) => ({ gezahlt_cent: cent, angerechnet_cent: cent });

/**
 * Vollständige Kennzahlen eines Fahrzeugs. Standard: 20.000 km gefahren, 43,26 Cent je km mit Wertverlust,
 * 13,26 ohne; Anteile: Wertverlust 6.000 €, Kraftstoff 1.500 €, Versicherung 600 €, Wartung 300 €, Einnahme 100 €.
 */
export function kennzahlen(id = "f1", extra = {}) {
  const basis = {
    fahrzeug_id: id,
    besitz_id: `b-${id}`,
    stichtag: "2026-12-14",
    beendet: false,
    zeit: { besitztage: 740, besitzmonate: [24, 2] },
    km: {
      km_beginn: 42000,
      km_aktuell: 62000,
      gefahren: 20000,
      fahrleistung_tag: 27,
      fahrleistung_monat: 820,
      fahrleistung_jahr: 9900,
      prognose_ende: null,
    },
    kosten: {
      kategorien: {
        tanken: kat(150000),
        versicherung: kat(60000),
        wartung: kat(30000),
        einnahme: kat(-10000),
      },
      wertverlust: { restwert_cent: 1900000, wertverlust_cent: 600000, schaetzung: true },
      unterhalt_cent: 240000,
      unterhalt_ohne_wertverlust_cent: 240000,
      energie_cent: 150000,
      gesamt_cent: 840000,
      gesamt_ohne_wertverlust_cent: 240000,
      offen_anzahl: 0,
      offen_summe_cent: 0,
      je_tag: { gesamt: 1135 },
      je_monat: { gesamt: 34500, gesamt_ohne_wertverlust: 12300 },
      je_jahr: { gesamt: 414000 },
      je_km: { gesamt: 43.26, gesamt_ohne_wertverlust: 13.26 },
    },
    verbrauch: {
      segmente: [],
      real_l_100km: 6.6,
      anzeige_l_100km: 6.4,
      preis_je_liter_cent: 171.4,
    },
    hinweise: [],
  };
  return { ...basis, ...extra };
}

/** Kennzahlen ohne Finanzdetails: das Feld `kosten` fehlt. */
export function ohneKosten(id = "f1", extra = {}) {
  const k = kennzahlen(id, extra);
  delete k.kosten;
  return k;
}

/** Stromwerte eines Fahrzeugs mit Stecker. */
export const stromwerte = (extra = {}) => ({
  segmente: [],
  real_kwh_100km: 19.5,
  naeherung: false,
  min_segment: null,
  max_segment: null,
  preis_je_kwh_cent: 30,
  anzeige_vorhanden: false,
  anzeige_kwh_100km: null,
  anzeige_km: null,
  vergleich_real_kwh_100km: null,
  abweichung_kwh_100km: null,
  abweichung_prozent: null,
  vergleich_naeherung: false,
  ...extra,
});

export const mischwerte = (extra = {}) => ({
  km: 1000,
  menge_ml: 25000,
  wh: 100000,
  l_100km: 2.5,
  kwh_100km: 10,
  ladestand_beruecksichtigt: true,
  ...extra,
});

/** Kennzahlen eines Elektrofahrzeugs: keine Werte zum Kraftstoff. */
export function elektroKennzahlen(strom = {}, extra = {}) {
  const verbrauch = { segmente: [], real_l_100km: null, anzeige_l_100km: null, preis_je_liter_cent: null };
  return kennzahlen("f1", { verbrauch, strom: stromwerte(strom), mix: null, ...extra });
}

/** Kennzahlen eines Plug-in-Hybrids; `mix` null, solange es kein Paar gibt. */
export function hybridKennzahlen(mix = {}, extra = {}) {
  const strom = stromwerte({ real_kwh_100km: null });
  return kennzahlen("f1", { strom, mix: mix && mischwerte(mix), ...extra });
}

/** Text ohne den Zusatz für Screenreader, Leerraum zusammengefasst. */
export const ohneZusatz = (t) => t.replace(/Näherung/g, " ").replace(/\s+/g, " ");

/** Antwort von `vergleich` aus Kennzahlen. */
export const vergleich = (liste) => ({ eintraege: liste });

export const tankungenAntwort = (zeilen) => ({ eintraege: zeilen });

/** Eine Tankung mit Zeitpunkt für Verbrauch und Kraftstoffpreis. */
export const tankungMit = (nr, tag, extra = {}) => ({
  id: `t${nr}`,
  fahrzeug_id: "f1",
  zeitpunkt: `2026-${String(Math.floor(tag / 28) + 1).padStart(2, "0")}-${String((tag % 28) + 1).padStart(2, "0")}T08:00:00`,
  km: 50000 + nr * 700,
  menge_ml: 40000,
  betrag_cent: 6900,
  voll: 1,
  ...extra,
});

export const verlaufspunkte = (n = 4) => ({
  eintraege: Array.from({ length: n }, (_, i) => ({
    datum: `2026-0${i + 1}-15`,
    gefahren: 2000 * (i + 1),
    gesamt_cent: 100000 * (i + 1),
    gesamt_ohne_wertverlust_cent: 40000 * (i + 1),
    je_km: 50 - i * 2.5,
    je_km_ohne_wertverlust: 20 - i,
  })),
});

export const jahreswerte = (anzahl = 5, extra = {}) =>
  Array.from({ length: anzahl }, (_, i) => ({
    jahr: 2026 - (anzahl - 1) + i,
    von: `${2026 - (anzahl - 1) + i}-01-01`,
    bis: `${2026 - (anzahl - 1) + i}-12-31`,
    tage: 365,
    km: 10000,
    kategorien: { tanken: kat(100000 + i * 1000), versicherung: kat(60000), wartung: kat(20000) },
    wertverlust_cent: 300000,
    unterhalt_cent: 180000,
    unterhalt_ohne_wertverlust_cent: 180000,
    energie_cent: 100000,
    gesamt_cent: 480000 + i * 1000,
    gesamt_ohne_wertverlust_cent: 180000 + i * 1000,
    je_km: 48,
    je_monat: 40000,
    je_km_ohne_wertverlust: 18,
    je_monat_ohne_wertverlust: 15000,
    liter_ml: 600000,
    real_l_100km: 6.6,
    geladen_wh: 0,
    real_kwh_100km: null,
    mix: null,
    ...extra,
  }));

export const restwert = (nr, datum, wert, quelle = "schaetzung", extra = {}) => ({
  id: `r${nr}`,
  datum,
  wert_cent: wert,
  quelle_art: quelle,
  ...extra,
});

/** Standardantworten für Kachel und Detail eines einzelnen Fahrzeugs. */
export function antwortenDetail({ k, extra = {} } = {}) {
  const kz = k ?? kennzahlen("f1");
  return {
    vergleich: vergleich([kz]),
    kennzahlen: kz,
    verlauf: verlaufspunkte(),
    kalenderjahre: { eintraege: jahreswerte() },
    restwerte: { eintraege: [] },
    tankungen: tankungenAntwort([]),
    auswahllisten: AUSWAHL,
    restwert_speichern: { id: "neu" },
    restwert_loeschen: {},
    ...extra,
  };
}

/** Öffnet nacheinander jeden Dialog „Als Tabelle“ und liefert Text und Tabelleninhalt. */
export async function tabellenDialoge(el) {
  const ergebnisse = [];
  for (const k of suche(el, "button").filter((b) => b.textContent.trim() === "Als Tabelle")) {
    k.click();
    await ruhe(6);
    const dialog = suche(el, "ccp-dialog").at(-1);
    ergebnisse.push({ inhalt: text(dialog), tabellen: suche(dialog, "table").map((t) => t.textContent).join(" ") });
    dialog.dispatchEvent(new CustomEvent("ccp-schliessen", { bubbles: true, composed: true }));
    await ruhe(6);
  }
  return ergebnisse;
}

export async function detail({ fahrzeuge = [benziner(1)], k, antworten = {}, ...rest } = {}) {
  return rahmen({
    route: adr(`fahrzeuge/${fahrzeuge[0].id}`),
    fahrzeuge,
    antworten: antwortenDetail({ k, extra: antworten }),
    ...rest,
  });
}

export async function kachel({ fahrzeuge = [benziner(1)], vergleichAntwort, antworten = {}, ...rest } = {}) {
  return rahmen({
    route: adr("fahrzeuge"),
    fahrzeuge,
    antworten: {
      vergleich: vergleichAntwort ?? vergleich(fahrzeuge.map((f) => kennzahlen(f.id))),
      ...antworten,
    },
    ...rest,
  });
}

export { antwortenFuer, benziner, besitz, fahrzeug };

/** Eine Summe der Antwort `haushalt` (Beträge in Cent). */
export const haushaltssumme = (extra = {}) => ({
  von: "2024-12-15",
  bis: "2026-12-25",
  fahrzeuge: 5,
  gesamt_cent: 3946195,
  gesamt_ohne_wertverlust_cent: 2285463,
  energie_cent: 801180,
  gefahren: 95944,
  je_monat: 162094.885712,
  je_monat_ohne_wertverlust: 93000,
  ...extra,
});

/** Antwort von `haushalt` mit einem inaktiven Fahrzeug mehr unter „alle“. */
export const haushaltAntwort = (aktive = {}, alle = {}) => ({
  aktive: aktive && haushaltssumme(aktive),
  alle:
    alle &&
    haushaltssumme({
      von: "2023-03-01",
      fahrzeuge: 6,
      gesamt_cent: 4490427,
      gesamt_ohne_wertverlust_cent: 2559695,
      energie_cent: 964412,
      gefahren: 111450,
      je_monat: 97906.4268,
      je_monat_ohne_wertverlust: 55800,
      ...alle,
    }),
});
