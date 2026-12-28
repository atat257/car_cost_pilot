// Vorübergehende Diagnose zu FIX-013: kurze Zeilen mit Uhrzeit, nur im Browser, ohne Dateinamen.
import { diagnoseLesen, diagnoseSchreiben } from "../bruecke.js";

const HOECHSTENS = 30;
const hoerer = new Set();
let zeilen = diagnoseLesen();

export const diagnoseZeilen = () => zeilen;

export function diagnose(text) {
  const z = new Date();
  const zwei = (n, stellen = 2) => String(n).padStart(stellen, "0");
  const uhr = `${zwei(z.getHours())}:${zwei(z.getMinutes())}:${zwei(z.getSeconds())}.${zwei(z.getMilliseconds(), 3)}`;
  zeilen = [...zeilen, `${uhr} ${text}`].slice(-HOECHSTENS);
  diagnoseSchreiben(zeilen);
  for (const melde of hoerer) melde();
}

/** Meldet neue Zeilen; die Rückgabe beendet das Zuhören. */
export function diagnoseBeobachten(melde) {
  hoerer.add(melde);
  return () => hoerer.delete(melde);
}

diagnose("Seite: Skript geladen");
document.addEventListener("visibilitychange", () => diagnose(`Seite: ${document.visibilityState}`));
