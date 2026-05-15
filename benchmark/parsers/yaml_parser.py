from __future__ import annotations

from typing import Any

from .base import ParseError


def parse(text: str) -> dict[str, Any] | list[Any]:
    try:
        import yaml
    except ImportError as e:
        raise ParseError("PyYAML not installed") from e

    text = _strip_fence(text.strip())
    try:
        result = yaml.safe_load(text)
    except yaml.YAMLError as e:
        raise ParseError(f"YAML parse error: {e}") from e
    if result is None:
        raise ParseError("YAML produced null")
    return result


def _strip_fence(text: str) -> str:
    if text.startswith("```"):
        lines = text.split("\n")
        start = 1 if lines[0].startswith("```") else 0
        end = -1 if lines[-1].strip() == "```" else len(lines)
        return "\n".join(lines[start:end])
    return text
