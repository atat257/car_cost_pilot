// Werte mit Einheit (bausteine/wert.js). Alle Werte sind erfunden.
import { describe, expect, it } from "vitest";
import { mitEinheit } from "../../custom_components/car_cost_pilot/frontend/bausteine/wert.js";
import { render } from "../../custom_components/car_cost_pilot/frontend/vendor/lit/lit-all.min.js";

function zeichne(eingabe) {
  const ziel = document.createElement("div");
  render(mitEinheit(eingabe), ziel);
  return ziel;
}
const eigen = (ziel, inhalt) => [...ziel.querySelectorAll("*")].some((e) => e.textContent === inhalt);

describe("mitEinheit", () => {
  it.each([
    ["37,73 €/100 km", "37,73", "€/100 km"],
    ["-12,50 €", "-12,50", "€"],
    ["\u221212,50 €", "\u221212,50", "€"],
    ["+3,2 %", "+3,2", "%"],
    ["18 ct/km", "18", "ct/km"],
    ["123.456 km", "123.456", "km"],
    ["12.000 km/Jahr", "12.000", "km/Jahr"],
    ["245,10 €/Monat", "245,10", "€/Monat"],
    ["17,8 kWh/100 km", "17,8", "kWh/100 km"],
    ["4,2 kg", "4,2", "kg"],
    ["6,4 L/100 km", "6,4", "L/100 km"],
    ["81 %", "81", "%"],
    ["440.24 €", "440.24", "€"],
  ])("test_p11_„%s“ wird in Zahl und Einheit geteilt", (eingabe, zahl, einheit) => {
    const ziel = zeichne(eingabe);
    expect(ziel.textContent).toBe(`${zahl}\u00a0${einheit}`);
    expect(eigen(ziel, einheit), "Einheit steht in einem eigenen Element").toBe(true);
  });

  it.each(["€440.24", "–", "", "320 d", "2 Jahre, 15 Tage", "AC, 8 % – 99 %", "12 Stück", "Wallbox 11 kW Nord"])(
    "test_p11_„%s“ bleibt unverändert",
    (eingabe) => {
      const ziel = zeichne(eingabe);
      expect(ziel.textContent).toBe(eingabe);
      expect(ziel.querySelector("*")).toBeNull();
    },
  );
});
