from __future__ import annotations

from typing import Any

from .base import ParseError


def parse(text: str) -> dict[str, Any]:
    try:
        import tomllib  # Python 3.11+
    except ImportError:
        try:
            import tomli as tomllib  # type: ignore[no-redef]
        except ImportError as e:
            raise ParseError("tomllib/tomli not available") from e

    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    try:
        return tomllib.loads(text)
    except Exception as e:
        raise ParseError(f"TOML parse error: {e}") from e
