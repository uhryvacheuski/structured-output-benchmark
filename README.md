# structured-output-benchmark

[![CI](https://github.com/grywaczewski/structured-output-benchmark/actions/workflows/ci.yml/badge.svg)](https://github.com/grywaczewski/structured-output-benchmark/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Python 3.11+](https://img.shields.io/badge/python-3.11+-blue.svg)](https://www.python.org/downloads/)

Compare latency, correctness, and cost of structured-output approaches across:

1. **Vanilla provider SDKs** — Anthropic, OpenAI, Google Gemini, Groq, Together, Fireworks, OpenRouter (each using the provider's native structured-output feature).
2. **Frameworks** — Instructor, Pydantic AI, LangChain (`with_structured_output`).
3. **Prompt-only formats** — JSON, YAML, XML, TOON, TOML, CSV, Markdown table, HTML (parsed and graded after the fact).

50 (document, schema) pairs across 5 difficulty levels. Default 5 trials per cell. Exact-match grading against a gold answer. Results are aggregated into a static leaderboard.

## Install

```bash
uv sync --extra all --extra dev
```

You only need the extras for providers/frameworks you want to test:

```bash
uv sync --extra anthropic --extra openai --extra instructor
```

## Configure

```bash
cp .env.example .env
```

Set the API keys you have. The benchmark will skip implementations whose provider key is missing.

```bash
ANTHROPIC_API_KEY=...
OPENAI_API_KEY=...
GOOGLE_API_KEY=...
GROQ_API_KEY=...
TOGETHER_API_KEY=...
FIREWORKS_API_KEY=...
OPENROUTER_API_KEY=...
```

## Usage

```bash
# Sanity-check pairs/schemas/gold
sob validate

# Print projected cost of a full run without calling any API
sob cost-estimate --config configs/full.yaml

# Smoke run: tiny matrix, real APIs, < $0.05
sob run --config configs/quick.yaml

# Full run, partial filters allowed
sob run --config configs/default.yaml \
        --levels 1,2 \
        --models claude-haiku-4-5,gpt-4.1-mini \
        --impls vanilla/anthropic,framework/instructor \
        --trials 5 --max-cost-usd 25 --resume

# Aggregate SQLite trials into site/data/results.json
sob report
```

## Leaderboard

See `site/` for the static leaderboard. After `sob report`, build the site:

```bash
cd site && pnpm install && pnpm build
```

The site is deployed to GitHub Pages from `main` via `.github/workflows/deploy.yml`.

## Documentation

- [`docs/methodology.md`](docs/methodology.md) — how latency is measured, how correctness is graded, dataset provenance.
- [`docs/budget.md`](docs/budget.md) — estimated cost of each run preset.
- [`docs/adding-a-model.md`](docs/adding-a-model.md) — how to add a model id from any provider.

## Contributing

Contributions are welcome — new models, new benchmark pairs, bug fixes, and site improvements. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for how to get started. Please read our [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before participating.

## Security

To report a security vulnerability, see [`SECURITY.md`](SECURITY.md).

## Author

Built by [Władysław Grywaczewski](https://wladek.dev).

## License

MIT © Władysław Grywaczewski
