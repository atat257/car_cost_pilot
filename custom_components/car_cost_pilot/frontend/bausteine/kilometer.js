// Kilometerstand beim Speichern: Meldung bei Ablehnung durch den Server und Rückfrage bei einem Sprung.
import { html } from "../vendor/lit/lit-all.min.js";
import { datum, zahl } from "../format.js";
import { texte } from "../texte.js";

/** Grenzen und Warnschwelle; ohne Antwort leer. */
export const kmRahmen = (api, anfrage) =>
  api.kmRahmen(anfrage).then(
    (antwort) => antwort ?? {},
    () => ({}),
  );

/** Fragt die Grenzen ab und nennt den Beleg, der dagegen spricht; ohne Antwort ein allgemeiner Satz. */
export async function kmMeldung(api, anfrage, km, sprache, rahmen = null) {
  const t = texte(sprache);
  const { unten, oben } = rahmen ?? (await kmRahmen(api, anfrage));
  const stand = unten && km < unten.km ? unten : oben && km > oben.km ? oben : null;
  if (!stand) return t.km_folge;
  return (stand === unten ? t.km_folge_unten : t.km_folge_oben)
    .replace("{datum}", datum(stand.datum, sprache))
    .replace("{km}", zahl(stand.km, sprache))
    .replace("{art}", t.km_art[stand.art]);
}

/** Meldung zum abgelehnten Stand am Ende; gefragt wird nach dem Folgetag, dort begrenzen alle Belege bis zum Ende. */
export const kmEndeMeldung = (api, fahrzeug_id, ende, km, sprache) =>
  kmMeldung(api, { fahrzeug_id, zeit: new Date(Date.parse(ende) + 86400000).toISOString().slice(0, 10) }, km, sprache);

/** Satz zur Rückfrage oder `null`. Was der Server ohnehin ablehnt, wird nicht erfragt. */
export function kmSprung({ unten, oben, warnung_ab }, km, tag, sprache) {
  if (warnung_ab == null || km < warnung_ab || (oben && km > oben.km)) return null;
  const t = texte(sprache);
  const tage = Math.round((Date.parse(tag) - Date.parse(unten.datum)) / 86400000);
  // Am selben Tag steht der Bezug im Nominativ („wie die Tankung“).
  const [muster, bezug] =
    tage === 0 ? [t.km_sprung_selber_tag, t.km_bezug_selber_tag] : [tage === 1 ? t.km_sprung_tag : t.km_sprung, t.km_bezug];
  return muster
    .replace("{km}", zahl(km - unten.km, sprache))
    .replace("{tage}", zahl(tage, sprache))
    .replace("{seit}", bezug[unten.art])
    .replace("{datum}", datum(unten.datum, sprache));
}

export function kmFrage(satz, sprache, trotzdem, korrigieren) {
  const t = texte(sprache);
  return html`<div class="km-frage">
    <p class="meldung fehler" role="alert">${satz}</p>
    <div class="chips">
      <button type="button" class="knopf" @click=${trotzdem}>${t.trotzdem_speichern}</button>
      <button type="button" class="knopf" @click=${korrigieren}>${t.korrigieren}</button>
    </div>
  </div>`;
}
