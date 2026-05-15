"""Shared helpers for vanilla SDK implementations."""

from __future__ import annotations

import os
from typing import Any


SYSTEM_PROMPT = (
    "You are a precise information-extraction assistant. "
    "Extract the requested fields from the document. "
    "Only include information explicitly present in the document. "
    "Do not infer or hallucinate values."
)

EXTRACTION_USER_TEMPLATE = (
    "Extract the structured data from the following document.\n\n"
    "<document>\n{document}\n</document>"
)


def extraction_messages(document: str) -> list[dict[str, str]]:
    return [{"role": "user", "content": EXTRACTION_USER_TEMPLATE.format(document=document)}]


def require_env(var: str) -> str:
    value = os.environ.get(var)
    if not value:
        raise EnvironmentError(f"Environment variable {var!r} is not set.")
    return value


def strip_json_fence(text: str) -> str:
    """Remove ```json ... ``` fences that models sometimes emit."""
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        # Remove first line (```json or ```) and last line (```)
        inner = lines[1:] if lines[0].startswith("```") else lines
        if inner and inner[-1].strip() == "```":
            inner = inner[:-1]
        text = "\n".join(inner)
    return text.strip()


def safe_int(x: Any) -> int | None:
    try:
        return int(x)
    except (TypeError, ValueError):
        return None
