"""Mehrere Materialien in einem Textfeld (AM-18)."""

from __future__ import annotations

import re

# Zeilenumbruch oder Komma, außer direkt zwischen zwei Ziffern („4,5 L“).
_TRENNER = re.compile(r"\n|,(?!(?<=\d,)\d)")


def trenne(text: str) -> list[str]:
    """Teile ohne Rand und Leere; ein doppelter zählt einmal, in der ersten Schreibweise."""
    teile: dict[str, str] = {}
    for teil in _TRENNER.split(text):
        if teil := teil.strip():
            teile.setdefault(teil.casefold(), teil)
    return list(teile.values())
