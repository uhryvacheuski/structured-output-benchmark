"""Configuration loader.

A run config is a small YAML file under `configs/` plus CLI overrides. We keep this
deliberately flat — most of the moving parts live in models.yaml / providers.yaml /
pairs.yaml. The run config just says *which* of those to include for this run.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import yaml


@dataclass(slots=True)
class RunConfig:
    name: str = "default"
    trials: int = 5
    levels: list[int] = field(default_factory=lambda: [1, 2, 3, 4, 5])
    models: list[str] | None = None              # None == all from models.yaml
    impls: list[str] | None = None               # None == all available
    pairs: list[str] | None = None               # None == every pair at the chosen levels
    max_cost_usd: float | None = None
    resume: bool = True
    concurrency_per_provider: int = 4
    streaming: bool = True

    # Where to find inputs / outputs
    models_yaml: Path = Path("configs/models.yaml")
    providers_yaml: Path = Path("configs/providers.yaml")
    pairs_yaml: Path = Path("data/pairs.yaml")
    results_db: Path = Path("results.db")


def load_config(path: Path | str) -> RunConfig:
    raw = yaml.safe_load(Path(path).read_text()) or {}
    cfg = RunConfig()
    for key, value in raw.items():
        if not hasattr(cfg, key):
            raise ValueError(f"unknown config key: {key}")
        # Coerce path-shaped keys
        if key.endswith("_yaml") or key.endswith("_db"):
            value = Path(value)
        setattr(cfg, key, value)
    return cfg


def apply_overrides(cfg: RunConfig, **overrides: object) -> RunConfig:
    """Apply CLI overrides. Only sets attributes whose value is not None."""
    for key, value in overrides.items():
        if value is None:
            continue
        if not hasattr(cfg, key):
            raise ValueError(f"unknown override: {key}")
        setattr(cfg, key, value)
    return cfg
