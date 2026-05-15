# Estimated run budget

Total wire calls per run:

```
calls = pairs × implementations × models × trials
```

`sob cost-estimate --config <preset>` will print the exact projection for your installed
extras and configured models. The figures below are rough ballparks assuming average
~2k input tokens and ~500 output tokens per call.

## Presets

| Preset    | Pairs | Models | Implementations | Trials | Calls (~) | Cost (~) |
|-----------|------:|-------:|----------------:|-------:|----------:|---------:|
| `quick`   |     1 |      2 |               4 |      1 |         8 | < $0.05 |
| `default` |    50 |      8 |              18 |      5 |    36 000 | $40-90  |
| `full`    |    50 |    ≥10 |              ≥18 |      5 |    45 000+ | $60-150 |

Cost varies primarily with frontier-model usage (Sonnet, GPT-4.1, Gemini 2.5 Pro). To
cap the bill, use `--max-cost-usd N` — the runner will stop scheduling new cells once the
running tally crosses N.

## Cost-reduction levers

- **Drop frontier tier:** keep only Haiku 4.5, GPT-4.1-mini, Gemini Flash, Llama-3.3 — typically a 5-8× cost reduction.
- **Reduce trials:** `--trials 3` cuts everything by 40%. Trial-1 latency is noisy; trial-3 is acceptable.
- **Skip the framework track:** `--impls vanilla/*` runs only native SDKs — interesting comparison in its own right and a ~3× cost saving.
- **Limit levels:** `--levels 1,2,3` skips the long-context level-4/5 pairs which dominate token spend.

## Resumable runs

A killed run resumes cleanly via `--resume` (default). Already-completed cells (impl, model, pair_id, trial_idx) are skipped based on `results.db`, so partial spend is never lost.

## Provider rate-limits

Per-provider concurrency caps live in `configs/providers.yaml`. Raise them only if your
account is on a higher tier — otherwise you'll waste latency budget on 429 retries
(which are *excluded* from published medians but visible in the retry-rate column).
