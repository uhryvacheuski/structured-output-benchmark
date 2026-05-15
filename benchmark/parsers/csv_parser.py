"""CSV parser -> list of dicts.

Expects the model to emit a CSV with a header row. Returns list[dict].
"""

from __future__ import annotations

import csv
import io
from typing import Any

from .base import ParseError


def parse(text: str) -> list[dict[str, Any]]:
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    reader = csv.DictReader(io.StringIO(text))
    try:
        rows = list(reader)
    except csv.Error as e:
        raise ParseError(f"CSV parse error: {e}") from e
    if not rows:
        raise ParseError("CSV produced no rows")
    return [dict(row) for row in rows]
