// Meldung am Feld, wenn der Server einen Kilometerstand ablehnt, der nicht zu den übrigen Belegen passt.
import { datum, zahl } from "../format.js";
import { texte } from "../texte.js";

/** Fragt die Grenzen ab und nennt den Beleg, der dagegen spricht; ohne Antwort ein allgemeiner Satz. */
export async function kmMeldung(api, anfrage, km, sprache) {
  const t = texte(sprache);
  const { unten, oben } = await api.kmRahmen(anfrage).catch(() => ({}));
  const stand = unten && km < unten.km ? unten : oben && km > oben.km ? oben : null;
  if (!stand) return t.km_folge;
  return (stand === unten ? t.km_folge_unten : t.km_folge_oben)
    .replace("{datum}", datum(stand.datum, sprache))
    .replace("{km}", zahl(stand.km, sprache))
    .replace("{art}", t.km_art[stand.art]);
}
