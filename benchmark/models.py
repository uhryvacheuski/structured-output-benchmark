"""Model registry loaded from configs/models.yaml.

A model entry binds a canonical id (used everywhere in the codebase) to:
- the provider (anthropic / openai / google / groq / together / fireworks / openrouter)
- the provider-native model id used in the API call
- per-token pricing
- which framework implementations support it
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

import yaml


@dataclass(slots=True, frozen=True)
class Pricing:
    input_per_mtok: float    # USD per million input tokens
    output_per_mtok: float


@dataclass(slots=True, frozen=True)
class Model:
    id: str                          # canonical id, e.g. "claude-haiku-4-5"
    provider: str                    # "anthropic", "openai", ...
    provider_model_id: str           # the id passed to the API (may equal `id`)
    pricing: Pricing
    supports_streaming: bool = True
    supports_native_structured: bool = True
    frameworks: tuple[str, ...] = ()  # e.g. ("instructor", "pydantic_ai", "langchain")
    notes: str = ""

    def cost_usd(self, tokens_in: int, tokens_out: int) -> float:
        return (
            tokens_in * self.pricing.input_per_mtok / 1_000_000
            + tokens_out * self.pricing.output_per_mtok / 1_000_000
        )


def load_models(path: Path | str) -> dict[str, Model]:
    raw = yaml.safe_load(Path(path).read_text())
    models: dict[str, Model] = {}
    for entry in raw.get("models", []):
        pricing = Pricing(
            input_per_mtok=float(entry["pricing"]["input_per_mtok"]),
            output_per_mtok=float(entry["pricing"]["output_per_mtok"]),
        )
        m = Model(
            id=entry["id"],
            provider=entry["provider"],
            provider_model_id=entry.get("provider_model_id", entry["id"]),
            pricing=pricing,
            supports_streaming=entry.get("supports_streaming", True),
            supports_native_structured=entry.get("supports_native_structured", True),
            frameworks=tuple(entry.get("frameworks", [])),
            notes=entry.get("notes", ""),
        )
        if m.id in models:
            raise ValueError(f"duplicate model id: {m.id}")
        models[m.id] = m
    return models


def filter_models(
    models: dict[str, Model],
    *,
    ids: Iterable[str] | None = None,
    providers: Iterable[str] | None = None,
) -> dict[str, Model]:
    out = dict(models)
    if ids is not None:
        wanted = set(ids)
        out = {k: v for k, v in out.items() if k in wanted}
    if providers is not None:
        wanted = set(providers)
        out = {k: v for k, v in out.items() if v.provider in wanted}
    return out
