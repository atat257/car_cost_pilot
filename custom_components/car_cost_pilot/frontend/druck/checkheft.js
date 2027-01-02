// Druckansicht des Checkhefts: eigenes Dokument in einem unsichtbaren Rahmen, ohne die Oberfläche von Home Assistant.
import { html, nothing, render } from "../vendor/lit/lit-all.min.js";
import { betrag, datum, zahl } from "../format.js";
import { texte } from "../texte.js";

const DRUCKSTILE = `
:root { --ccp-druck-schrift: #000; --ccp-druck-grund: #fff; --ccp-druck-grau: #555; --ccp-druck-rahmen: #999; --ccp-druck-linie: #bbb; }
@page { size: A4; margin: 16mm 14mm 18mm;
  @bottom-right { content: counter(page) " / " counter(pages); font: 9pt sans-serif; color: var(--ccp-druck-grau, #555); } }
* { box-sizing: border-box; }
body { margin: 0; font: 10pt/1.4 "Segoe UI", Roboto, Arial, sans-serif; color: var(--ccp-druck-schrift); background: var(--ccp-druck-grund); }
h1 { margin: 0; font-size: 18pt; }
.unter { margin: 2pt 0 10pt; color: var(--ccp-druck-grau); }
dl { display: grid; grid-template-columns: repeat(4, auto); gap: 4pt 14pt; margin: 0 0 14pt; padding: 8pt 0; border: solid var(--ccp-druck-rahmen); border-width: 0.5pt 0; }
dt { color: var(--ccp-druck-grau); font-size: 8pt; }
dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th { text-align: left; font-size: 8pt; color: var(--ccp-druck-grau); padding: 0 6pt 4pt 0; border-bottom: 1pt solid var(--ccp-druck-schrift); }
td { padding: 6pt 6pt 6pt 0; border-bottom: 0.5pt solid var(--ccp-druck-linie); vertical-align: top; overflow-wrap: break-word; }
tr { break-inside: avoid; }
.r { text-align: right; white-space: nowrap; }
th.r:not(:last-child), td.r:not(:last-child) { padding-right: 14pt; }
td.n { white-space: nowrap; }
ul { margin: 2pt 0 0; padding-left: 12pt; }
small { display: block; color: var(--ccp-druck-grau); font-size: 8.5pt; }
.marke { border: 0.5pt solid var(--ccp-druck-grau); border-radius: 6pt; padding: 0 4pt; font-size: 8pt; white-space: nowrap; }
tr.summe td { font-weight: 600; border-bottom: 0; }
`;

const zelle = (name, wert) => (wert == null || wert === "" ? nothing : html`<div><dt>${name}</dt><dd>${wert}</dd></div>`);

/** Positionen mit Material; Beträge nur, wenn Kosten gezeigt werden. */
export function positionen(e, kosten, sprache, material = (m) => html` (${m})`) {
  if (!e.positionen.length) return nothing;
  return html`<ul>
    ${e.positionen.map(
      (p) => html`<li>${p.bezeichnung}${p.material ? material(p.material) : nothing}${kosten ? html`, ${betrag(p.betrag_cent, sprache)}` : nothing}</li>`,
    )}
  </ul>`;
}

/** Zeile über den Einträgen: gewählter Zeitraum oder leer. */
export function zeitraumtext(t, von, bis, sprache) {
  const vorlage = von && bis ? t.checkheft_zeitraum : von ? t.checkheft_ab : bis ? t.checkheft_bis : "";
  return vorlage.replace("{von}", von && datum(von, sprache)).replace("{bis}", bis && datum(bis, sprache));
}

export function druckseite({ fahrzeug: f, eintraege, kosten, summe, von, bis, heute, sprache }) {
  const t = texte(sprache);
  const zeitraum = zeitraumtext(t, von, bis, sprache);
  return html`<h1>${t.checkheft} ${f.name}</h1>
    <p class="unter">${t.checkheft_stand.replace("{datum}", datum(heute, sprache))}${zeitraum ? html` · ${zeitraum}` : nothing}</p>
    <dl>
      ${zelle(t.hersteller, f.hersteller)} ${zelle(t.modell, f.modell)} ${zelle(t.antrieb_name, t.antrieb[f.antrieb])}
      ${zelle(t.vw.kraftstoffart, t.kraftstoff[f.kraftstoffart])} ${zelle(t.kennzeichen, f.kennzeichen)} ${zelle(t.fin, f.fin)}
      ${zelle(t.baujahr, f.baujahr)} ${zelle(t.besitz_seit, f.besitz && datum(f.besitz.beginn, sprache))}
    </dl>
    <table>
      <thead><tr><th>${t.datum}</th><th class="r">${t.kilometerstand}</th><th>${t.checkheft_massnahme}</th><th>${t.durchgefuehrt_von}</th>
        ${kosten ? html`<th class="r">${t.kosten}</th>` : nothing}</tr></thead>
      <tbody>
        ${eintraege.map(
          (e) => html`<tr>
            <td class="n">${datum(e.datum, sprache)}${e.vorbesitzer ? html`<br /><span class="marke">${t.checkheft_vorbesitzer}</span>` : nothing}</td>
            <td class="r">${e.km == null ? "–" : `${zahl(e.km, sprache)} km`}</td>
            <td><b>${e.bezeichnung}</b>${e.unterart && e.unterart !== e.bezeichnung ? html`<small>${e.unterart}</small>` : nothing}
              ${e.material ? html`<small>${t.material}: ${e.material}</small>` : nothing}
              ${positionen(e, kosten, sprache)} ${e.bemerkung ? html`<small>${e.bemerkung}</small>` : nothing}</td>
            <td>${e.durchgefuehrt_von ?? "–"}</td>
            ${kosten ? html`<td class="r">${betrag(e.betrag_cent, sprache)}</td>` : nothing}
          </tr>`,
        )}
        ${kosten ? html`<tr class="summe"><td colspan="4">${t.checkheft_summe}</td><td class="r">${betrag(summe, sprache)}</td></tr>` : nothing}
      </tbody>
    </table>`;
}

/** Öffnet den Druckdialog des Browsers; dort lässt sich „Als PDF speichern“ wählen. */
export async function druckeCheckheft(daten) {
  document.querySelector("iframe.ccp-druck")?.remove();
  const rahmen = document.createElement("iframe");
  rahmen.className = "ccp-druck";
  rahmen.setAttribute("aria-hidden", "true");
  rahmen.style.cssText = "position:fixed;width:0;height:0;border:0";
  // Fester Text ohne Daten; der Inhalt kommt danach über die maskierenden Bindungen von Lit.
  rahmen.srcdoc = "<!doctype html><title></title>";
  const geladen = new Promise((fertig) => rahmen.addEventListener("load", fertig, { once: true }));
  document.body.append(rahmen);
  await geladen;
  const seite = rahmen.contentDocument;
  seite.documentElement.lang = daten.sprache;
  // Vorschlag für den Dateinamen der PDF-Datei.
  seite.title = `${texte(daten.sprache).checkheft} ${daten.fahrzeug.name} ${daten.heute}`;
  const stil = seite.createElement("style");
  stil.textContent = DRUCKSTILE;
  seite.head.append(stil);
  render(druckseite(daten), seite.body);
  rahmen.contentWindow.addEventListener("afterprint", () => rahmen.remove(), { once: true });
  rahmen.contentWindow.focus();
  rahmen.contentWindow.print();
}
