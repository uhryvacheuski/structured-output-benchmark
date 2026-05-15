"""HTML parser -> dict.

Extracts key-value pairs from an HTML document. We expect models to emit something
like a definition list (<dl><dt>key</dt><dd>value</dd>...) or a 2-column table
(<table><tr><th>Key</th><th>Value</th>...</table>), or custom semantic tags.
"""

from __future__ import annotations

import re
from typing import Any

from .base import ParseError


def parse(text: str) -> dict[str, Any] | list[dict[str, Any]]:
    try:
        from bs4 import BeautifulSoup
    except ImportError as e:
        raise ParseError("beautifulsoup4 not installed") from e

    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    soup = BeautifulSoup(text, "html.parser")

    # Strategy 1: definition list
    dl = soup.find("dl")
    if dl:
        result: dict[str, Any] = {}
        dts = dl.find_all("dt")
        dds = dl.find_all("dd")
        for dt, dd in zip(dts, dds):
            key = _normalize_key(dt.get_text())
            result[key] = _coerce(dd.get_text())
        if result:
            return result

    # Strategy 2: 2-column table (Key | Value)
    table = soup.find("table")
    if table:
        rows = table.find_all("tr")
        if rows:
            headers = [th.get_text().strip().lower() for th in rows[0].find_all(["th", "td"])]
            if len(headers) == 2 and headers[0] in ("key", "field", "property", "name"):
                result = {}
                for row in rows[1:]:
                    cells = row.find_all(["td", "th"])
                    if len(cells) >= 2:
                        result[_normalize_key(cells[0].get_text())] = _coerce(cells[1].get_text())
                return result
            # Multi-column table -> list of dicts
            records: list[dict[str, Any]] = []
            for row in rows[1:]:
                cells = [td.get_text().strip() for td in row.find_all("td")]
                if cells:
                    records.append({headers[i]: _coerce(cells[i] if i < len(cells) else "") for i in range(len(headers))})
            if records:
                return records

    # Strategy 3: any elements with data-key attributes or common semantic patterns
    # Fall back to extracting all visible text as a key: value mapping
    result = {}
    for element in soup.find_all(True):
        key_attr = element.get("data-key") or element.get("id")
        if key_attr and element.string:
            result[_normalize_key(key_attr)] = _coerce(element.string)
    if result:
        return result

    raise ParseError("Could not extract structured data from HTML output")


def _normalize_key(s: str) -> str:
    return re.sub(r"[^a-z0-9_]", "_", s.strip().lower()).strip("_")


def _coerce(s: str) -> Any:
    s = s.strip()
    if s.lower() in ("true", "yes"):
        return True
    if s.lower() in ("false", "no"):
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
