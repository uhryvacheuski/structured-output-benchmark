"""Async benchmark runner.

Builds a full matrix of (implementation, model, pair, trial) cells, applies
partial-run filters, skips completed cells (resume), then executes concurrently
with per-provider rate-limit semaphores.

Timing discipline: `time.perf_counter_ns()` is measured around the WIRE CALL ONLY,
outside the semaphore wait. Semaphore wait time is never included in latency numbers.
"""

from __future__ import annotations

import asyncio
import dataclasses
import json
import os
import subprocess
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml
from rich.console import Console
from rich.progress import (
    BarColumn,
    MofNCompleteColumn,
    Progress,
    SpinnerColumn,
    TextColumn,
    TimeElapsedColumn,
    TimeRemainingColumn,
)

from .config import RunConfig
from .datasets.loader import Pair, generate_pydantic_model, load_pairs
from .grading import grade
from .implementations.base import CallContext, Implementation, RawResult
from .models import Model, load_models
from .pricing import cost_usd
from .results import ResultsStore, TrialRow

console = Console()


# ─────────────────────────────────────────────────────────────────────────────
# Implementation registry
# ─────────────────────────────────────────────────────────────────────────────


def _all_implementations() -> list[Implementation]:
    impls: list[Implementation] = []
    for sub in ("vanilla", "frameworks", "format_prompt"):
        try:
            import importlib

            mod = importlib.import_module(f"benchmark.implementations.{sub}")
            impls.extend(mod.registry())
        except Exception as exc:
            console.print(f"[yellow]Warning:[/] could not load {sub} implementations: {exc}")
    return impls


# ─────────────────────────────────────────────────────────────────────────────
# Cell definition
# ─────────────────────────────────────────────────────────────────────────────


@dataclass
class Cell:
    impl: Implementation
    model: Model
    pair: Pair
    trial_idx: int


# ─────────────────────────────────────────────────────────────────────────────
# Main entry point
# ─────────────────────────────────────────────────────────────────────────────


def run_benchmark(cfg: RunConfig) -> None:
    asyncio.run(_async_run(cfg))


async def _async_run(cfg: RunConfig) -> None:
    # Load registry
    all_impls = _all_implementations()
    all_models = load_models(cfg.models_yaml)
    all_pairs = load_pairs(cfg.pairs_yaml)

    providers_cfg = yaml.safe_load(Path(cfg.providers_yaml).read_text()).get("providers", {})

    # Apply filters
    impls = _filter_impls(all_impls, cfg.impls)
    models = _filter_models_cfg(all_models, cfg.models)
    pairs = _filter_pairs(all_pairs, cfg.levels, cfg.pairs)

    if not impls:
        console.print("[red]No implementations selected.[/]")
        return
    if not models:
        console.print("[red]No models selected.[/]")
        return
    if not pairs:
        console.print("[red]No pairs selected.[/]")
        return

    console.print(
        f"[bold]Run matrix:[/] {len(impls)} impls × {len(models)} models "
        f"× {len(pairs)} pairs × {cfg.trials} trials = "
        f"[bold]{len(impls) * len(models) * len(pairs) * cfg.trials}[/] calls"
    )

    # Build cells
    store = ResultsStore(cfg.results_db)
    run_id = str(uuid.uuid4())[:8]
    git_sha = _git_sha()
    store.start_run(run_id, cfg.name, git_sha, json.dumps(dataclasses.asdict(cfg), default=str))

    completed = store.completed_cells() if cfg.resume else set()

    cells: list[Cell] = []
    for impl in impls:
        for model in models.values():
            for pair in pairs:
                # Skip if impl doesn't support this provider (framework support matrix)
                if hasattr(impl, "provider") and impl.provider != "multi":
                    if impl.provider != model.provider:
                        continue
                for trial_idx in range(cfg.trials):
                    key = (impl.name, model.id, pair.id, trial_idx)
                    if cfg.resume and key in completed:
                        continue
                    cells.append(Cell(impl=impl, model=model, pair=pair, trial_idx=trial_idx))

    if not cells:
        console.print("[green]All cells already completed. Nothing to run.[/]")
        return

    # Build per-provider semaphores
    semaphores: dict[str, asyncio.Semaphore] = {}
    for provider_name, pcfg in providers_cfg.items():
        limit = pcfg.get("concurrency", cfg.concurrency_per_provider)
        semaphores[provider_name] = asyncio.Semaphore(limit)

    # Cost ceiling tracker
    total_cost = [0.0]
    # Models that returned a permanent (non-retryable) auth/access error.
    # Once a model is added here, remaining queued cells skip the API call.
    permanent_failures: dict[str, str] = {}  # model_id → first error message

    with Progress(
        SpinnerColumn(),
        TextColumn("[bold blue]{task.description}"),
        BarColumn(),
        MofNCompleteColumn(),
        TimeElapsedColumn(),
        TimeRemainingColumn(),
        console=console,
    ) as progress:
        task_id = progress.add_task("Benchmarking", total=len(cells))
        sem = asyncio.Semaphore(256)  # global concurrency guard

        async def run_cell(cell: Cell) -> None:
            provider_name = cell.model.provider
            prov_sem = semaphores.get(
                provider_name, asyncio.Semaphore(cfg.concurrency_per_provider)
            )

            async with sem:
                # Skip without an API call if this model is permanently inaccessible.
                if cell.model.id in permanent_failures:
                    raw = RawResult(
                        raw_output=None,
                        tokens_in=None,
                        tokens_out=None,
                        t_start_ns=0,
                        t_first_chunk_ns=None,
                        t_end_ns=0,
                        error=f"skipped: {cell.model.id} has a permanent auth error — {permanent_failures[cell.model.id]}",
                    )
                    store.insert_trial(
                        TrialRow(
                            run_id=run_id,
                            impl=cell.impl.name,
                            provider=cell.model.provider,
                            model=cell.model.id,
                            pair_id=cell.pair.id,
                            level=cell.pair.level,
                            trial_idx=cell.trial_idx,
                            raw_output=None,
                            tokens_in=None,
                            tokens_out=None,
                            cost_usd=None,
                            total_ms=0,
                            ttft_ms=None,
                            retries=0,
                            provider_request_id=None,
                            error=raw.error,
                            schema_valid=False,
                            exact_match=False,
                            fields_correct=0,
                            fields_total=0,
                        )
                    )
                    progress.advance(task_id)
                    return

                pydantic_model = None
                if cell.impl.name.startswith("framework/"):
                    try:
                        pydantic_model = generate_pydantic_model(
                            cell.pair.schema_path,
                            cell.pair.pydantic_class_name,
                        )
                    except Exception as e:
                        console.print(
                            f"[yellow]Pydantic model generation failed for {cell.pair.id}: {e}[/]"
                        )

                ctx = CallContext(
                    model_id=cell.model.id,
                    provider_model_id=cell.model.provider_model_id,
                    provider=cell.model.provider,
                    document=cell.pair.load_doc(),
                    json_schema=cell.pair.load_schema(),
                    pydantic_model=pydantic_model,
                    schema_name=cell.pair.pydantic_class_name,
                    pair_id=cell.pair.id,
                    extra={"streaming": cfg.streaming},
                )

                # Acquire rate-limit semaphore BEFORE measuring latency
                async with prov_sem:
                    raw: RawResult = await _call_with_retry(cell.impl, ctx)

                if raw.error and _is_permanent_error(raw.error):
                    permanent_failures.setdefault(cell.model.id, raw.error.splitlines()[-1][:200])
                    console.print(
                        f"[yellow]Permanent auth error for {cell.model.id} — "
                        f"remaining cells will be skipped.[/]"
                    )

            # Grade outside semaphore — pure CPU
            gold = cell.pair.load_gold()
            schema = cell.pair.load_schema()
            prediction = (
                raw.raw_output
                if isinstance(raw.raw_output, dict)
                else _try_parse(raw.raw_output, cell.impl.name)
            )
            grading = grade(prediction, gold, schema)

            call_cost = cost_usd(cell.model, raw.tokens_in, raw.tokens_out)
            if call_cost:
                total_cost[0] += call_cost

            total_ms = (raw.t_end_ns - raw.t_start_ns) / 1_000_000
            ttft_ms = (
                ((raw.t_first_chunk_ns - raw.t_start_ns) / 1_000_000)
                if raw.t_first_chunk_ns
                else None
            )

            store.insert_trial(
                TrialRow(
                    run_id=run_id,
                    impl=cell.impl.name,
                    provider=cell.model.provider,
                    model=cell.model.id,
                    pair_id=cell.pair.id,
                    level=cell.pair.level,
                    trial_idx=cell.trial_idx,
                    raw_output=raw.raw_output,
                    tokens_in=raw.tokens_in,
                    tokens_out=raw.tokens_out,
                    cost_usd=call_cost,
                    total_ms=total_ms,
                    ttft_ms=ttft_ms,
                    retries=raw.retries,
                    provider_request_id=raw.provider_request_id,
                    error=raw.error,
                    schema_valid=grading.schema_valid,
                    exact_match=grading.exact_match,
                    fields_correct=grading.fields_correct,
                    fields_total=grading.fields_total,
                )
            )
            progress.advance(task_id)

            # Cost ceiling: log and let caller decide to abort; we check lazily
            if cfg.max_cost_usd and total_cost[0] > cfg.max_cost_usd:
                raise _CostCeilingExceeded(total_cost[0])

        # Run all cells concurrently, respecting per-provider semaphores
        tasks = [asyncio.create_task(run_cell(c)) for c in cells]
        try:
            await asyncio.gather(*tasks)
        except _CostCeilingExceeded as e:
            # Cancel remaining tasks
            for t in tasks:
                t.cancel()
            console.print(
                f"\n[red]Cost ceiling ${cfg.max_cost_usd:.2f} exceeded "
                f"(${e.cost:.2f} spent). Run stopped.[/]"
            )

    store.finish_run(run_id)
    console.print(f"\n[green]Done.[/] Run ID: {run_id} | Estimated cost: ${total_cost[0]:.4f}")

    # Print error summary
    import sqlite3 as _sqlite3

    con = _sqlite3.connect(cfg.results_db)
    errors = con.execute(
        "SELECT impl, model, error FROM trials WHERE run_id = ? AND error IS NOT NULL",
        (run_id,),
    ).fetchall()
    con.close()
    if errors:
        console.print(f"\n[yellow]Errors ({len(errors)} cells):[/]")
        for impl, model, err in errors:
            lines = [l for l in err.splitlines() if l.strip()]
            short = (lines[-1] if lines else err)[:300]
            console.print(f"  [red]✗[/] [bold]{impl}[/] / {model}: {short}")


# ─────────────────────────────────────────────────────────────────────────────
# Retry logic
# ─────────────────────────────────────────────────────────────────────────────

MAX_RETRIES = 3
RETRY_DELAYS = [2.0, 5.0, 15.0]  # seconds
RETRYABLE_SUBSTRINGS = ("429", "rate limit", "5xx", "500", "502", "503", "overloaded")


async def _call_with_retry(impl: Implementation, ctx: CallContext) -> RawResult:
    last: RawResult | None = None
    for attempt in range(MAX_RETRIES + 1):
        result = await impl.call(ctx)
        if not result.error or not _is_retryable(result.error):
            if attempt > 0:
                result = RawResult(
                    raw_output=result.raw_output,
                    tokens_in=result.tokens_in,
                    tokens_out=result.tokens_out,
                    t_start_ns=result.t_start_ns,
                    t_first_chunk_ns=result.t_first_chunk_ns,
                    t_end_ns=result.t_end_ns,
                    provider_request_id=result.provider_request_id,
                    error=result.error,
                    retries=attempt,
                )
            return result
        last = result
        if attempt < MAX_RETRIES:
            await asyncio.sleep(RETRY_DELAYS[attempt])
    # All retries exhausted
    last.retries = MAX_RETRIES  # type: ignore[union-attr]
    return last  # type: ignore[return-value]


def _is_retryable(error: str) -> bool:
    el = error.lower()
    return any(s in el for s in RETRYABLE_SUBSTRINGS)


PERMANENT_SUBSTRINGS = ("403", "permissiondenied", "permission_denied", "does not have access")


def _is_permanent_error(error: str) -> bool:
    el = error.lower().replace(" ", "")
    return any(s in el for s in PERMANENT_SUBSTRINGS)


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────


def _try_parse(text: Any, impl_name: str) -> dict | None:
    """For format-prompt impls, parse the raw text into a dict."""
    if not isinstance(text, str):
        return None
    fmt = impl_name.split("/")[-1] if impl_name.startswith("format/") else "json"
    try:
        from .parsers import parse

        result = parse(fmt, text)
        return result if isinstance(result, dict) else None
    except Exception:
        # Fall back to JSON
        try:
            import json

            return json.loads(text)
        except Exception:
            return None


def _filter_impls(all_impls: list[Implementation], names: list[str] | None) -> list[Implementation]:
    if names is None:
        return all_impls
    return [i for i in all_impls if i.name in names]


def _filter_models_cfg(all_models: dict[str, Model], ids: list[str] | None) -> dict[str, Model]:
    if ids is None:
        # Skip models whose API key isn't set
        env_map = {
            "anthropic": "ANTHROPIC_API_KEY",
            "openai": "OPENAI_API_KEY",
            "openai_responses": "OPENAI_API_KEY",
            "google": "GOOGLE_API_KEY",
            "groq": "GROQ_API_KEY",
            "together": "TOGETHER_API_KEY",
            "fireworks": "FIREWORKS_API_KEY",
            "openrouter": "OPENROUTER_API_KEY",
        }
        return {
            k: v for k, v in all_models.items() if os.environ.get(env_map.get(v.provider, ""), "")
        }
    return {k: v for k, v in all_models.items() if k in ids}


def _filter_pairs(all_pairs: list[Pair], levels: list[int], ids: list[str] | None) -> list[Pair]:
    pairs = [p for p in all_pairs if p.level in levels]
    if ids is not None:
        pairs = [p for p in pairs if p.id in ids]
    return pairs


def _git_sha() -> str | None:
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], text=True).strip()
    except Exception:
        return None


class _CostCeilingExceeded(Exception):
    def __init__(self, cost: float) -> None:
        self.cost = cost
        super().__init__(f"Cost ceiling exceeded: ${cost:.4f}")
