# Methodology

## What we measure

For every (implementation, model, pair, trial) cell we record:

| Metric | Type | Description |
|---|---|---|
| Total latency | ms | Wall-clock time of the SDK call only — see [Timing discipline](#timing-discipline). |
| TTFT | ms | Time-to-first-token — see [Timing discipline](#timing-discipline). |
| Schema-valid | 0/1 | Whether the output passes `jsonschema.validate()` against the pair's schema. |
| Exact-match | 0/1 | Whether every leaf field matches gold after normalization, **and** the output is schema-valid. |
| Fields correct | int | Count of leaf fields that match gold. |
| Fields total | int | Total leaf fields in the gold answer (the denominator for field accuracy). |
| Field accuracy | float | `fields_correct / fields_total`. |
| Tokens in | int | Prompt token count reported by the provider. |
| Tokens out | int | Completion token count reported by the provider. |
| Cost | USD | `(tokens_in × input_price + tokens_out × output_price) / 1_000_000`, using prices from `configs/models.yaml`. |
| Retries | int | Number of transient-error retries (429 / 5xx) before the first successful response. Excluded from latency. |
| Provider request id | str | The provider's own request identifier, recorded for traceability and debugging. |

### Total latency

`time.perf_counter_ns()` is captured immediately before and after the SDK call. On streaming paths the end timestamp is taken after the final chunk is consumed. Semaphore wait time, retry delays, and Pydantic-model generation are all excluded.

### TTFT (time to first token)

Captured at the first streamed chunk that carries content. `null` for non-streaming paths (all framework implementations) and for cells where the call errored before any chunk arrived.

### Schema-valid

`jsonschema.validate(prediction, schema)` using the `jsonschema` library. A result of `0` means either the model produced output that violates the schema's type, required-field, or enum constraints, or the output could not be parsed at all (format-prompt track only). Schema validity is a prerequisite for `exact_match = 1`.

### Exact-match

`1` if and only if:
1. `schema_valid = 1`, **and**
2. Every leaf field in the gold answer is present in the prediction and equals the gold value after normalization (see [Grading](#grading)), **and**
3. `fields_correct == fields_total` (no field is missing or wrong).

A single incorrect or missing field sets this to `0`. This is a strict all-or-nothing metric — use field accuracy for a more granular signal.

### Field accuracy

`fields_correct / fields_total`. Counts at the level of individual leaf values in the gold answer. An array-length mismatch counts all the gold array's leaves as wrong. Nested objects are walked recursively; intermediate object nodes are not counted, only their scalar leaves.

### Tokens in / out

Provider-reported counts are used verbatim. Providers that do not report token counts (some OpenRouter backends) record `null`; no fallback estimation is applied.

### Cost

```
cost_usd = (tokens_in * input_per_mtok + tokens_out * output_per_mtok) / 1_000_000
```

Prices are taken from `configs/models.yaml`. Cells with `null` token counts record `null` cost. The runner accumulates cost in real time and stops scheduling new cells if `--max-cost-usd` is exceeded.

### Retries

Incremented each time the SDK call returns a 429 or 5xx error and the runner sleeps before retrying (delays: 2 s, 5 s, 15 s; max 3 retries). The latency recorded is only for the final successful call — retry delays are not included.

## Timing discipline

The runner uses `asyncio` with per-provider semaphores honoring documented RPM/TPM
limits. Latency is measured **around the SDK call only**, never including the time
spent waiting for the semaphore. If we measured the semaphore wait too, a faster
provider with a lower concurrency cap would falsely look slow. Retries on transient
errors are also excluded from latency stats; retry counts are reported separately.

## Implementation details

Each implementation receives the same document and JSON Schema. What differs is how it asks the model to return structured data.

### Vanilla provider SDKs

Every vanilla implementation uses a shared system prompt and a minimal user message:

```
System: You are a precise information-extraction assistant.
        Extract the requested fields from the document.
        Only include information explicitly present in the document.
        Do not infer or hallucinate values.

User:   Extract the structured data from the following document.

        <document>
        {document}
        </document>
```

The structured-output mechanism is provider-specific:

| Implementation | API mechanism |
|---|---|
| `vanilla/anthropic` | Tool-use with a single forced tool (`tool_choice: {type: tool, name: extract}`). The tool's `input_schema` is set to the pair's JSON Schema. The model is guaranteed to produce a tool call. |
| `vanilla/openai` | `response_format: {type: json_schema, json_schema: {name, schema, strict: true}}`. The schema is passed as-is; OpenAI enforces it server-side. |
| `vanilla/google` | `GenerateContentConfig(response_mime_type="application/json", response_schema=<json_schema>)` via the `google-genai` SDK. |
| `vanilla/groq` | Same `json_schema` response format as OpenAI, routed to `api.groq.com/openai/v1`. |
| `vanilla/together` | Same `json_schema` response format, routed to `api.together.xyz/v1`. |
| `vanilla/fireworks` | Same `json_schema` response format, routed to `api.fireworks.ai/inference/v1`. |
| `vanilla/openrouter` | Same `json_schema` response format, routed to `openrouter.ai/api/v1`. Adds `HTTP-Referer` and `X-Title` headers. JSON Schema enforcement depends on the underlying model. |

All vanilla implementations support streaming; TTFT is measured.

### Framework implementations

Frameworks require a Pydantic model generated at runtime from the pair's JSON Schema (via `datamodel-code-generator`). The same system and user prompts as vanilla are used. Frameworks do **not** stream — TTFT is `null` for all framework cells.

**`framework/instructor`**

Wraps the native SDK client with `instructor.from_anthropic()`, `instructor.from_openai()`, or `instructor.from_genai()`. Calls `create_with_completion(response_model=<PydanticModel>)`. Instructor internally selects the best structured-output mode per provider:

- Anthropic → tool-use (same mechanism as `vanilla/anthropic`)
- OpenAI / Groq / Together / Fireworks / OpenRouter → `json_schema` response format or function calling
- Google → native `response_schema`

**`framework/pydantic_ai`**

Creates a `pydantic_ai.Agent(model=<model_string>, result_type=<PydanticModel>)` and calls `agent.run()`. Provider model strings are mapped as `anthropic:<id>`, `openai:<id>`, `google-gla:<id>`, `groq:<id>`. OpenRouter models are exposed as `openai:<id>` against the OpenRouter base URL.

**`framework/langchain`**

Builds a provider-specific `ChatLLM` (`ChatAnthropic`, `ChatOpenAI`, `ChatGoogleGenerativeAI`, `ChatGroq`) and calls `.with_structured_output(<PydanticModel>)`. The chain is `ChatPromptTemplate | structured_llm`. Token counts are not available through LangChain's interface and are recorded as `null`.

### Format-prompt implementations

See [Format-prompt template](#format-prompt-template) below for the exact prompt. The 8 format variants share identical system and user structure; only the format instructions block changes. All route through the OpenAI Chat Completions API against an OpenAI-compatible endpoint. The raw text response is parsed by `benchmark/parsers/<format>.py` and then graded.

| Implementation | Parser | What is sent to the model |
|---|---|---|
| `format/json` | `json_parser` | Standard JSON instructions |
| `format/yaml` | `yaml_parser` | YAML key-value instructions |
| `format/xml` | `xml_parser` | XML tag instructions |
| `format/toon` | `toon_parser` | TOON syntax rules (see parser docstring) |
| `format/toml` | `toml_parser` | TOML key-value instructions |
| `format/csv` | `csv_parser` | CSV with header row instructions |
| `format/markdown_table` | `markdown_table_parser` | Markdown table instructions |
| `format/html` | `html_parser` | HTML table/list instructions |

Unlike vanilla and framework tracks, the model has no schema enforcement — it can produce any text. The parser attempts to recover structured data; a parse failure results in `schema_valid=0`, `exact_match=0`, and `fields_correct=0/N`.

## Grading

Grading walks the gold answer recursively and compares each leaf value to the corresponding value in the prediction. There is **no LLM judge** — every comparison is deterministic.

### Normalization rules

| Value type | Rule |
|---|---|
| String | NFC Unicode normalization + strip leading/trailing whitespace. Case is preserved. |
| Integer / float | Compared numerically: `1 == 1.0`. A string prediction is coerced to the gold's numeric type before comparison (`"1"` == `1`). |
| Boolean | Compared strictly as booleans. `True != 1` and `False != 0` — type matters. |
| Null | Equal only to `None`. A missing key is treated as `None`. |
| Array (uniqueItems: true) | Order-insensitive: each gold element is looked up in the prediction list by normalized value. Each element can only match once. |
| Array (default) | Order-sensitive: compared element-by-element at the same index. An array whose length differs from gold has all its leaves counted as wrong. |
| Object | Recursed. Intermediate object nodes are not counted as fields — only scalar leaves are. |

### What counts as a "field"

A field is a scalar leaf in the gold answer: a string, number, boolean, or null. Intermediate object keys and array brackets are structural and are not counted. For example, `{"address": {"city": "Paris", "zip": "75001"}}` has two fields: `address.city` and `address.zip`.

### Example

The same gold answer is used across all 5 cases below to show how different model outputs score.

**Gold answer** (9 leaf fields: `vendor`, `total`, `currency`, and 3 fields x 2 line items):

```json
{
  "vendor": "Acme Corp",
  "total": 142.50,
  "currency": "USD",
  "line_items": [
    { "description": "Widget A", "qty": 3, "unit_price": 29.50 },
    { "description": "Widget B", "qty": 1, "unit_price": 53.50 }
  ]
}
```

---

**Case 1 — perfect output** `field_accuracy=1.00  exact_match=1`

Model output exactly matches gold. All 9 fields correct, schema valid.

---

**Case 2 — one field wrong, one missing** `field_accuracy=0.78  exact_match=0`

```json
{
  "vendor": "Acme Corp",
  "total": 142.50,
  "currency": null,
  "line_items": [
    { "description": "Widget A", "qty": 3, "unit_price": 25.00 },
    { "description": "Widget B", "qty": 1, "unit_price": 53.50 }
  ]
}
```

| Field | Gold | Prediction | Match |
|---|---|---|---|
| `vendor` | `"Acme Corp"` | `"Acme Corp"` | yes |
| `total` | `142.50` | `142.50` | yes |
| `currency` | `"USD"` | `null` | **no** |
| `line_items[0].description` | `"Widget A"` | `"Widget A"` | yes |
| `line_items[0].qty` | `3` | `3` | yes |
| `line_items[0].unit_price` | `29.50` | `25.00` | **no** |
| `line_items[1].description` | `"Widget B"` | `"Widget B"` | yes |
| `line_items[1].qty` | `1` | `1` | yes |
| `line_items[1].unit_price` | `53.50` | `53.50` | yes |

7/9 correct. One field wrong, one null.

---

**Case 3 — numeric type coercion** `field_accuracy=1.00  exact_match=1`

```json
{
  "vendor": "Acme Corp",
  "total": "142.5",
  "currency": "USD",
  "line_items": [
    { "description": "Widget A", "qty": 3, "unit_price": 29.50 },
    { "description": "Widget B", "qty": 1, "unit_price": 53.50 }
  ]
}
```

`total` is the string `"142.5"` but gold is float `142.5`. The grader coerces the string to float before comparing — they are equal. All 9 fields count as correct.

---

**Case 4 — array length mismatch** `field_accuracy=0.33  exact_match=0`

```json
{
  "vendor": "Acme Corp",
  "total": 142.50,
  "currency": "USD",
  "line_items": [
    { "description": "Widget A", "qty": 3, "unit_price": 29.50 }
  ]
}
```

`line_items` has 1 item, gold has 2. The grader does not attempt element-level comparison — all 6 leaves inside `line_items` are immediately counted as wrong. Only `vendor`, `total`, `currency` score. 3/9 correct.

---

**Case 5 — all values right but schema invalid** `field_accuracy=1.00  exact_match=0`

```json
{
  "vendor": "Acme Corp",
  "total": 142.50,
  "currency": "USD",
  "line_items": [
    { "description": "Widget A", "qty": "3", "unit_price": 29.50 },
    { "description": "Widget B", "qty": "1", "unit_price": 53.50 }
  ]
}
```

`qty` fields are strings instead of integers. `jsonschema.validate()` fails (`schema_valid=0`), so `exact_match` is forced to 0. However, grading still runs and numeric coercion still applies — `"3"` coerces to `3` — so `field_accuracy` stays 1.00. Schema validity is a hard gate for `exact_match` only.

### Consequences for pair design

A paraphrased free-text answer is marked wrong even if semantically correct. Pair authors should use fields with one canonical answer — numbers, enums, dates as strings in a fixed format, or verbatim identifiers — so that grading remains deterministic.

## Dataset provenance

All 50 pairs are listed in `data/pairs.yaml`. Every pair carries a `tags` list; pairs
tagged `synthetic` were authored specifically for this benchmark. The 5 difficulty tiers:

| Level | Description                              | Pairs | Approx. leaf fields |
|------:|------------------------------------------|------:|--------------------:|
| 1     | Flat schema, short document              |    10 | 5–8                 |
| 2     | One level of nesting + small arrays      |    10 | 10–15               |
| 3     | Multi-section documents, several arrays  |    10 | 20–35               |
| 4     | Long-form legal/financial documents      |    10 | 35–60               |
| 5     | Complex multi-party / cross-referenced   |    10 | 60+                 |

Fields that require free-text paraphrasing are avoided; gold values are numbers, dates,
enums, or verbatim identifiers so grading is fully deterministic.

## Format-prompt template

The `format/*` implementations send a plain chat completion (no structured-output feature). The system prompt and user message are identical across all format variants; only the `{format_instructions}` block changes.

**System prompt**

```
You are a precise information-extraction assistant.
Extract the requested fields from the document and respond ONLY in the specified format.
Do not add explanations, markdown prose, or anything outside the requested format.
Do not infer or hallucinate values — only include information present in the document.
```

**User message**

```
Extract the structured data from the following document.

<document>
{document}
</document>

Target schema (JSON Schema):
```json
{json_schema}
```

{format_instructions}

Respond with ONLY the {FORMAT} output, nothing else.
```

`format_instructions` is the per-format block defined in each implementation (e.g. `benchmark/implementations/format_prompt/toon_fmt.py`). The raw text response is then parsed by the matching parser in `benchmark/parsers/` and graded against the gold answer.

## Trials and reporting

Default `N = 5` trials per cell. Reports surface median (signal) and p95 (tail).
Single-trial runs are supported but tail-latency numbers are dropped from the
leaderboard for cells with fewer than 3 successful trials.
