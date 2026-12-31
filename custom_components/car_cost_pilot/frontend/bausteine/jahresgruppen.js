// Lange Listen nach Jahren: Gruppen, Vorauswahl, offene Jahre und der Balken je Jahr.
import { css, html } from "../vendor/lit/lit-all.min.js";
import { symbol } from "../symbole.js";

/** Zeilen je Liste bzw. je Jahr, bis „Weitere anzeigen“ gewählt wird. */
export const SEITE = 50;

/** Aufklappzustand einer Ansicht; nichts davon wird gespeichert. */
export class Jahresstand {
  constructor(sicht) {
    this._sicht = sicht;
    this.neu();
  }

  /** Anderes Fahrzeug: alles beginnt von vorn. */
  neu() {
    this._offen = new Map();
    this._zu = new Set();
    this._mehr = new Map();
  }

  /** Filter geändert: je Jahr wieder die erste Seite. */
  filterGeaendert() {
    this._mehr.clear();
  }

  /** Neuer Suchtext: alle Jahre mit Treffern sind wieder offen. */
  sucheGeaendert() {
    this._zu.clear();
    this._mehr.clear();
  }

  /**
   * Gruppen in der Reihenfolge der absteigend sortierten Einträge. Vorausgewählt ist
   * das laufende Jahr, sonst das letzte davor, sonst das früheste.
   */
  gruppen(eintraege, jahrVon, aktuell, suche) {
    const jahre = new Map();
    for (const e of eintraege) {
      const jahr = jahrVon(e);
      if (!jahre.has(jahr)) jahre.set(jahr, []);
      jahre.get(jahr).push(e);
    }
    const namen = [...jahre.keys()];
    const vorauswahl = namen.find((j) => j <= aktuell) ?? namen.at(-1);
    return [...jahre].map(([jahr, liste]) => {
      const offen = suche ? !this._zu.has(jahr) : (this._offen.get(jahr) ?? jahr === vorauswahl);
      const grenze = this._mehr.get(jahr) ?? SEITE;
      return {
        jahr,
        anzahl: liste.length,
        offen,
        sichtbar: offen ? liste.slice(0, grenze) : [],
        weitere: offen && liste.length > grenze,
        umschalten: () => {
          if (!suche) this._offen.set(jahr, !offen);
          else if (offen) this._zu.add(jahr);
          else this._zu.delete(jahr);
          this._sicht.requestUpdate();
        },
        mehr: () => {
          this._mehr.set(jahr, grenze + SEITE);
          this._sicht.requestUpdate();
        },
      };
    });
  }
}

/** Ganzer Balken ist der Knopf; sein Name ist das Jahr, die Anzahl die Beschreibung. */
export function jahresbalken(g, t) {
  const id = `jahr-${g.jahr}`;
  const anzahl = (g.anzahl === 1 ? t.jahr_eintrag : t.jahr_eintraege).replace("{n}", g.anzahl);
  return html`<button
    type="button"
    class="jahrbalken"
    aria-expanded=${String(g.offen)}
    aria-label=${g.jahr}
    aria-describedby=${id}
    @click=${g.umschalten}
  >
    ${symbol("dreieck")}<b>${g.jahr}</b><span class="leise" id=${id}>${anzahl}</span>
  </button>`;
}

export const jahresStile = css`
  .jahrbalken {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    background: var(--ccp-ton);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .jahrbalken:focus-visible {
    outline: 2px solid var(--ccp-akzent);
    outline-offset: -2px;
  }
  .jahrbalken b {
    font-size: 16px;
  }
  .jahrbalken span {
    margin-left: auto;
  }
  .jahrbalken .symbol {
    width: 14px;
    height: 14px;
  }
  .jahrbalken[aria-expanded="true"] .symbol {
    transform: rotate(90deg);
  }
  tbody tr.jahrzeile,
  tbody tr.mehrzeile {
    cursor: auto;
    background: none;
  }
  tr.jahrzeile td {
    padding: 0;
  }
  tbody:not(:last-child) tr:last-child td {
    border-bottom: 1px solid var(--ccp-rand);
  }
  .mehrzeile td {
    text-align: center;
  }
  .eintraege .jahrbalken {
    border-bottom: 1px solid var(--ccp-rand);
  }
  .eintraege > :last-child {
    border-bottom: 0;
  }
  .eintraege > .knopf {
    justify-self: center;
    margin: 8px 0;
  }
  .eintraege > .knopf:last-child {
    border-bottom: 1px solid var(--ccp-rand);
  }
`;
