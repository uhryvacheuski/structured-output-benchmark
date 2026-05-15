"""Markdown table parser -> list of dicts.

Handles GFM-style tables: header row | separator row | data rows.
For single-object schemas, the model may emit a 2-column key/value table;
in that case we reduce it to a flat dict.
"""

from __future__ import annotations

import re
from typing import Any

from .base import ParseError


def parse(text: str) -> list[dict[str, Any]] | dict[str, Any]:
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    lines = [l for l in text.split("\n") if l.strip()]
    table_lines = [l for l in lines if "|" in l]
    if len(table_lines) < 2:
        raise ParseError("No markdown table found in output")

    # Remove separator row (---)
    rows = [l for l in table_lines if not re.match(r"^\s*\|?[\s\-:]+\|", l)]
    if len(rows) < 2:
        raise ParseError("Markdown table has no data rows")

    def split_row(line: str) -> list[str]:
        parts = [c.strip() for c in line.split("|")]
        # Remove leading/trailing empty strings from the split
        if parts and not parts[0]:
            parts = parts[1:]
        if parts and not parts[-1]:
            parts = parts[:-1]
        return parts

    headers = split_row(rows[0])
    data_rows = [split_row(r) for r in rows[1:]]

    # Key-value table (2 columns: Key | Value) -> flat dict
    if (len(headers) == 2
            and headers[0].lower() in ("key", "field", "property")
            and headers[1].lower() in ("value", "val")):
        return {_coerce_key(r[0]): _coerce_value(r[1] if len(r) > 1 else "") for r in data_rows}

    result: list[dict[str, Any]] = []
    for row in data_rows:
        padded = row + [""] * (len(headers) - len(row))
        result.append({headers[i]: _coerce_value(padded[i]) for i in range(len(headers))})
    return result


def _coerce_key(s: str) -> str:
    return s.strip().lower().replace(" ", "_")


def _coerce_value(s: str) -> Any:
    s = s.strip()
    if s.lower() == "true":
        return True
    if s.lower() == "false":
        return False
    if s.lower() in ("null", "none", "n/a", ""):
        return None
    try:
        return int(s)
    except ValueError:
        pass
    try:
        return float(s)
    except ValueError:
        pass
    return s
