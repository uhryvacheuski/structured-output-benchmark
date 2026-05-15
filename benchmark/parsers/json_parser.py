from __future__ import annotations

import json
from typing import Any

from .base import ParseError


def parse(text: str) -> dict[str, Any] | list[Any]:
    text = _strip_fence(text.strip())
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        raise ParseError(f"JSON parse error: {e}") from e


def _strip_fence(text: str) -> str:
    if text.startswith("```"):
        lines = text.split("\n")
        start = 1 if lines[0].startswith("```") else 0
        end = -1 if lines[-1].strip() == "```" else len(lines)
        return "\n".join(lines[start:end])
    return text
