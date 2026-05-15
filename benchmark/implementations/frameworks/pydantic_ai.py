"""Pydantic AI framework implementation."""

from __future__ import annotations

import time
import traceback

from ..base import CallContext, Implementation, RawResult
from ..vanilla._utils import require_env, safe_int


EXTRACTION_PROMPT = (
    "Extract the structured data from the following document.\n\n"
    "<document>\n{document}\n</document>"
)


class PydanticAIFramework:
    name = "framework/pydantic_ai"
    provider = "multi"
    supports_streaming = False

    async def call(self, ctx: CallContext) -> RawResult:
        if ctx.pydantic_model is None:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="pydantic_model required for pydantic_ai framework",
            )

        try:
            from pydantic_ai import Agent
        except ImportError:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="pydantic-ai package not installed",
            )

        provider = ctx.provider
        model_arg = _build_model(provider, ctx.provider_model_id)
        if model_arg is None:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error=f"pydantic_ai: unsupported provider {provider!r}",
            )

        t_start = time.perf_counter_ns()
        tokens_in: int | None = None
        tokens_out: int | None = None

        try:
            agent: Agent = Agent(
                model=model_arg,
                output_type=ctx.pydantic_model,
                system_prompt=(
                    "You are a precise information-extraction assistant. "
                    "Extract the requested fields from the document."
                ),
            )
            result = await agent.run(EXTRACTION_PROMPT.format(document=ctx.document))
            t_end = time.perf_counter_ns()

            usage = getattr(result, "usage", None)
            if usage:
                tokens_in = safe_int(getattr(usage, "request_tokens", None))
                tokens_out = safe_int(getattr(usage, "response_tokens", None))

            data = result.output
            result_dict = data.model_dump() if hasattr(data, "model_dump") else dict(data)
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


def _build_model(provider: str, model_id: str):
    """Return a pydantic-ai model string or model object for the given provider."""
    import os
    if provider == "openrouter":
        from pydantic_ai.models.openai import OpenAIModel
        from pydantic_ai.providers.openai import OpenAIProvider
        return OpenAIModel(
            model_id,
            provider=OpenAIProvider(
                base_url="https://openrouter.ai/api/v1",
                api_key=os.environ.get("OPENROUTER_API_KEY") or "not-set",
            ),
        )
    mapping = {
        "anthropic": f"anthropic:{model_id}",
        "openai": f"openai:{model_id}",
        "google": f"google-gla:{model_id}",
        "groq": f"groq:{model_id}",
    }
    return mapping.get(provider)


assert isinstance(PydanticAIFramework(), Implementation)
