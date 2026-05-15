"""Shared types and helpers for all format parsers."""

from __future__ import annotations

from typing import Any


ParseResult = dict[str, Any] | list[Any]


class ParseError(ValueError):
    """Raised when a parser cannot produce a valid result from the model output."""
