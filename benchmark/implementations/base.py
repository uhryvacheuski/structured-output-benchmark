"""Core types shared by every implementation.

Every implementation (vanilla SDK / framework / format-prompt) returns a `RawResult`.
The runner — not the implementation — does parsing, validation, grading, and pricing.
Implementations stay small and the comparison stays fair.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol, runtime_checkable


@dataclass(slots=True)
class CallContext:
    """Everything an implementation needs to make one call."""

    model_id: str                  # canonical model id (e.g. "claude-haiku-4-5")
    provider_model_id: str         # provider-native id used in the API call
    provider: str                  # "anthropic", "openai", "google", "groq", "together", "fireworks", "openrouter"
    document: str                  # the input text the model must extract from
    json_schema: dict[str, Any]    # JSON Schema for the target object
    pydantic_model: type | None    # Pydantic model derived from json_schema (frameworks need this)
    schema_name: str               # human-readable name, e.g. "Invoice"
    pair_id: str                   # e.g. "level1/email_invoice_01"
    extra: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class RawResult:
    """The thinnest possible result envelope.

    Timestamps are monotonic ns from `time.perf_counter_ns()`. The runner converts to ms.
    `raw_output` is either the model's text (for prompt-only / json-text paths)
    or the structured object the framework/SDK already parsed for us.
    """

    raw_output: str | dict[str, Any] | None
    tokens_in: int | None
    tokens_out: int | None
    t_start_ns: int
    t_first_chunk_ns: int | None
    t_end_ns: int
    provider_request_id: str | None = None
    error: str | None = None
    retries: int = 0


@runtime_checkable
class Implementation(Protocol):
    """Every implementation under benchmark/implementations/** conforms to this."""

    name: str           # e.g. "vanilla/anthropic", "framework/instructor", "format/yaml"
    provider: str       # which provider this implementation calls under the hood
    supports_streaming: bool

    async def call(self, ctx: CallContext) -> RawResult: ...
