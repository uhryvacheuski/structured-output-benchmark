"""Vanilla Anthropic SDK implementation.

Uses tool-use with a single forced tool whose input_schema is the pair's JSON Schema.
This is Anthropic's recommended path for guaranteed structured output.
"""

from __future__ import annotations

import time
import traceback
from typing import Any

from ..base import CallContext, Implementation, RawResult
from ._utils import SYSTEM_PROMPT, extraction_messages, require_env, safe_int


class AnthropicVanilla:
    name = "vanilla/anthropic"
    provider = "anthropic"
    supports_streaming = True

    async def call(self, ctx: CallContext) -> RawResult:
        try:
            import anthropic as _anthropic
        except ImportError:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="anthropic package not installed",
            )

        try:
            api_key = require_env("ANTHROPIC_API_KEY")
        except EnvironmentError as e:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error=str(e),
            )

        client = _anthropic.AsyncAnthropic(api_key=api_key)
        tool_name = "extract"
        tool_def = {
            "name": tool_name,
            "description": f"Extract {ctx.schema_name} from the document.",
            "input_schema": ctx.json_schema,
        }

        t_start = time.perf_counter_ns()
        t_first: int | None = None
        tokens_in: int | None = None
        tokens_out: int | None = None
        request_id: str | None = None

        try:
            if ctx.extra.get("streaming", True):
                extracted: dict[str, Any] | None = None
                async with client.messages.stream(
                    model=ctx.provider_model_id,
                    max_tokens=4096,
                    system=SYSTEM_PROMPT,
                    tools=[tool_def],
                    tool_choice={"type": "tool", "name": tool_name},
                    messages=extraction_messages(ctx.document),
                ) as stream:
                    async for event in stream:
                        if t_first is None:
                            t_first = time.perf_counter_ns()
                        _ = event  # consume stream
                    final = await stream.get_final_message()
                    request_id = final.id
                    tokens_in = safe_int(getattr(final.usage, "input_tokens", None))
                    tokens_out = safe_int(getattr(final.usage, "output_tokens", None))
                    for block in final.content:
                        if block.type == "tool_use" and block.name == tool_name:
                            extracted = dict(block.input)
                            break
            else:
                response = await client.messages.create(
                    model=ctx.provider_model_id,
                    max_tokens=4096,
                    system=SYSTEM_PROMPT,
                    tools=[tool_def],
                    tool_choice={"type": "tool", "name": tool_name},
                    messages=extraction_messages(ctx.document),
                )
                t_first = time.perf_counter_ns()
                request_id = response.id
                tokens_in = safe_int(getattr(response.usage, "input_tokens", None))
                tokens_out = safe_int(getattr(response.usage, "output_tokens", None))
                extracted = None
                for block in response.content:
                    if block.type == "tool_use" and block.name == tool_name:
                        extracted = dict(block.input)
                        break

            t_end = time.perf_counter_ns()
            return RawResult(
                raw_output=extracted,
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


assert isinstance(AnthropicVanilla(), Implementation)
