import os

from ..base import CallContext, Implementation, RawResult
from ._openai_compat import OpenAICompatVanilla


class OpenRouterVanilla(OpenAICompatVanilla):
    name = "vanilla/openrouter"
    provider = "openrouter"
    env_var = "OPENROUTER_API_KEY"
    base_url = "https://openrouter.ai/api/v1"
    # OpenRouter proxies many providers; json_schema support depends on the underlying
    # model. Default to True; individual failures will surface as errors in results.
    supports_json_schema_format = True

    async def call(self, ctx: CallContext) -> RawResult:
        # Inject OpenRouter-specific headers via the openai client default_headers.
        # We achieve this by temporarily patching the async client via httpx.
        import httpx
        try:
            from openai import AsyncOpenAI
            import time, traceback
            from ._utils import SYSTEM_PROMPT, extraction_messages, safe_int
        except ImportError as e:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error=str(e),
            )

        api_key = os.environ.get(self.env_var, "")
        if not api_key:
            return RawResult(
                raw_output=None, tokens_in=None, tokens_out=None,
                t_start_ns=0, t_first_chunk_ns=None, t_end_ns=0,
                error=f"Environment variable {self.env_var!r} is not set.",
            )

        client = AsyncOpenAI(
            api_key=api_key,
            base_url=self.base_url,
            default_headers={
                "HTTP-Referer": "https://github.com/structured-output-benchmark",
                "X-Title": "structured-output-benchmark",
            },
        )

        t_start = time.perf_counter_ns()
        t_first: int | None = None
        tokens_in: int | None = None
        tokens_out: int | None = None
        request_id: str | None = None

        try:
            response_format = {
                "type": "json_schema",
                "json_schema": {
                    "name": ctx.schema_name,
                    "schema": ctx.json_schema,
                    "strict": True,
                },
            }
            streaming = ctx.extra.get("streaming", True)

            if streaming:
                collected: list[str] = []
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
                        collected.append(chunk.choices[0].delta.content)
                    if chunk.usage:
                        tokens_in = safe_int(chunk.usage.prompt_tokens)
                        tokens_out = safe_int(chunk.usage.completion_tokens)
                raw_text = "".join(collected)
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


assert isinstance(OpenRouterVanilla(), Implementation)
