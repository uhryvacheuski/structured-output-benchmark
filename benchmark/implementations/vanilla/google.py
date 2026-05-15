"""Vanilla Google GenAI SDK implementation.

Uses the `response_schema` parameter for native structured output.
Requires `google-genai` package (not the older `google-generativeai`).
"""

from __future__ import annotations

import time
import traceback
from typing import Any

from ..base import CallContext, Implementation, RawResult
from ._utils import SYSTEM_PROMPT, require_env, safe_int


class GoogleVanilla:
    name = "vanilla/google"
    provider = "google"
    supports_streaming = True

    async def call(self, ctx: CallContext) -> RawResult:
        try:
            from google import genai as _genai
            from google.genai import types as _types
        except ImportError:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="google-genai package not installed",
            )

        try:
            api_key = require_env("GOOGLE_API_KEY")
        except EnvironmentError as e:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error=str(e),
            )

        client = _genai.Client(api_key=api_key)

        generation_config = _types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_schema=ctx.json_schema,
        )

        prompt = (
            f"Extract the structured data from the following document.\n\n"
            f"<document>\n{ctx.document}\n</document>"
        )

        t_start = time.perf_counter_ns()
        t_first: int | None = None
        tokens_in: int | None = None
        tokens_out: int | None = None

        try:
            streaming = ctx.extra.get("streaming", True)

            if streaming:
                collected: list[str] = []
                async for chunk in await client.aio.models.generate_content_stream(
                    model=ctx.provider_model_id,
                    contents=prompt,
                    config=generation_config,
                ):
                    if t_first is None:
                        t_first = time.perf_counter_ns()
                    if chunk.text:
                        collected.append(chunk.text)
                    if chunk.usage_metadata:
                        tokens_in = safe_int(getattr(chunk.usage_metadata, "prompt_token_count", None))
                        tokens_out = safe_int(getattr(chunk.usage_metadata, "candidates_token_count", None))
                raw_text = "".join(collected)
            else:
                response = await client.aio.models.generate_content(
                    model=ctx.provider_model_id,
                    contents=prompt,
                    config=generation_config,
                )
                t_first = time.perf_counter_ns()
                raw_text = response.text or ""
                if response.usage_metadata:
                    tokens_in = safe_int(getattr(response.usage_metadata, "prompt_token_count", None))
                    tokens_out = safe_int(getattr(response.usage_metadata, "candidates_token_count", None))

            t_end = time.perf_counter_ns()
            return RawResult(
                raw_output=raw_text,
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


assert isinstance(GoogleVanilla(), Implementation)
