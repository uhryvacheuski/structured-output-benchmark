"""Token -> USD conversion.

Prices are sourced from configs/models.yaml. This module is a thin wrapper so callers
can ask `cost_usd(model, tokens_in, tokens_out)` without importing the registry shape.
"""

from __future__ import annotations

from .models import Model


def cost_usd(model: Model, tokens_in: int | None, tokens_out: int | None) -> float | None:
    if tokens_in is None or tokens_out is None:
        return None
    return model.cost_usd(tokens_in, tokens_out)
