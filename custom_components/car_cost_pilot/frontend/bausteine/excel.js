// Überschriften des Excel-Berichts: Der Server kennt nur Schlüssel, die Texte kommen aus der Sprachdatei.
import { kategorieName } from "./diagramm.js";

/** Höchstens 60 Zeichen, wie vom Server verlangt. */
const kurz = (text) => text.trim().slice(0, 60);

/** Genau die Schlüssel, die `excel_bericht.TEXTE` nennt; `kategorien` sind die eigenen Namen aus den Einstellungen. */
export function excelTexte(t, kategorien) {
  const texte = { ...t.excel, ladeart_ac: "AC", ladeart_dc: "DC", kat_laden: t.kat.laden, kat_tanken: kategorieName(t, "tanken") };
  for (const k of kategorien) texte[`kat_${k.schluessel}`] = kurz(k.name ?? t.kat[k.schluessel]);
  for (const [vorsatz, gruppe] of [["antrieb", t.antrieb], ["kraftstoff", t.kraftstoff], ["quelle", t.quelle_art]]) {
    for (const [name, text] of Object.entries(gruppe)) texte[`${vorsatz}_${name}`] = text;
  }
  return texte;
}
