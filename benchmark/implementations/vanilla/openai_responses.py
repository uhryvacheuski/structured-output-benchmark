"""OpenAI Responses API implementation.

Uses client.responses.create() / client.responses.stream() with text.format
for structured output. Required for reasoning-heavy "pro" models (gpt-5.4-pro,
gpt-5.5-pro) that are not available on the Chat Completions endpoint.

Registered under provider="openai_responses" so the runner only pairs it with
models that explicitly declare that provider — regular chat-completions models
are not affected.
"""

from __future__ import annotations

import os
import time
import traceback

from ..base import CallContext, Implementation, RawResult
from ._utils import SYSTEM_PROMPT, safe_int


class OpenAIResponsesVanilla:
    name = "vanilla/openai-responses"
    provider = "openai_responses"
    supports_streaming = True

    async def call(self, ctx: CallContext) -> RawResult:
        try:
            from openai import AsyncOpenAI
        except ImportError:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="openai package not installed",
            )

        api_key = os.environ.get("OPENAI_API_KEY", "")
        if not api_key:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="OPENAI_API_KEY not set",
            )

        client = AsyncOpenAI(api_key=api_key)

        input_text = (
            f"Extract the structured data from the following document.\n\n"
            f"<document>\n{ctx.document}\n</document>"
        )
        text_format = {
            "type": "json_schema",
            "name": ctx.schema_name,
            "schema": ctx.json_schema,
            "strict": True,
        }

        t_start = time.perf_counter_ns()
        t_first: int | None = None
        tokens_in: int | None = None
        tokens_out: int | None = None
        request_id: str | None = None

        try:
            streaming = ctx.extra.get("streaming", True)

            if streaming:
                collected: list[str] = []
                async with client.responses.stream(
                    model=ctx.provider_model_id,
                    instructions=SYSTEM_PROMPT,
                    input=input_text,
                    text={"format": text_format},
                ) as stream:
                    async for text in stream.text_stream:
                        if t_first is None:
                            t_first = time.perf_counter_ns()
                        collected.append(text)
                    final = await stream.get_final_response()
                raw_text = "".join(collected) or (final.output_text or "")
                request_id = final.id
                tokens_in = safe_int(getattr(final.usage, "input_tokens", None))
                tokens_out = safe_int(getattr(final.usage, "output_tokens", None))
            else:
                response = await client.responses.create(
                    model=ctx.provider_model_id,
                    instructions=SYSTEM_PROMPT,
                    input=input_text,
                    text={"format": text_format},
                )
                t_first = time.perf_counter_ns()
                raw_text = response.output_text or ""
                request_id = response.id
                tokens_in = safe_int(getattr(response.usage, "input_tokens", None))
                tokens_out = safe_int(getattr(response.usage, "output_tokens", None))

            t_end = time.perf_counter_ns()
            return RawResult(
                raw_output=raw_text,
                tokens_in=tokens_in, tokens_out=tokens_out,
                t_start_ns=t_start, t_first_chunk_ns=t_first, t_end_ns=t_end,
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


assert isinstance(OpenAIResponsesVanilla(), Implementation)
