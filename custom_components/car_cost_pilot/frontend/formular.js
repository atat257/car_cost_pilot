// Gemeinsame Bausteine für Eingabefelder: Beschriftung mit `for`, Steuerelement im Rahmen,
// der Fehlertext steht außerhalb der Beschriftung und wird über aria-describedby verbunden.
import { Directive, directive, html, noChange, nothing } from "./vendor/lit/lit-all.min.js";
import { ohneTrenner } from "./eingabe.js";
import { dezimaltrenner, nachText } from "./format.js";
import { aktiveSprache } from "./texte.js";

/** Ganze Zahl (Cent, Milliliter) als Text mit `stellen` Nachkommastellen. */
export function festText(n, stellen, trenner, kuerzen = false) {
  if (!Number.isInteger(n)) return "";
  const teiler = 10 ** stellen;
  const ganz = Math.trunc(n / teiler);
  let bruch = String(n % teiler).padStart(stellen, "0");
  if (kuerzen) bruch = bruch.replace(/0+$/, "");
  return bruch ? `${ganz}${trenner}${bruch}` : String(ganz);
}

/** Zahlentext mit Tausender- und Dezimalzeichen der Sprache; Unlesbares bleibt, wie es ist. */
export function gruppiert(text, stellen, sprache = aktiveSprache()) {
  const m = /^(-?)(\d+)(?:[.,](\d+))?$/.exec(ohneTrenner(text, stellen) ?? "");
  if (!m || (m[3]?.length ?? 0) > stellen) return text;
  const komma = dezimaltrenner(sprache);
  const ganz = m[2].replace(/\B(?=(\d{3})+$)/g, komma === "," ? "." : ",");
  return `${m[1]}${ganz}${m[3] ? komma + m[3] : ""}`;
}

/** Beim Verlassen fallen die getippten Trennzeichen aus dem gehaltenen Wert. */
function zahlVerlassen(feld, f) {
  const ohne = ohneTrenner(feld.value, f.stellen) ?? feld.value;
  if (ohne !== feld.value) f.bei(ohne);
  feld.value = gruppiert(ohne, f.stellen);
}

/** Zahlenfeld: ohne Cursor mit Trennzeichen, beim Bearbeiten der gehaltene Text ohne. */
const zahlwert = directive(
  class extends Directive {
    update({ element }, [text, stellen]) {
      const soll = element.matches(":focus") && !element.readOnly ? text : gruppiert(text, stellen);
      if (element.value !== soll) element.value = soll;
      return noChange;
    }

    render(text) {
      return text;
    }
  },
);

function attribute(f) {
  return {
    pflicht: f.pflicht ? "true" : nothing,
    ungueltig: f.fehler || f.ungueltig ? "true" : nothing,
    beschrieben: f.fehler ? `${f.id}-fehler` : f.hinweis ? `${f.id}-hinweis` : (f.beschrieben ?? nothing),
  };
}

function zeile(f) {
  return html`<span class="feldfuss"
    >${f.fehler
      ? html`<span class="fehlertext" id=${`${f.id}-fehler`}>${f.fehler}</span>`
      : f.hinweis
        ? html`<span class="hinweis" id=${`${f.id}-hinweis`}>${f.hinweis}</span>`
        : nothing}</span
  >`;
}

/**
 * Feld wie in der Vorlage: Beschriftung, Rahmen mit Steuerelement und Einheit, darunter eine
 * reservierte Zeile für Fehler oder Hinweis (`ohneZeile`: die Zeile steht außerhalb, `beschrieben` nennt sie).
 * Pflicht ist der Normalfall; `optional` ist der Text der Marke („(optional)“) für freiwillige Felder.
 * `ohneRahmen` stellt das Steuerelement direkt unter die Beschriftung (mehrzeilig, Mehrfachauswahl).
 */
function rahmen(f, steuer, ohneRahmen = false) {
  return html`<div class=${f.fehler ? "feld falsch" : "feld"}>
    <label for=${f.id}
      >${f.label}${f.optional ? html` <span class="leise">${f.optional}</span>` : nothing}</label
    >
    ${ohneRahmen
      ? steuer
      : html`<div class=${f.berechnet ? "eingabe berechnet" : "eingabe"}>
          ${steuer}${f.einheit ? html`<span class="einheit">${f.einheit}</span>` : nothing}
        </div>`}
    ${f.ohneZeile ? nothing : zeile(f)}
  </div>`;
}

/** Einzeiliges Eingabefeld oder, mit `zeilen`, ein mehrzeiliges. */
export function eingabefeld(f) {
  const a = attribute(f);
  if (f.zeilen) {
    return rahmen(
      f,
      html`<textarea
        id=${f.id}
        rows=${f.zeilen}
        .value=${f.wert}
        ?required=${f.pflicht}
        aria-required=${a.pflicht}
        aria-invalid=${a.ungueltig}
        aria-describedby=${a.beschrieben}
        @input=${(e) => f.bei(e.target.value)}
      ></textarea>`,
      true,
    );
  }
  return rahmen(
    f,
    html`<input
      id=${f.id}
      type=${f.art ?? "text"}
      inputmode=${f.modus ?? nothing}
      autocomplete="off"
      .value=${f.stellen === undefined ? f.wert : zahlwert(f.wert, f.stellen)}
      ?required=${f.pflicht}
      ?readonly=${f.nurLesen}
      aria-required=${a.pflicht}
      aria-invalid=${a.ungueltig}
      aria-describedby=${a.beschrieben}
      @input=${f.bei && ((e) => f.bei(e.target.value))}
      @focus=${f.stellen === undefined || f.nurLesen ? nothing : ((e) => (e.target.value = f.wert))}
      @blur=${f.stellen === undefined || f.nurLesen ? nothing : ((e) => zahlVerlassen(e.target, f))}
    />`,
  );
}

/** Auswahlfeld mit Schlüssel und Text je Option (`optionen`: `{wert, text}`); `leer` setzt eine leere erste Option. */
export function schluesselfeld(f) {
  const a = attribute(f);
  return rahmen(
    f,
    html`<select
      id=${f.id}
      ?required=${f.pflicht}
      aria-required=${a.pflicht}
      aria-invalid=${a.ungueltig}
      aria-describedby=${a.beschrieben}
      @change=${(e) => f.bei(e.target.value)}
    >
      ${f.leer === false ? nothing : html`<option value="" .selected=${f.wert === ""}></option>`}
      ${[...f.optionen]
        .sort(nachText(aktiveSprache(), (o) => o.text))
        .map((o) => html`<option value=${o.wert} .selected=${o.wert === f.wert}>${o.text}</option>`)}
    </select>`,
  );
}

/** Auswahlfeld mit einem Wert; `leer` ergibt eine leere erste Option. */
export function auswahlfeld(f) {
  const a = attribute(f);
  return rahmen(
    f,
    html`<select
      id=${f.id}
      ?required=${f.pflicht}
      aria-required=${a.pflicht}
      aria-invalid=${a.ungueltig}
      aria-describedby=${a.beschrieben}
      @change=${(e) => f.bei(e.target.value)}
    >
      <option value="" .selected=${f.wert === ""}></option>
      ${[...f.optionen].sort(nachText(aktiveSprache())).map((o) => html`<option value=${o} .selected=${o === f.wert}>${o}</option>`)}
    </select>`,
  );
}

/** Schalter mit Beschriftung. */
export function schalterfeld({ label, an, bei, gesperrt = false }) {
  return html`<label class="schalter">
    <input
      type="checkbox"
      role="switch"
      .checked=${an}
      ?disabled=${gesperrt}
      @change=${(e) => bei(e.target.checked)}
    />
    ${label}
  </label>`;
}
