"""Server und Oberfläche vergleichen die Überschriften des Excel-Berichts mit derselben Liste."""

import json
from pathlib import Path

from custom_components.car_cost_pilot.kern.daten import excel_bericht

LISTE = Path(__file__).parents[2] / "excel_schluessel.json"


def test_p8_server_verlangt_genau_die_schluessel_der_liste():
    schluessel = json.loads(LISTE.read_text(encoding="utf-8"))
    assert len(schluessel) == len(set(schluessel))
    assert set(excel_bericht.TEXTE) == set(schluessel)
