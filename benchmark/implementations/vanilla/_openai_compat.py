"""Base class for all OpenAI-compatible vanilla providers.

OpenAI, Groq, Together, Fireworks, and OpenRouter all expose the same
`response_format={"type": "json_schema", ...}` interface (or close enough).
Each concrete subclass just sets the class-level provider config.
"""

from __future__ import annotations

import os
import time
import traceback
from typing import Any

from ..base import CallContext, RawResult
from ._utils import SYSTEM_PROMPT, extraction_messages, safe_int


class OpenAICompatVanilla:
    """Subclass and set: name, provider, env_var, base_url (optional)."""

    name: str
    provider: str
    env_var: str
    base_url: str | None = None
    supports_streaming = True

    # Some providers (e.g. Groq) don't support json_schema response_format;
    # they support "json_object" mode only. Override to False for those.
    supports_json_schema_format = True

    async def call(self, ctx: CallContext) -> RawResult:
        try:
            from openai import AsyncOpenAI
        except ImportError:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="openai package not installed",
            )

        api_key = os.environ.get(self.env_var, "")
        if not api_key:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error=f"Environment variable {self.env_var!r} is not set.",
            )

        kwargs: dict[str, Any] = {"api_key": api_key}
        if self.base_url:
            kwargs["base_url"] = self.base_url

        client = AsyncOpenAI(**kwargs)

        t_start = time.perf_counter_ns()
        t_first: int | None = None
        tokens_in: int | None = None
        tokens_out: int | None = None
        request_id: str | None = None

        try:
            if self.supports_json_schema_format:
                response_format: dict[str, Any] = {
                    "type": "json_schema",
                    "json_schema": {
                        "name": ctx.schema_name,
                        "schema": ctx.json_schema,
                        "strict": True,
                    },
                }
            else:
                response_format = {"type": "json_object"}

            streaming = ctx.extra.get("streaming", True)

            if streaming:
                collected_chunks: list[str] = []
                stream = await client.chat.completions.create(
                    model=ctx.provider_model_id,
                    messages=[
                        {"role": "system", "content": SYSTEM_PROMPT},
                        *extraction_messages(ctx.document),
                    ],
                    response_format=response_format,
                    stream=True,
                    stream_options={"include_usage": True},
                )
                async for chunk in stream:
                    if t_first is None and chunk.choices:
                        t_first = time.perf_counter_ns()
                    if chunk.choices and chunk.choices[0].delta.content:
                        collected_chunks.append(chunk.choices[0].delta.content)
                    if chunk.usage:
                        tokens_in = safe_int(chunk.usage.prompt_tokens)
                        tokens_out = safe_int(chunk.usage.completion_tokens)
                raw_text = "".join(collected_chunks)
            else:
                response = await client.chat.completions.create(
                    model=ctx.provider_model_id,
                    messages=[
                        {"role": "system", "content": SYSTEM_PROMPT},
                        *extraction_messages(ctx.document),
                    ],
                    response_format=response_format,
                )
                t_first = time.perf_counter_ns()
                raw_text = response.choices[0].message.content or ""
                request_id = response.id
                tokens_in = safe_int(getattr(response.usage, "prompt_tokens", None))
                tokens_out = safe_int(getattr(response.usage, "completion_tokens", None))

            t_end = time.perf_counter_ns()
            return RawResult(
                raw_output=raw_text,
                tokens_in=tokens_in,
                tokens_out=tokens_out,
                t_start_ns=t_start,
                t_first_chunk_ns=t_first,
                t_end_ns=t_end,
                provider_request_id=request_id,
            )

        except Exception:
            t_end = time.perf_counter_ns()
            return RawResult(
                raw_output=None, tokens_in=tokens_in, tokens_out=tokens_out,
                t_start_ns=t_start, t_first_chunk_ns=t_first, t_end_ns=t_end,
                provider_request_id=request_id,
                error=traceback.format_exc(limit=5),
            )
