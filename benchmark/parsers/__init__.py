"""Format parsers registry.

Each parser exposes a `parse(text: str) -> dict | list` function.
Parsers raise `ParseError` (a ValueError subclass) on failure.
"""

from __future__ import annotations

from typing import Any, Callable

from .base import ParseError, ParseResult
from . import (
    json_parser,
    yaml_parser,
    xml_parser,
    toml_parser,
    csv_parser,
    markdown_table_parser,
    html_parser,
    toon_parser,
)

_REGISTRY: dict[str, Callable[[str], ParseResult]] = {
    "json":           json_parser.parse,
    "yaml":           yaml_parser.parse,
    "xml":            xml_parser.parse,
    "toml":           toml_parser.parse,
    "csv":            csv_parser.parse,
    "markdown_table": markdown_table_parser.parse,
    "html":           html_parser.parse,
    "toon":           toon_parser.parse,
}


def get_parser(fmt: str) -> Callable[[str], ParseResult]:
    try:
        return _REGISTRY[fmt.lower()]
    except KeyError:
        raise ValueError(f"Unknown format: {fmt!r}. Available: {sorted(_REGISTRY)}")


def parse(fmt: str, text: str) -> ParseResult:
    return get_parser(fmt)(text)


__all__ = ["parse", "get_parser", "ParseError", "ParseResult"]
