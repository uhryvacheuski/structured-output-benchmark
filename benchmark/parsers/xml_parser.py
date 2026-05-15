"""XML parser -> dict.

Converts a simple XML document (one root element, no namespaces, no mixed content)
to a nested dict/list matching typical model output. Attributes are folded into the
dict with an `@` prefix.
"""

from __future__ import annotations

from typing import Any

from .base import ParseError


def parse(text: str) -> dict[str, Any]:
    try:
        from lxml import etree
    except ImportError as e:
        raise ParseError("lxml not installed") from e

    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    try:
        root = etree.fromstring(text.encode())
    except etree.XMLSyntaxError as e:
        raise ParseError(f"XML parse error: {e}") from e

    return {root.tag: _element_to_dict(root)}


def _element_to_dict(elem: Any) -> Any:
    d: dict[str, Any] = {}
    for k, v in elem.attrib.items():
        d[f"@{k}"] = v
    children = list(elem)
    if not children:
        text = (elem.text or "").strip()
        if d:
            if text:
                d["#text"] = text
            return d
        return _coerce(text)
    # Group siblings with the same tag into a list
    seen: dict[str, list] = {}
    for child in children:
        seen.setdefault(child.tag, []).append(_element_to_dict(child))
    for tag, items in seen.items():
        d[tag] = items[0] if len(items) == 1 else items
    return d


def _coerce(text: str) -> Any:
    if text.lower() == "true":
        return True
    if text.lower() == "false":
        return False
    if text.lower() in ("null", "none", ""):
        return None
    try:
        return int(text)
    except ValueError:
        pass
    try:
        return float(text)
    except ValueError:
        pass
    return text
