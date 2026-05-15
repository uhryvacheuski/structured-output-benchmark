"""Smoke test for the async runner against mocked implementations.

No real API keys are required. A fake implementation returns a canned correct
response; we verify that cells are executed, graded, and persisted.
"""

from __future__ import annotations

import json
import tempfile
import time
from pathlib import Path

import pytest

from benchmark.config import RunConfig
from benchmark.implementations.base import CallContext, RawResult
from benchmark.results import ResultsStore
from benchmark.runner import run_benchmark


# ---------------------------------------------------------------------------
# Fake implementation
# ---------------------------------------------------------------------------

CANNED_OUTPUT = {
    "store_name": "MAPLE GROVE COFFEE",
    "date": "2024-11-14",
    "subtotal_usd": 12.75,
    "tax_usd": 1.08,
    "tip_usd": 2.00,
    "total_usd": 15.83,
    "payment_method": "Credit Card",
    "transaction_id": "TXN-20241114-0094",
}


class FakeImpl:
    name = "vanilla/fake"
    provider = "multi"   # skip provider-match check in runner
    supports_streaming = False

    async def call(self, ctx: CallContext) -> RawResult:
        t = time.perf_counter_ns()
        return RawResult(
            raw_output=CANNED_OUTPUT,
            tokens_in=500,
            tokens_out=100,
            t_start_ns=t,
            t_first_chunk_ns=None,
            t_end_ns=t + 100_000_000,  # 100 ms
        )


# ---------------------------------------------------------------------------
# Helpers to build a minimal config pointing at temp DB
# ---------------------------------------------------------------------------

def _smoke_config(db_path: Path) -> RunConfig:
    return RunConfig(
        name="smoke",
        trials=1,
        levels=[1],
        models=["claude-haiku-4-5"],
        impls=["vanilla/fake"],
        pairs=["level1/receipt_coffee_01"],
        results_db=db_path,
        resume=False,
        streaming=False,
        max_cost_usd=None,
    )


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def test_runner_executes_and_stores(monkeypatch, tmp_path):
    """One cell completes; one trial row is written to results.db."""
    db_path = tmp_path / "results.db"
    cfg = _smoke_config(db_path)

    # Inject fake implementation into runner's registry
    import benchmark.runner as runner_mod
    monkeypatch.setattr(runner_mod, "_all_implementations", lambda: [FakeImpl()])

    run_benchmark(cfg)

    store = ResultsStore(db_path)
    import sqlite3
    con = sqlite3.connect(db_path)
    rows = con.execute("SELECT impl, model, pair_id, trial_idx FROM trials").fetchall()
    assert len(rows) == 1
    impl, model, pair_id, trial_idx = rows[0]
    assert impl == "vanilla/fake"
    assert pair_id == "level1/receipt_coffee_01"
    assert trial_idx == 0
    con.close()


def test_runner_resume_skips_completed(monkeypatch, tmp_path):
    """Running twice with --resume skips the already-completed cell."""
    db_path = tmp_path / "results.db"
    cfg = _smoke_config(db_path)
    cfg.resume = True

    call_count = [0]

    class CountingImpl(FakeImpl):
        async def call(self, ctx: CallContext) -> RawResult:
            call_count[0] += 1
            return await super().call(ctx)

    import benchmark.runner as runner_mod
    monkeypatch.setattr(runner_mod, "_all_implementations", lambda: [CountingImpl()])

    run_benchmark(cfg)
    first_count = call_count[0]
    run_benchmark(cfg)   # second run — should skip
    assert call_count[0] == first_count  # no new calls


def test_runner_grading_fields(monkeypatch, tmp_path):
    """Grading columns are populated in the DB after a successful run."""
    db_path = tmp_path / "results.db"
    cfg = _smoke_config(db_path)

    import benchmark.runner as runner_mod
    monkeypatch.setattr(runner_mod, "_all_implementations", lambda: [FakeImpl()])

    run_benchmark(cfg)

    import sqlite3
    con = sqlite3.connect(db_path)
    row = con.execute(
        "SELECT schema_valid, fields_correct, fields_total FROM trials"
    ).fetchone()
    con.close()
    schema_valid, fields_correct, fields_total = row
    assert schema_valid == 1
    assert fields_total > 0
