"""CLI entry-point.

Subcommands stubbed today; each is filled in by its respective task:
- run             -> runner.py (task 7)
- report          -> report.py (task 8)
- cost-estimate   -> report.py (task 8)
- validate        -> datasets/loader.py (task 3)
"""

from __future__ import annotations

from pathlib import Path

import dotenv
import typer

dotenv.load_dotenv(dotenv.find_dotenv(usecwd=True) or ".env")
from rich.console import Console

from .config import apply_overrides, load_config

app = typer.Typer(add_completion=False, no_args_is_help=True, help="structured-output-benchmark CLI")
console = Console()


def _parse_csv(value: str | None) -> list[str] | None:
    if value is None or value == "":
        return None
    return [v.strip() for v in value.split(",") if v.strip()]


def _parse_levels(value: str | None) -> list[int] | None:
    items = _parse_csv(value)
    if items is None:
        return None
    return [int(v) for v in items]


@app.command()
def run(
    config: Path = typer.Option(Path("configs/default.yaml"), "--config", "-c"),
    levels: str = typer.Option(None, help="CSV of difficulty levels, e.g. '1,2'"),
    models: str = typer.Option(None, help="CSV of model ids"),
    impls: str = typer.Option(None, help="CSV of implementation names, e.g. 'vanilla/anthropic,framework/instructor'"),
    pairs: str = typer.Option(None, help="CSV of pair ids"),
    trials: int = typer.Option(None, help="Trials per (impl, model, pair)"),
    max_cost_usd: float = typer.Option(None, "--max-cost-usd"),
    resume: bool = typer.Option(True),
    streaming: bool = typer.Option(True),
) -> None:
    """Run the benchmark with optional partial-run filters."""
    cfg = apply_overrides(
        load_config(config),
        levels=_parse_levels(levels),
        models=_parse_csv(models),
        impls=_parse_csv(impls),
        pairs=_parse_csv(pairs),
        trials=trials,
        max_cost_usd=max_cost_usd,
        resume=resume,
        streaming=streaming,
    )
    # Defer import to keep `sob --help` snappy
    from .runner import run_benchmark  # noqa: WPS433
    run_benchmark(cfg)


@app.command()
def report(
    results_db: Path = typer.Option(Path("results.db"), "--results-db"),
    out_dir: Path = typer.Option(Path("site/data"), "--out-dir"),
) -> None:
    """Aggregate SQLite trials into the JSON files the leaderboard consumes."""
    from .report import build_report  # noqa: WPS433
    build_report(results_db, out_dir)


@app.command(name="cost-estimate")
def cost_estimate(
    config: Path = typer.Option(Path("configs/default.yaml"), "--config", "-c"),
) -> None:
    """Print the projected USD cost of a full run for the given config."""
    from .report import estimate_cost  # noqa: WPS433
    estimate_cost(load_config(config))


@app.command()
def validate(
    pairs_yaml: Path = typer.Option(Path("data/pairs.yaml"), "--pairs-yaml"),
) -> None:
    """Sanity-check every pair: doc exists, schema parses, gold validates against schema."""
    from .datasets.loader import validate_pairs  # noqa: WPS433
    validate_pairs(pairs_yaml)


if __name__ == "__main__":
    app()
