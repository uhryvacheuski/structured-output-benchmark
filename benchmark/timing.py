"""Timing helpers.

Discipline: latency is measured with `time.perf_counter_ns()` around the *wire call only*,
outside the rate-limit semaphore. This module exists so we never accidentally include
queueing or per-trial setup time in the published numbers.
"""

from __future__ import annotations

import time
from contextlib import contextmanager
from dataclasses import dataclass


@dataclass(slots=True)
class Timings:
    t_start_ns: int = 0
    t_first_chunk_ns: int | None = None
    t_end_ns: int = 0

    @property
    def total_ms(self) -> float:
        return (self.t_end_ns - self.t_start_ns) / 1_000_000

    @property
    def ttft_ms(self) -> float | None:
        if self.t_first_chunk_ns is None:
            return None
        return (self.t_first_chunk_ns - self.t_start_ns) / 1_000_000


@contextmanager
def measure() -> "Timings":
    t = Timings()
    t.t_start_ns = time.perf_counter_ns()
    try:
        yield t
    finally:
        t.t_end_ns = time.perf_counter_ns()


def mark_first_chunk(t: Timings) -> None:
    if t.t_first_chunk_ns is None:
        t.t_first_chunk_ns = time.perf_counter_ns()
