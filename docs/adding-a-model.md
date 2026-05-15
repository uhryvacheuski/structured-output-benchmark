# Adding a model

## 1. Add the model to `configs/models.yaml`

```yaml
- id: my-model-id          # used in CLI --models flag and leaderboard
  provider: openai          # anthropic | openai | google | groq | together | fireworks | openrouter
  provider_model_id: gpt-5  # the actual ID sent to the API
  pricing:
    input_per_mtok: 2.50
    output_per_mtok: 10.00
```

`provider_model_id` is what goes into the API call; `id` is the short label displayed on the leaderboard and used in `--models` filters.

## 2. Set the API key environment variable

The key name per provider:

| Provider    | Environment variable  |
|-------------|-----------------------|
| anthropic   | `ANTHROPIC_API_KEY`   |
| openai      | `OPENAI_API_KEY`      |
| google      | `GOOGLE_API_KEY`      |
| groq        | `GROQ_API_KEY`        |
| together    | `TOGETHER_API_KEY`    |
| fireworks   | `FIREWORKS_API_KEY`   |
| openrouter  | `OPENROUTER_API_KEY`  |

Models whose API key is absent are automatically skipped when running without `--models`.

## 3. (Optional) Tune rate limits

If your account tier allows higher concurrency, update `configs/providers.yaml`:

```yaml
providers:
  openai:
    rpm: 10000
    tpm: 2000000
    concurrency: 20
```

## 4. Run a quick smoke test

```bash
sob run --config configs/quick.yaml --models my-model-id
```

## Using OpenRouter for any model

Any model accessible via OpenRouter can be added with `provider: openrouter` and
`provider_model_id: <openrouter-slug>` (e.g. `meta-llama/llama-3.3-70b-instruct`).
OpenRouter uses the OpenAI-compatible API so no additional implementation is needed.

```yaml
- id: llama-3.3-70b-or
  provider: openrouter
  provider_model_id: meta-llama/llama-3.3-70b-instruct
  pricing:
    input_per_mtok: 0.59
    output_per_mtok: 0.79
```

## Framework support

Not every framework supports every provider:

| Framework   | Supported providers                                          |
|-------------|--------------------------------------------------------------|
| Instructor  | anthropic, openai, google, groq, together, fireworks, openrouter |
| Pydantic AI | anthropic, openai, google, groq                              |
| LangChain   | anthropic, openai, google, groq, together, fireworks, openrouter |

Models on unsupported providers are skipped for that framework track and a warning is printed.
