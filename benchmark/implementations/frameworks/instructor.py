"""Instructor framework implementation.

Uses `instructor.from_anthropic / from_openai / from_google` depending on the
provider in the CallContext. Instructor wraps the client and patches the SDK to
support Pydantic model responses.
"""

from __future__ import annotations

import time
import traceback
from typing import Any

from ..base import CallContext, Implementation, RawResult
from ..vanilla._utils import SYSTEM_PROMPT, require_env, safe_int


EXTRACTION_PROMPT = (
    "Extract the structured data from the following document.\n\n"
    "<document>\n{document}\n</document>"
)


class InstructorFramework:
    name = "framework/instructor"
    provider = "multi"   # determined per-call from ctx.provider
    supports_streaming = False  # Instructor's structured mode doesn't stream

    async def call(self, ctx: CallContext) -> RawResult:
        if ctx.pydantic_model is None:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="pydantic_model is required for the framework/instructor implementation",
            )

        try:
            import instructor
        except ImportError:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="instructor package not installed",
            )

        provider = ctx.provider
        t_start = time.perf_counter_ns()
        tokens_in: int | None = None
        tokens_out: int | None = None

        try:
            if provider == "anthropic":
                try:
                    import anthropic as _a
                    api_key = require_env("ANTHROPIC_API_KEY")
                except EnvironmentError as e:
                    return _env_error(str(e))
                client = instructor.from_anthropic(_a.AsyncAnthropic(api_key=api_key))
                response, completion = await client.chat.completions.create_with_completion(
                    model=ctx.provider_model_id,
                    max_tokens=4096,
                    system=SYSTEM_PROMPT,
                    messages=[{"role": "user", "content": EXTRACTION_PROMPT.format(document=ctx.document)}],
                    response_model=ctx.pydantic_model,
                )
                tokens_in = safe_int(getattr(completion.usage, "input_tokens", None))
                tokens_out = safe_int(getattr(completion.usage, "output_tokens", None))

            elif provider in ("openai", "groq", "together", "fireworks", "openrouter"):
                env_map = {
                    "openai": "OPENAI_API_KEY",
                    "groq": "GROQ_API_KEY",
                    "together": "TOGETHER_API_KEY",
                    "fireworks": "FIREWORKS_API_KEY",
                    "openrouter": "OPENROUTER_API_KEY",
                }
                base_url_map = {
                    "groq": "https://api.groq.com/openai/v1",
                    "together": "https://api.together.xyz/v1",
                    "fireworks": "https://api.fireworks.ai/inference/v1",
                    "openrouter": "https://openrouter.ai/api/v1",
                }
                try:
                    from openai import AsyncOpenAI
                    api_key = require_env(env_map[provider])
                except (ImportError, EnvironmentError) as e:
                    return _env_error(str(e))
                oa_kwargs: dict[str, Any] = {"api_key": api_key}
                if provider in base_url_map:
                    oa_kwargs["base_url"] = base_url_map[provider]
                client = instructor.from_openai(AsyncOpenAI(**oa_kwargs))
                response, completion = await client.chat.completions.create_with_completion(
                    model=ctx.provider_model_id,
                    messages=[
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {"role": "user", "content": EXTRACTION_PROMPT.format(document=ctx.document)},
                    ],
                    response_model=ctx.pydantic_model,
                )
                tokens_in = safe_int(getattr(completion.usage, "prompt_tokens", None))
                tokens_out = safe_int(getattr(completion.usage, "completion_tokens", None))

            elif provider == "google":
                try:
                    from google import genai as _g
                    api_key = require_env("GOOGLE_API_KEY")
                except (ImportError, EnvironmentError) as e:
                    return _env_error(str(e))
                client = instructor.from_genai(_g.Client(api_key=api_key), use_async=True)
                response, completion = await client.chat.completions.create_with_completion(
                    model=ctx.provider_model_id,
                    messages=[{"role": "user", "content": EXTRACTION_PROMPT.format(document=ctx.document)}],
                    response_model=ctx.pydantic_model,
                )
                tokens_in = safe_int(getattr(getattr(completion, "usage_metadata", None), "prompt_token_count", None))
                tokens_out = safe_int(getattr(getattr(completion, "usage_metadata", None), "candidates_token_count", None))
            else:
                return _env_error(f"Instructor: unsupported provider {provider!r}")

            t_end = time.perf_counter_ns()
            result_dict = response.model_dump() if hasattr(response, "model_dump") else dict(response)
            return RawResult(
                raw_output=result_dict,
                tokens_in=tokens_in, tokens_out=tokens_out,
                t_start_ns=t_start, t_first_chunk_ns=t_end, t_end_ns=t_end,
            )

        except Exception:
            t_end = time.perf_counter_ns()
            return RawResult(
                raw_output=None, tokens_in=tokens_in, tokens_out=tokens_out,
                t_start_ns=t_start, t_first_chunk_ns=None, t_end_ns=t_end,
                error=traceback.format_exc(limit=5),
            )


def _env_error(msg: str) -> RawResult:
    return RawResult(
        raw_output=None, tokens_in=None, tokens_out=None,
        t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0, error=msg,
    )


assert isinstance(InstructorFramework(), Implementation)
