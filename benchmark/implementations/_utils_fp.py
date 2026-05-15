"""Shared utilities for format-prompt implementations."""

from __future__ import annotations

import json
from typing import Any


SYSTEM_PROMPT_FP = (
    "You are a precise information-extraction assistant. "
    "Extract the requested fields from the document and respond ONLY in the specified format. "
    "Do not add explanations, markdown prose, or anything outside the requested format. "
    "Do not infer or hallucinate values — only include information present in the document."
)


def build_format_prompt(
    document: str,
    json_schema: dict[str, Any],
    format_instructions: str,
    fmt: str,
) -> str:
    schema_str = json.dumps(json_schema, indent=2)
    return (
        f"Extract the structured data from the following document.\n\n"
        f"<document>\n{document}\n</document>\n\n"
        f"Target schema (JSON Schema):\n```json\n{schema_str}\n```\n\n"
        f"{format_instructions}\n\n"
        f"Respond with ONLY the {fmt.upper()} output, nothing else."
    )


def safe_int(x: Any) -> int | None:
    try:
        return int(x)
    except (TypeError, ValueError):
        return None
