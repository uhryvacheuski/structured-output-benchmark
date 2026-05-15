"""Aggregation and reporting.

Reads raw trial rows from SQLite, computes statistics, and writes:
  site/data/results.json   — the leaderboard data
  site/data/runs.json      — metadata about completed runs

Also exposes `estimate_cost()` for the `sob cost-estimate` CLI command.
"""

from __future__ import annotations

import json
import math
import sqlite3
from pathlib import Path
from typing import Any

import yaml
from rich.console import Console
from rich.table import Table

from .config import RunConfig
from .models import load_models

console = Console()


# ─────────────────────────────────────────────────────────────────────────────
# Aggregation
# ─────────────────────────────────────────────────────────────────────────────

def build_report(results_db: Path, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(results_db)
    conn.row_factory = sqlite3.Row

    rows = conn.execute(
        "SELECT * FROM trials ORDER BY impl, model, pair_id, trial_idx"
    ).fetchall()

    if not rows:
        console.print("[yellow]No trial data found in results.db[/]")
        return

    # Load gold answers keyed by pair_id
    gold_by_pair: dict[str, Any] = {}
    pairs_yaml = results_db.parent / "data" / "pairs.yaml"
    if pairs_yaml.exists():
        from .datasets.loader import load_pairs
        for pair in load_pairs(pairs_yaml):
            try:
                gold_by_pair[pair.id] = pair.load_gold()
            except Exception:
                pass

    # Group by (impl, model, pair_id)
    from collections import defaultdict
    cells: dict[tuple, list] = defaultdict(list)
    for row in rows:
        key = (row["impl"], row["model"], row["pair_id"], row["level"])
        cells[key].append(dict(row))

    aggregated: list[dict[str, Any]] = []
    for (impl, model, pair_id, level), trials in cells.items():
        ok = [t for t in trials if not t.get("error")]
        error_count = len(trials) - len(ok)

        latencies = [t["total_ms"] for t in ok if t.get("total_ms")]
        ttfts = [t["ttft_ms"] for t in ok if t.get("ttft_ms")]
        costs = [t["cost_usd"] for t in ok if t.get("cost_usd") is not None]
        schema_valids = [t["schema_valid"] for t in ok if t.get("schema_valid") is not None]
        exact_matches = [t["exact_match"] for t in ok if t.get("exact_match") is not None]
        fields_correct = [t["fields_correct"] for t in ok if t.get("fields_correct") is not None]
        fields_total = [t["fields_total"] for t in ok if t.get("fields_total") is not None]
        retries = [t["retries"] for t in trials]

        raw_output_sample = next(
            (t["raw_output"] for t in ok if t.get("raw_output")), None
        )
        if isinstance(raw_output_sample, str):
            try:
                import json as _json
                raw_output_sample = _json.loads(raw_output_sample)
            except Exception:
                pass

        def _parse_raw(v: Any) -> Any:
            if isinstance(v, str):
                try:
                    import json as _j
                    return _j.loads(v)
                except Exception:
                    return v
            return v

        trials_detail = [
            {
                "trial_idx": t["trial_idx"],
                "raw_output": _parse_raw(t.get("raw_output")),
                "schema_valid": bool(t["schema_valid"]) if t.get("schema_valid") is not None else None,
                "exact_match": bool(t["exact_match"]) if t.get("exact_match") is not None else None,
                "fields_correct": t.get("fields_correct"),
                "fields_total": t.get("fields_total"),
                "total_ms": t.get("total_ms"),
                "error": t.get("error"),
            }
            for t in sorted(trials, key=lambda x: x["trial_idx"])
        ]

        agg: dict[str, Any] = {
            "impl": impl,
            "model": model,
            "pair_id": pair_id,
            "level": level,
            "n_trials": len(trials),
            "n_ok": len(ok),
            "error_rate": error_count / len(trials) if trials else None,
            "retry_rate": sum(1 for r in retries if r > 0) / len(retries) if retries else None,
            "latency_median_ms": _median(latencies),
            "latency_p95_ms": _percentile(latencies, 95),
            "ttft_median_ms": _median(ttfts) if ttfts else None,
            "schema_valid_rate": sum(schema_valids) / len(schema_valids) if schema_valids else None,
            "exact_match_rate": sum(exact_matches) / len(exact_matches) if exact_matches else None,
            "field_accuracy": (sum(fields_correct) / sum(fields_total)) if fields_total and sum(fields_total) > 0 else None,
            "mean_cost_usd": sum(costs) / len(costs) if costs else None,
            "total_cost_usd": sum(costs) if costs else None,
            "raw_output_sample": raw_output_sample,
            "trials": trials_detail,
        }
        aggregated.append(agg)

    # Roll up per (impl, model, level) for summary table
    summary = _roll_up(aggregated)

    results = {
        "cells": aggregated,
        "summary": summary,
        "gold": gold_by_pair,
        "generated_at": _now_iso(),
    }

    (out_dir / "results.json").write_text(json.dumps(results, indent=2, default=str))
    console.print(f"[green]Report written to {out_dir / 'results.json'}[/] ({len(aggregated)} cell records)")

    # runs.json
    runs = conn.execute("SELECT * FROM runs ORDER BY started_at DESC").fetchall()
    (out_dir / "runs.json").write_text(json.dumps([dict(r) for r in runs], indent=2))
    conn.close()

    # pairs.json — schema + doc + gold per pair for the Pairs explorer page
    pairs_yaml = results_db.parent / "data" / "pairs.yaml"
    if pairs_yaml.exists():
        from .datasets.loader import load_pairs
        pairs_export = []
        for pair in load_pairs(pairs_yaml):
            try:
                schema = pair.load_schema()
                doc = pair.load_doc()
                gold = pair.load_gold()
            except Exception:
                continue
            pairs_export.append({
                "id": pair.id,
                "level": pair.level,
                "tags": pair.tags,
                "pydantic_class_name": pair.pydantic_class_name,
                "schema": schema,
                "doc": doc,
                "gold": gold,
            })
        (out_dir / "pairs.json").write_text(json.dumps(pairs_export, indent=2, default=str))
        console.print(f"[green]Pairs written to {out_dir / 'pairs.json'}[/] ({len(pairs_export)} pairs)")


def _roll_up(cells: list[dict[str, Any]]) -> list[dict[str, Any]]:
    from collections import defaultdict
    groups: dict[tuple, list] = defaultdict(list)
    for c in cells:
        groups[(c["impl"], c["model"])].append(c)

    summary: list[dict[str, Any]] = []
    for (impl, model), group in groups.items():
        lats = [c["latency_median_ms"] for c in group if c.get("latency_median_ms")]
        field_accs = [c["field_accuracy"] for c in group if c.get("field_accuracy") is not None]
        costs = [c["mean_cost_usd"] for c in group if c.get("mean_cost_usd") is not None]
        exact_rates = [c["exact_match_rate"] for c in group if c.get("exact_match_rate") is not None]
        schema_valid_rates = [c["schema_valid_rate"] for c in group if c.get("schema_valid_rate") is not None]

        summary.append({
            "impl": impl,
            "model": model,
            "n_pairs": len(group),
            "median_latency_ms": _median(lats),
            "p95_latency_ms": _percentile(lats, 95),
            "mean_field_accuracy": sum(field_accs) / len(field_accs) if field_accs else None,
            "mean_exact_match_rate": sum(exact_rates) / len(exact_rates) if exact_rates else None,
            "mean_schema_valid_rate": sum(schema_valid_rates) / len(schema_valid_rates) if schema_valid_rates else None,
            "mean_cost_usd_per_call": sum(costs) / len(costs) if costs else None,
        })
    return sorted(summary, key=lambda x: x.get("mean_field_accuracy") or 0, reverse=True)


# ─────────────────────────────────────────────────────────────────────────────
# Cost estimator
# ─────────────────────────────────────────────────────────────────────────────

AVG_INPUT_TOKENS = 2000    # conservative estimate
AVG_OUTPUT_TOKENS = 600


def estimate_cost(cfg: RunConfig) -> None:
    from .datasets.loader import load_pairs
    from .runner import _all_implementations, _filter_impls, _filter_models_cfg, _filter_pairs

    all_impls = _all_implementations()
    all_models = load_models(cfg.models_yaml)
    all_pairs = load_pairs(cfg.pairs_yaml)

    impls = _filter_impls(all_impls, cfg.impls)
    models = _filter_models_cfg(all_models, cfg.models)
    pairs = _filter_pairs(all_pairs, cfg.levels, cfg.pairs)

    total_calls = len(impls) * len(models) * len(pairs) * cfg.trials
    total_cost = 0.0

    for model in models.values():
        model_calls = len(impls) * len(pairs) * cfg.trials
        call_cost = model.pricing.input_per_mtok * AVG_INPUT_TOKENS / 1_000_000 + \
                    model.pricing.output_per_mtok * AVG_OUTPUT_TOKENS / 1_000_000
        total_cost += model_calls * call_cost

    table = Table(title="Cost estimate (dry run)")
    table.add_column("Metric")
    table.add_column("Value", justify="right")
    table.add_row("Implementations", str(len(impls)))
    table.add_row("Models", str(len(models)))
    table.add_row("Pairs", str(len(pairs)))
    table.add_row("Trials", str(cfg.trials))
    table.add_row("Total calls", str(total_calls))
    table.add_row("Avg input tokens", str(AVG_INPUT_TOKENS))
    table.add_row("Avg output tokens", str(AVG_OUTPUT_TOKENS))
    table.add_row("[bold]Estimated cost (USD)[/]", f"[bold]${total_cost:.2f}[/]")
    if cfg.max_cost_usd:
        ok = total_cost <= cfg.max_cost_usd
        table.add_row("Max cost ceiling", f"${cfg.max_cost_usd:.2f}")
        table.add_row("Within ceiling?", "[green]Yes[/]" if ok else "[red]No[/]")

    console.print(table)

    if cfg.max_cost_usd and total_cost > cfg.max_cost_usd:
        import sys
        console.print("[red]Estimated cost exceeds --max-cost-usd ceiling. Aborting.[/]")
        sys.exit(1)


# ─────────────────────────────────────────────────────────────────────────────
# Stats helpers
# ─────────────────────────────────────────────────────────────────────────────

def _median(values: list[float]) -> float | None:
    if not values:
        return None
    s = sorted(values)
    mid = len(s) // 2
    return (s[mid - 1] + s[mid]) / 2 if len(s) % 2 == 0 else s[mid]


def _percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    s = sorted(values)
    k = (len(s) - 1) * pct / 100
    lo, hi = int(k), math.ceil(k)
    return s[lo] + (s[hi] - s[lo]) * (k - lo) if lo != hi else s[lo]


def _now_iso() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()
