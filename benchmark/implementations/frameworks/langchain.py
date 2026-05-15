"""LangChain with_structured_output implementation."""

from __future__ import annotations

import time
import traceback

from ..base import CallContext, Implementation, RawResult
from ..vanilla._utils import SYSTEM_PROMPT, require_env, safe_int


EXTRACTION_PROMPT = "Extract the structured data from the following document.\n\n<document>\n{document}\n</document>"


class LangChainFramework:
    name = "framework/langchain"
    provider = "multi"
    supports_streaming = False

    async def call(self, ctx: CallContext) -> RawResult:
        if ctx.pydantic_model is None:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error="pydantic_model required for langchain framework",
            )

        t_start = time.perf_counter_ns()
        tokens_in: int | None = None
        tokens_out: int | None = None

        try:
            from langchain_core.prompts import ChatPromptTemplate

            llm = _build_llm(ctx.provider, ctx.provider_model_id)
            if llm is None:
                return RawResult(
                    raw_output=None, tokens_in=None, tokens_out=None,
                    t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                    error=f"langchain: unsupported provider {ctx.provider!r}",
                )

            structured_llm = llm.with_structured_output(ctx.pydantic_model)
            prompt = ChatPromptTemplate.from_messages([
                ("system", SYSTEM_PROMPT),
                ("human", EXTRACTION_PROMPT),
            ])
            chain = prompt | structured_llm

            result = await chain.ainvoke({"document": ctx.document})
            t_end = time.perf_counter_ns()
            result_dict = result.model_dump() if hasattr(result, "model_dump") else dict(result)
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


def _build_llm(provider: str, model_id: str):
    import os
    try:
        if provider == "anthropic":
            from langchain_anthropic import ChatAnthropic
            return ChatAnthropic(model=model_id, api_key=os.environ.get("ANTHROPIC_API_KEY", ""))

        if provider == "openai":
            from langchain_openai import ChatOpenAI
            return ChatOpenAI(model=model_id, api_key=os.environ.get("OPENAI_API_KEY", ""))

        if provider == "google":
            from langchain_google_genai import ChatGoogleGenerativeAI
            return ChatGoogleGenerativeAI(model=model_id, google_api_key=os.environ.get("GOOGLE_API_KEY", ""))

        if provider == "groq":
            from langchain_groq import ChatGroq
            return ChatGroq(model=model_id, api_key=os.environ.get("GROQ_API_KEY", ""))

        if provider == "openrouter":
            from langchain_openai import ChatOpenAI
            return ChatOpenAI(
                model=model_id,
                api_key=os.environ.get("OPENROUTER_API_KEY", ""),
                base_url="https://openrouter.ai/api/v1",
            )
    except ImportError:
        return None
    return None


assert isinstance(LangChainFramework(), Implementation)
