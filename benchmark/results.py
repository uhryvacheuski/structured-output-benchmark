"""SQLite-backed result store.

Each row is one trial — the smallest unit of measurement. Aggregation (medians, p95,
accuracy, cost rollups) happens later in `report.py`. Resume support is just "skip
(impl, model, pair_id, trial_idx) tuples that already have a non-error row".
"""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Iterator


class _CustomEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, (date, datetime)):
            return obj.isoformat()
        return super().default(obj)


SCHEMA = """
CREATE TABLE IF NOT EXISTS trials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    impl TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    pair_id TEXT NOT NULL,
    level INTEGER NOT NULL,
    trial_idx INTEGER NOT NULL,

    -- Raw outcome
    raw_output TEXT,            -- JSON-encoded if dict, else verbatim string
    tokens_in INTEGER,
    tokens_out INTEGER,
    cost_usd REAL,
    total_ms REAL,
    ttft_ms REAL,
    retries INTEGER DEFAULT 0,
    provider_request_id TEXT,
    error TEXT,

    -- Grading
    schema_valid INTEGER,       -- 0/1, NULL if not yet graded
    exact_match INTEGER,        -- 0/1
    fields_correct INTEGER,
    fields_total INTEGER,

    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_trials_cell ON trials(impl, model, pair_id, trial_idx);
CREATE INDEX IF NOT EXISTS idx_trials_run ON trials(run_id);

CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY,
    config_name TEXT NOT NULL,
    git_sha TEXT,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT,
    config_json TEXT
);
"""


@dataclass(slots=True)
class TrialRow:
    run_id: str
    impl: str
    provider: str
    model: str
    pair_id: str
    level: int
    trial_idx: int
    raw_output: str | dict | None
    tokens_in: int | None
    tokens_out: int | None
    cost_usd: float | None
    total_ms: float
    ttft_ms: float | None
    retries: int
    provider_request_id: str | None
    error: str | None
    schema_valid: bool | None
    exact_match: bool | None
    fields_correct: int | None
    fields_total: int | None


class ResultsStore:
    def __init__(self, db_path: Path | str) -> None:
        self.db_path = Path(db_path)
        self._init()

    def _init(self) -> None:
        with self._conn() as conn:
            conn.executescript(SCHEMA)

    @contextmanager
    def _conn(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def insert_trial(self, row: TrialRow) -> None:
        raw_out = row.raw_output
        if isinstance(raw_out, (dict, list)):
            raw_out = json.dumps(raw_out, ensure_ascii=False, cls=_CustomEncoder)
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO trials (
                    run_id, impl, provider, model, pair_id, level, trial_idx,
                    raw_output, tokens_in, tokens_out, cost_usd, total_ms, ttft_ms,
                    retries, provider_request_id, error,
                    schema_valid, exact_match, fields_correct, fields_total
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    row.run_id, row.impl, row.provider, row.model, row.pair_id, row.level, row.trial_idx,
                    raw_out, row.tokens_in, row.tokens_out, row.cost_usd, row.total_ms, row.ttft_ms,
                    row.retries, row.provider_request_id, row.error,
                    int(row.schema_valid) if row.schema_valid is not None else None,
                    int(row.exact_match) if row.exact_match is not None else None,
                    row.fields_correct, row.fields_total,
                ),
            )

    def completed_cells(self) -> set[tuple[str, str, str, int]]:
        """(impl, model, pair_id, trial_idx) tuples already persisted without error."""
        with self._conn() as conn:
            cur = conn.execute(
                "SELECT impl, model, pair_id, trial_idx FROM trials WHERE error IS NULL"
            )
            return set(cur.fetchall())

    def start_run(self, run_id: str, config_name: str, git_sha: str | None, config_json: str) -> None:
        with self._conn() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO runs (run_id, config_name, git_sha, config_json) VALUES (?,?,?,?)",
                (run_id, config_name, git_sha, config_json),
            )

    def finish_run(self, run_id: str) -> None:
        with self._conn() as conn:
            conn.execute(
                "UPDATE runs SET finished_at = datetime('now') WHERE run_id = ?", (run_id,)
            )
