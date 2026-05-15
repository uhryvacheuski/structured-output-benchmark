# Contributing

Thank you for your interest in improving the benchmark. Contributions are welcome in several areas:

- **New (document, schema, gold) pairs** — expand the dataset
- **New model entries** in `configs/models.yaml`
- **Bug fixes and grading improvements**
- **Site / leaderboard UI improvements**

## Quick start

```bash
git clone https://github.com/grywaczewski/structured-output-benchmark
cd structured-output-benchmark
uv sync --extra all --extra dev
cp .env.example .env   # fill in the keys you want to test
```

Run the test suite to make sure everything is working before you start:

```bash
uv run pytest
uv run sob validate
```

## Adding a new model

See [`docs/adding-a-model.md`](docs/adding-a-model.md) for the full walkthrough. The short version:

1. Add an entry to `configs/models.yaml`.
2. Verify it runs: `sob run --config configs/quick.yaml --models <your-model-id>`.
3. Open a PR.

## Adding a new benchmark pair

A pair lives in `data/pairs.yaml` and consists of:

| Field      | Description                                                    |
|------------|----------------------------------------------------------------|
| `id`       | Unique slug (kebab-case)                                       |
| `level`    | 1–5 difficulty tier (see `docs/methodology.md`)                |
| `document` | Input text the model extracts from                             |
| `schema`   | JSON Schema the model must produce                             |
| `gold`     | Ground-truth answer (must validate against `schema`)           |
| `tags`     | e.g. `synthetic`, `financial`, `legal`                         |

Avoid free-text fields in gold — prefer numbers, dates, enums, or verbatim identifiers so grading stays fully deterministic.

After adding, run `sob validate` to confirm the gold validates against the schema.

## Code style

```bash
uv run ruff check .
uv run ruff format .
```

CI enforces both. No type annotations are required, but new public functions should be self-documenting.

## Pull request checklist

- [ ] `uv run ruff check .` passes
- [ ] `uv run pytest` passes
- [ ] `sob validate` passes (if you touched `data/pairs.yaml` or schemas)
- [ ] PR description explains *what* and *why*

## Reporting issues

Use [GitHub Issues](https://github.com/grywaczewski/structured-output-benchmark/issues). Please include the output of `sob validate` and your Python / uv versions for bug reports.
