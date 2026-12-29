// Fahrzeugfoto im Browser lesen, zuschneiden und als zwei JPEG-Fassungen innerhalb der Grenzen des Servers ausgeben.
const MAX_QUELLE = 20 * 1024 * 1024;
const MIN_SEITE = 64;
const MAX_PUNKTE = 120_000_000;
const HEIC_MARKEN = ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"];
const FASSUNGEN = { gross: { breite: 960, bytes: 400 * 1024 }, klein: { breite: 640, bytes: 60 * 1024 } };
const QUALITAETEN = [0.85, 0.75, 0.65, 0.55, 0.5];
/** Wartezeit vor jedem Leseversuch in Millisekunden. */
const PAUSEN = [0, 100, 300, 700, 1200, 1800];

const mitLeser = (datei) =>
  new Promise((gelesen, gescheitert) => {
    const leser = new FileReader();
    leser.onload = () => gelesen(leser.result);
    leser.onerror = () => gescheitert(leser.error);
    leser.readAsArrayBuffer(datei);
  });
const WEGE = [(datei) => datei.arrayBuffer(), mitLeser];

/** Entfernt APP1 bis APP15 und COM vor den Bilddaten; der Server nimmt nur Bilder ohne Metadaten an. */
function ohneMetadaten(daten) {
  const roh = atob(daten);
  const byte = (i) => roh.charCodeAt(i);
  if (byte(0) !== 0xff || byte(1) !== 0xd8) return daten;
  let neu = roh.slice(0, 2);
  let i = 2;
  while (byte(i) === 0xff && byte(i + 1) !== 0xda && i + 4 <= roh.length) {
    const marke = byte(i + 1);
    const ende = i + 2 + byte(i + 2) * 256 + byte(i + 3);
    if (!((marke >= 0xe1 && marke <= 0xef) || marke === 0xfe)) neu += roh.slice(i, ende);
    i = ende;
  }
  return btoa(neu + roh.slice(i));
}

/** Breite des größten 16:9-Ausschnitts, der in das Bild passt. */
const groessteBreite = (bild) => Math.min(bild.width, (bild.height * 16) / 9);

export const hoechsterZoom = (bild) => Math.min(4, Math.max(1, groessteBreite(bild) / 320));

/** Ausschnitt in Bildpunkten der Quelle; `mx`, `my` (0 bis 1) sind die gewünschte Mitte, nie über den Rand hinaus. */
export function ausschnitt(bild, { zoom, mx, my }) {
  const breite = groessteBreite(bild) / zoom;
  const hoehe = (breite * 9) / 16;
  const im = (wert, max) => Math.min(Math.max(wert, 0), Math.max(max, 0));
  return { x: im(mx * bild.width - breite / 2, bild.width - breite), y: im(my * bild.height - hoehe / 2, bild.height - hoehe), breite, hoehe };
}

async function istHeic(datei) {
  const kopf = String.fromCharCode(...new Uint8Array(await datei.slice(0, 12).arrayBuffer()));
  return kopf.slice(4, 8) === "ftyp" && HEIC_MARKEN.includes(kopf.slice(8, 12));
}

/**
 * Holt die Datei vollständig in den Speicher; wirft den Grund (`quelle`, `lesen`).
 * Die Android-WebView liefert Galeriebilder zeitweise erst nach mehreren Versuchen (NotReadableError).
 */
export async function inSpeicher(datei) {
  if (datei.size > MAX_QUELLE) throw new Error("quelle");
  for (const [i, pause] of PAUSEN.entries()) {
    if (pause) await new Promise((weiter) => setTimeout(weiter, pause));
    try {
      return new Blob([await WEGE[i % WEGE.length](datei)], { type: datei.type });
    } catch {
      // nächster Versuch
    }
  }
  throw new Error("lesen");
}

/** Bildpunkte laut `Image`, noch ohne Dekodieren des ganzen Bilds; 0, wenn es sich so nicht laden lässt. */
function bildpunkte(inhalt) {
  return new Promise((fertig) => {
    const bild = new Image();
    const adresse = URL.createObjectURL(inhalt);
    const ende = (punkte) => {
      URL.revokeObjectURL(adresse);
      fertig(punkte);
    };
    bild.onload = () => ende(bild.naturalWidth * bild.naturalHeight);
    bild.onerror = () => ende(0);
    bild.src = adresse;
  });
}

/** Liest den Inhalt aus `inSpeicher` unabhängig von Endung und Typ; wirft den Grund (`quelle`, `punkte`, `heic`, `art`, `klein`). */
export async function fotoLesen(inhalt) {
  if (inhalt.size > MAX_QUELLE) throw new Error("quelle");
  if ((await bildpunkte(inhalt)) > MAX_PUNKTE) throw new Error("punkte");
  let bild;
  try {
    bild = await createImageBitmap(inhalt, { imageOrientation: "from-image" });
  } catch {
    throw new Error((await istHeic(inhalt)) ? "heic" : "art");
  }
  if (Math.min(bild.width, bild.height) < MIN_SEITE) {
    bild.close();
    throw new Error("klein");
  }
  return bild;
}

function fassung(bild, a, { breite, bytes }) {
  const flaeche = document.createElement("canvas");
  flaeche.width = Math.min(breite, Math.round(a.breite));
  flaeche.height = Math.round((flaeche.width * 9) / 16);
  const stift = flaeche.getContext("2d");
  stift.fillStyle = "white";
  stift.fillRect(0, 0, flaeche.width, flaeche.height);
  stift.drawImage(bild, a.x, a.y, a.breite, a.hoehe, 0, 0, flaeche.width, flaeche.height);
  for (const q of QUALITAETEN) {
    const daten = ohneMetadaten(flaeche.toDataURL("image/jpeg", q).split(",")[1]);
    const laenge = (daten.length / 4) * 3 - (daten.match(/=*$/)[0].length || 0);
    if (laenge <= bytes) return daten;
  }
  return null;
}

/** Ergibt `{klein, gross}` als reines Base64 oder wirft den Grund `zu_gross`. */
export function fotoZuschneiden(bild, lage) {
  const a = ausschnitt(bild, lage);
  const gross = fassung(bild, a, FASSUNGEN.gross);
  const klein = fassung(bild, a, FASSUNGEN.klein);
  if (!gross || !klein) throw new Error("zu_gross");
  return { klein, gross };
}
