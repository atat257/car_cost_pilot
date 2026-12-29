// Meldung nach einem wegen der Kilometerfolge abgelehnten Speichern. Alle Daten sind erfunden.
import { expect } from "vitest";
import { aufrufeVon, ruhe, text, wirfFehler } from "./hilfen.js";
import { feld, setze, tiefsterFokus } from "./hilfen-erfassung.js";

const BELEG = (art, km) => ({ km, datum: "2026-12-01", art });
const ARTWORT = { tankung: "Tank", ladung: "Lad", kostenposten: "Kosten", uebernahme: "Übernahme" };

/** Wort der Meldung, Art des Belegs, Antwort von `km_rahmen`. */
export const FAELLE = [
  ["schon", "tankung", { unten: BELEG("tankung", 13000), oben: null }],
  ["erst", "kostenposten", { unten: null, oben: BELEG("kostenposten", 500) }],
  ["schon", "uebernahme", { unten: BELEG("uebernahme", 13000), oben: null }],
  ["erst", "ladung", { unten: null, oben: BELEG("ladung", 500) }],
];

export const meldung = (wort, art) =>
  new RegExp(
    `Am 01\\.12\\.2026 waren es ${wort} ${wort === "schon" ? "13\\.000" : "500"} km \\([^)]*${ARTWORT[art]}[^)]*\\)\\. Bitte Kilometerstand oder Datum ändern\\.`,
  );

/** Antworten, mit denen `befehl` wegen der Kilometerfolge abgelehnt wird. */
export const abgelehnt = (befehl, rahmenAntwort) => ({
  [befehl]: wirfFehler("ungueltige_daten", "km_folge"),
  km_rahmen: rahmenAntwort,
});

/** Meldung am Feld, Eingabe erhalten, Fokus am Feld; nach einer Änderung ist die Meldung weg. */
export async function pruefeMeldung(el, aufrufe, { wort, art, km, gesendet }) {
  expect(aufrufeVon(aufrufe, "km_rahmen")).toMatchObject([{ fahrzeug_id: "f1", ...gesendet }]);
  expect(aufrufeVon(aufrufe, "km_rahmen")[0].zeit).toBeTruthy();
  expect(text(el)).toMatch(meldung(wort, art));
  expect(feld(el, "Kilometerstand").value).toBe(km);
  expect(tiefsterFokus()).toBe(feld(el, "Kilometerstand"));
  setze(el, "Kilometerstand", "14000");
  await ruhe(3);
  expect(text(el)).not.toMatch(meldung(wort, art));
}
