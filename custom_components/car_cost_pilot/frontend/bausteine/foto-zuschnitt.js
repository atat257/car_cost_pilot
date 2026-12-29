// Dialog „Ausschnitt wählen“: Bild im festen 16:9-Feld verschieben und vergrößern.
import { LitElement, css, html } from "../vendor/lit/lit-all.min.js";
import { texte } from "../texte.js";
import { formular, grundstile, knoepfe } from "../stile.js";
import { ausschnitt, hoechsterZoom } from "./foto.js";
import "./dialog.js";

const PFEILE = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export class FotoZuschnitt extends LitElement {
  static properties = {
    /** Gelesenes Bild (ImageBitmap); wird beim Schließen freigegeben. */
    bild: { attribute: false },
    sprache: {},
    schmal: { type: Boolean, reflect: true },
    _lage: { state: true },
  };

  static styles = [
    grundstile,
    knoepfe,
    formular,
    css`
      canvas {
        display: block;
        width: 100%;
        aspect-ratio: 16 / 9;
        border-radius: 12px;
        touch-action: none;
        cursor: grab;
      }
      .hinweis {
        margin: 8px 0;
      }
      .zoom {
        display: flex;
        align-items: center;
        gap: 16px;
        font-size: 13px;
        font-weight: 600;
      }
      input {
        flex: 1;
        min-width: 0;
        height: 44px;
        accent-color: var(--ccp-akzent);
      }
    `,
  ];

  constructor() {
    super();
    this._lage = { zoom: 1, mx: 0.5, my: 0.5 };
    this._zug = null;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.bild.close();
  }

  /** Die Mitte wird auf den begrenzten Ausschnitt zurückgesetzt, damit die Gegenrichtung sofort wirkt. */
  _setze(zoom, mx, my) {
    const a = ausschnitt(this.bild, { zoom, mx, my });
    this._lage = { zoom, mx: (a.x + a.breite / 2) / this.bild.width, my: (a.y + a.hoehe / 2) / this.bild.height };
  }

  _zieheAn(ev) {
    ev.target.setPointerCapture(ev.pointerId);
    this._zug = { x: ev.clientX, y: ev.clientY };
  }

  _ziehe(ev) {
    if (!this._zug) return;
    const { zoom, mx, my } = this._lage;
    const massstab = ausschnitt(this.bild, this._lage).breite / ev.target.clientWidth;
    const dx = (ev.clientX - this._zug.x) * massstab;
    const dy = (ev.clientY - this._zug.y) * massstab;
    this._zug = { x: ev.clientX, y: ev.clientY };
    this._setze(zoom, mx - dx / this.bild.width, my - dy / this.bild.height);
  }

  _taste(ev) {
    const pfeil = PFEILE[ev.key];
    if (!pfeil) return;
    ev.preventDefault();
    const { zoom, mx, my } = this._lage;
    const a = ausschnitt(this.bild, this._lage);
    this._setze(zoom, mx + (pfeil[0] * 0.05 * a.breite) / this.bild.width, my + (pfeil[1] * 0.05 * a.hoehe) / this.bild.height);
  }

  updated() {
    const flaeche = this.renderRoot.querySelector("canvas");
    const a = ausschnitt(this.bild, this._lage);
    const stift = flaeche.getContext("2d");
    stift.fillStyle = "white";
    stift.fillRect(0, 0, flaeche.width, flaeche.height);
    stift.drawImage(this.bild, a.x, a.y, a.breite, a.hoehe, 0, 0, flaeche.width, flaeche.height);
  }

  _melde(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  render() {
    const t = texte(this.sprache);
    const max = hoechsterZoom(this.bild);
    const zug = () => (this._zug = null);
    return html`<ccp-dialog .titel=${t.vw.ausschnitt_titel} .sprache=${this.sprache} ?schmal=${this.schmal}>
      <canvas
        width="960"
        height="540"
        tabindex="0"
        role="application"
        aria-label=${t.vw.ausschnitt_titel}
        aria-describedby="hinweis"
        @pointerdown=${this._zieheAn}
        @pointermove=${this._ziehe}
        @pointerup=${zug}
        @pointercancel=${zug}
        @lostpointercapture=${zug}
        @keydown=${this._taste}
      ></canvas>
      <p class="hinweis" id="hinweis">${t.vw.ausschnitt_hinweis}</p>
      <label class="zoom">
        ${t.vw.vergroesserung}
        <input
          type="range"
          min="1"
          max=${max}
          step="any"
          .value=${String(this._lage.zoom)}
          ?disabled=${max === 1}
          @input=${(ev) => this._setze(Number(ev.target.value), this._lage.mx, this._lage.my)}
        />
      </label>
      <button slot="fuss" type="button" class="knopf" @click=${() => this._melde("ccp-schliessen")}>${t.abbrechen}</button>
      <button slot="fuss" type="button" class="knopf haupt" @click=${() => this._melde("ccp-uebernehmen", this._lage)}>
        ${t.vw.uebernehmen}
      </button>
    </ccp-dialog>`;
  }
}

if (!customElements.get("ccp-foto-zuschnitt")) customElements.define("ccp-foto-zuschnitt", FotoZuschnitt);
