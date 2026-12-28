# Japanese annotation experiment

The runner reads a pinned Japanese sample and writes one annotation per sentence. Each JSONL row has a SHA-256 `key` of the UTF-8 sentence and an `annotation` with the text, units, grammar and model provenance. Spans use zero-based Unicode code point offsets and exclusive ends.

## Inputs

- `input.json` holds `dataset`, per-corpus `counts`, `sources`, `samples`, `lexicon` and `grammar`. The types in `src/annotation.ts` describe the fields. Pin the sample and retain source licenses and attributions. Mark the gold subset with `gold: true`. Include analyzer lemmas and their readings when available to retrieve candidates for inflected tokens.
- `plan.json` holds `gold-1`, `gold-2`, `gold-3`, `annotator`, `cheap-1` and `cheap-2`. Each entry gives `model` (full ID), `provider` (endpoint slug), `rates` (`prompt` and `completion` in USD per token and `request` in USD per call), `batchSize` and `attempts`. Set `disableReasoning: true` when the chosen endpoint supports disabling reasoning. Choose three gold models from three vendors. The first two give the strong-model agreement measure.
- `baseline.jsonl` holds the rule-based baseline, supplied as a file. Each row has `key`, `text`, `units` and `grammar` for the same sentence. Only `--report` reads this file.

Candidate lookup uses analyzer token spans, their readings and lemmas, and individual kanji. A multi-token span can end in the final token's lemma. The glossary keeps every sense in order and shows its first two glosses.

## Estimate and run

Run from the workspace root. Estimate all six runs with no API key. Add `--run <name>` to estimate one run.

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json --estimate
```

`inputTokens` uses the `o200k_base` tokenizer as a proxy. `outputTokens` is sized from the analyzer's token count. `estimatedUsd` prices those counts. `firstPassCeilingUsd` sums the more conservative reservations, using UTF-8 bytes plus framing allowance for input and the request's maximum output tokens. Reservations cover one call at a time, including each retry. OpenRouter routes to the selected provider with token and request price limits.

The grammar list starts the shared system message. Set `cache.read` to the endpoint's published cache-read price in USD per token. Add `cache.write` for an explicit cache breakpoint. Set `cache.writeSurcharge` when the write price is added to the input price. The estimate includes cold writes. `warmCacheEstimatedUsd` models a warm prefix after the first request. The reservation covers cold input rates. Set `maxInputTokens` below an endpoint's higher price tier to keep every batch and retry under that threshold.

Split the experiment allocation across the six runs. Set `OPENROUTER_API_KEY` for the paid command and pass that run's allocation to `--budget`. The runner checks the endpoint's current rates and token limits before requesting a completion.

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json \
  --out /path/to/results --run annotator --budget "$ANNOTATION_BUDGET_USD"
```

Keep the same input, model, rates and results directory to resume a run. The runner skips valid records and retains reservations for calls that ended without a reported charge. The budget on resume covers total charges and outstanding reservations for that journal. A reported charge or token count above the reservation's bounds halts the journal. After an uncatchable termination, remove the empty `<run>.journal.jsonl.lock` directory only after confirming the runner has exited. `--status` prints charges and outstanding reservations without a model call.

## Score

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json \
  --out /path/to/results --report --baseline /path/to/baseline.jsonl
```

`gold.jsonl` contains unanimous records with all three model answers. `gold-review.md` lists disagreements, missing answers and up to 50 agreed records for review. Join the annotation and gold rows to `attribution.jsonl` on `key` for sentence and translation credits.

`report.json` gives field counts against the unanimous gold subset, coverage by run, model agreement, accuracy on agreed cheap predictions and measured costs. Segmentation uses all spans. Entry and sense use spans with a link in either answer. Reading uses spans with a reading in either answer and requires the entry to match too. Grammar uses the union of exact point and span combinations. A missing prediction contributes zero matches. The projection uses the measured spend per valid sentence for each complete run.

`calls.jsonl` contains the call charges and token counts. Use pinned annotation files as build inputs. The annotation command runs separately from the build.
