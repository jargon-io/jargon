# Japanese annotation experiment

The runner reads a pinned Japanese sample and writes one annotation per sentence. Each JSONL row has a SHA-256 `key` of the UTF-8 sentence and an `annotation` with the text, units, grammar and model provenance. Spans use zero-based Unicode code point offsets and exclusive ends.

## Inputs

- `input.json` holds `dataset`, per-corpus `counts`, `sources`, `samples`, `lexicon` and `grammar`. The types in `src/annotation.ts` describe the fields. Pin the sample and retain source licenses and attributions. Mark the gold subset with `gold: true`. The prompt contains translations, spelling and reading candidates, grammar points and analyzer hints.
- `plan.json` holds `gold-1`, `gold-2`, `gold-3`, `annotator`, `cheap-1` and `cheap-2`. Each entry gives `model` (full ID), `provider` (endpoint slug), `rates` (`prompt` and `completion` in USD per token and `request` in USD per call), `batchSize` and `attempts`. Choose three gold models from three vendors. The first two give the strong-model agreement measure.
- `baseline.jsonl` holds the rule-based baseline, supplied as a file. Each row has `key`, `text`, `units` and `grammar` for the same sentence. Only `--report` reads this file.

## Estimate and run

Run from the workspace root. Estimate all six runs with no API key. Add `--run <name>` to estimate one run.

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json --estimate
```

`inputTokens` uses the `o200k_base` tokenizer as a proxy. `outputTokens` is sized from the analyzer's token count. `estimatedUsd` prices those counts. `firstPassCeilingUsd` sums the more conservative reservations, using UTF-8 bytes plus framing allowance for input and the request's maximum output tokens. Reservations cover one call at a time, including each retry. OpenRouter routes to the selected provider with token and request price limits.

Set `OPENROUTER_API_KEY` for the paid command and pass the authorized dollar amount to `--budget`.

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json \
  --out /path/to/results --run annotator --budget "$ANNOTATION_BUDGET_USD"
```

Keep the same input, plan and results directory to resume a run. The runner skips valid records and retains reservations for calls that ended without a charge. The budget on resume covers total charges and outstanding reservations for that journal. After an uncatchable termination, remove the empty `<run>.journal.jsonl.lock` directory only after confirming the runner has exited. `--status` prints charges and outstanding reservations without a model call.

## Score

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json \
  --out /path/to/results --report --baseline /path/to/baseline.jsonl
```

`gold.jsonl` contains unanimous records with all three model answers. `gold-review.md` lists disagreements, missing answers and up to 50 agreed records for review. `report.json` gives counts for each field, sample coverage, model agreement, accuracy on agreed cheap predictions and measured costs. Field accuracy divides exact matches by the union of spans or grammar occurrences. Entry, sense and reading compare values on identical spans. A missing prediction contributes no matches. The report gives a full-run projection for each complete run at its measured spend per valid sentence.

`calls.jsonl` contains the call charges and token counts. The build uses pinned annotation files and makes no model calls.
