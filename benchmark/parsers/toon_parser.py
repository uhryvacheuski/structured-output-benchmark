"""TOON (Token-Oriented Object Notation) parser.

Spec reference: https://toonformat.dev / https://github.com/toon-format/spec

Syntax summary:
  Scalars:                  key: value
  Nested object:            key:\n  sub_key: val   (2-space indent)
  Array of primitives:      tags[3]: a,b,c
  Array of objects (table): items[2]{id,qty}:\n  1,5\n  2,3

Values require quoting (double-quotes) when they:
  - Are empty                           -> ""
  - Have leading/trailing whitespace
  - Equal true/false/null literally
  - Look like numbers
  - Contain commas, colons, or newlines

This parser is a best-effort implementation targeting the model output shape that
format-prompt/toon.py will request. It handles the four cases above plus simple
nested objects via indentation.
"""

from __future__ import annotations

import re
from typing import Any

from .base import ParseError


def parse(text: str) -> dict[str, Any]:
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    lines = text.split("\n")
    result, _ = _parse_block(lines, 0, indent=0)
    return result


def _parse_block(lines: list[str], pos: int, indent: int) -> tuple[dict[str, Any], int]:
    obj: dict[str, Any] = {}
    while pos < len(lines):
        line = lines[pos]
        stripped = line.lstrip()
        current_indent = len(line) - len(stripped)

        if not stripped:
            pos += 1
            continue
        if current_indent < indent:
            break  # dedented back to parent

        # Match key part: handles `key[N]{fields}:`, `key[N]:`, `key:`
        m = re.match(r'^(\w+)(\[(\d+)\])?(\{([^}]+)\})?:\s*(.*)', stripped)
        if not m:
            pos += 1
            continue

        key = m.group(1)
        count_str = m.group(3)
        fields_str = m.group(5)
        rest = m.group(6).strip()

        if fields_str:
            # Array of objects (tabular): items[N]{f1,f2}:
            fields = [f.strip() for f in fields_str.split(",")]
            rows: list[dict[str, Any]] = []
            pos += 1
            while pos < len(lines):
                row_line = lines[pos]
                row_stripped = row_line.lstrip()
                row_indent = len(row_line) - len(row_stripped)
                if not row_stripped:
                    pos += 1
                    continue
                if row_indent <= current_indent:
                    break
                values = _split_csv_row(row_stripped)
                padded = values + [""] * (len(fields) - len(values))
                rows.append({fields[i]: _coerce(padded[i]) for i in range(len(fields))})
                pos += 1
            obj[key] = rows
        elif count_str and not rest:
            # Array of objects (multi-line) or empty
            pos += 1
            obj[key] = []
        elif count_str and rest:
            # Array of primitives on same line: tags[3]: a,b,c
            obj[key] = [_coerce(v) for v in _split_csv_row(rest)]
            pos += 1
        elif not rest:
            # Nested object (next lines at deeper indent)
            pos += 1
            sub_obj, pos = _parse_block(lines, pos, indent=current_indent + 2)
            obj[key] = sub_obj
        else:
            obj[key] = _coerce(rest)
            pos += 1

    return obj, pos


def _split_csv_row(text: str) -> list[str]:
    """Split comma-separated row respecting double-quoted fields."""
    parts: list[str] = []
    current: list[str] = []
    in_quote = False
    for ch in text:
        if ch == '"':
            in_quote = not in_quote
        elif ch == "," and not in_quote:
            parts.append("".join(current).strip().strip('"'))
            current = []
            continue
        else:
            current.append(ch)
    if current:
        parts.append("".join(current).strip().strip('"'))
    return parts


def _coerce(s: str) -> Any:
    s = s.strip().strip('"')
    if s.lower() == "true":
        return True
    if s.lower() == "false":
        return False
    if s.lower() in ("null", "none", ""):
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
