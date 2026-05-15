"""Base class for format-prompt implementations.

Each format-prompt implementation:
1. Builds a prompt asking the model to respond in its specific format.
2. Calls a vanilla provider SDK (no structured-output feature, plain text completion).
3. Returns the raw text in RawResult.raw_output.

The runner later calls parsers.<format>.parse(raw_output) to get a dict/list,
then grades against the gold answer. The implementation itself stays thin.
"""

from __future__ import annotations

import json
import os
import time
import traceback
from typing import Any

from ..base import CallContext, RawResult
from .._utils_fp import SYSTEM_PROMPT_FP, build_format_prompt, safe_int


_PROVIDER_ENV = {
    "openai": "OPENAI_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY",
    "google": "GOOGLE_API_KEY",
    "groq": "GROQ_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
}

_PROVIDER_BASE_URL = {
    "openrouter": "https://openrouter.ai/api/v1",
}


class FormatPromptBase:
    """Subclass and set: name, fmt (the format label), format_instructions."""

    name: str
    provider = "multi"
    fmt: str              # "json", "yaml", "xml", ...
    format_instructions: str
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

        env_var = _PROVIDER_ENV.get(ctx.provider, "OPENAI_API_KEY")
        api_key = os.environ.get(env_var, "")
        if not api_key:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error=f"{env_var} not set",
            )

        user_msg = build_format_prompt(
            document=ctx.document,
            json_schema=ctx.json_schema,
            format_instructions=self.format_instructions,
            fmt=self.fmt,
        )

        if ctx.provider == "anthropic":
            return await self._call_anthropic(api_key, ctx.provider_model_id, user_msg)

        base_url = _PROVIDER_BASE_URL.get(ctx.provider)
        client = AsyncOpenAI(api_key=api_key, **({"base_url": base_url} if base_url else {}))

        t_start = time.perf_counter_ns()
        t_first: int | None = None
        tokens_in: int | None = None
        tokens_out: int | None = None
        request_id: str | None = None

        try:
            streaming = ctx.extra.get("streaming", True)
            if streaming:
                collected: list[str] = []
                stream = await client.chat.completions.create(
                    model=ctx.provider_model_id,
                    messages=[
                        {"role": "system", "content": SYSTEM_PROMPT_FP},
                        {"role": "user", "content": user_msg},
                    ],
                    stream=True,
                    stream_options={"include_usage": True},
                )
                async for chunk in stream:
                    if t_first is None and chunk.choices:
                        t_first = time.perf_counter_ns()
                    if chunk.choices and chunk.choices[0].delta.content:
                        collected.append(chunk.choices[0].delta.content)
                    if chunk.usage:
                        tokens_in = safe_int(chunk.usage.prompt_tokens)
                        tokens_out = safe_int(chunk.usage.completion_tokens)
                raw_text = "".join(collected)
            else:
                response = await client.chat.completions.create(
                    model=ctx.provider_model_id,
                    messages=[
                        {"role": "system", "content": SYSTEM_PROMPT_FP},
                        {"role": "user", "content": user_msg},
                    ],
                )
                t_first = time.perf_counter_ns()
                raw_text = response.choices[0].message.content or ""
                request_id = response.id
                tokens_in = safe_int(getattr(response.usage, "prompt_tokens", None))
                tokens_out = safe_int(getattr(response.usage, "completion_tokens", None))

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

    async def _call_anthropic(self, api_key: str, model_id: str, user_msg: str) -> RawResult:
        try:
            import anthropic
        except ImportError:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="anthropic package not installed",
            )

        client = anthropic.AsyncAnthropic(api_key=api_key)
        t_start = time.perf_counter_ns()
        t_first: int | None = None
        tokens_in: int | None = None
        tokens_out: int | None = None

        try:
            collected: list[str] = []
            async with client.messages.stream(
                model=model_id,
                max_tokens=4096,
                system=SYSTEM_PROMPT_FP,
                messages=[{"role": "user", "content": user_msg}],
            ) as stream:
                async for text in stream.text_stream:
                    if t_first is None:
                        t_first = time.perf_counter_ns()
                    collected.append(text)
                final = await stream.get_final_message()
                tokens_in = safe_int(final.usage.input_tokens)
                tokens_out = safe_int(final.usage.output_tokens)

            t_end = time.perf_counter_ns()
            return RawResult(
                raw_output="".join(collected),
                tokens_in=tokens_in, tokens_out=tokens_out,
                t_start_ns=t_start, t_first_chunk_ns=t_first, t_end_ns=t_end,
            )
        except Exception:
            t_end = time.perf_counter_ns()
            return RawResult(
                raw_output=None, tokens_in=tokens_in, tokens_out=tokens_out,
                t_start_ns=t_start, t_first_chunk_ns=t_first, t_end_ns=t_end,
                error=traceback.format_exc(limit=5),
            )
