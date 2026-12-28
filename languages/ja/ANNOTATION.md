# Japanese annotation experiment

The runner reads a pinned Japanese sample and writes one annotation per sentence. Each JSONL row has a SHA-256 `key` of the UTF-8 sentence and an `annotation` with the text, units, grammar and model provenance. Spans use zero-based Unicode code point offsets and exclusive ends.

## Inputs

- `input.json` holds `dataset`, per-corpus `counts`, `sources`, `samples`, `lexicon` and `grammar`. The types in `src/annotation.ts` describe the fields. Pin the sample and retain source licenses and attributions. Mark the gold subset with `gold: true`. Include analyzer lemmas and their readings when available to retrieve candidates for inflected tokens.
- `plan.json` holds `gold-1`, `gold-2`, `gold-3`, `annotator`, `cheap-1` and `cheap-2`. Each entry gives `model` (full ID), `provider` (endpoint slug), `rates` (`prompt` and `completion` in USD per token and `request` in USD per call), `batchSize` and `attempts`. Set `reasoning` to `{"effort":"none"}` when the endpoint supports disabling reasoning, or set an advertised effort and a per-call `outputTokens` allowance for reasoning. The completion rate must cover reasoning tokens. Set `rejectionRate` to a planning assumption between zero and one. Choose three gold models from three vendors. The first two give the strong-model agreement measure.
- `baseline.jsonl` holds the rule-based baseline, supplied as a file. Each row has `key`, `text`, `units` and `grammar` for the same sentence. Only `--report` reads this file.

Candidate lookup uses analyzer token spans, their readings and lemmas, and individual kanji. A multi-token span can end in the final token's lemma. The glossary keeps every sense in order and shows its first two glosses.

## Estimate and run

Run from the workspace root. Estimate all six runs with no API key. Add `--run <name>` to estimate one run.

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json --estimate
```

`inputTokens` uses the `o200k_base` tokenizer as a proxy. `outputTokens` combines an allowance based on the analyzer's token count with the per-call reasoning allowance. Both count toward `max_tokens` and the reservation. The endpoint receives the configured effort and one combined token limit. A model can spend more than the allowance on reasoning and run out of room for its answer. `estimatedUsd` prices the token counts. `firstPassCeilingUsd` sums the more conservative reservations, using UTF-8 bytes plus framing allowance for input and the request's maximum output tokens. `withRetriesEstimatedUsd` adds a cold estimate for retrying up to the specified fraction of sentences in every remaining round. It prices each selected retry separately and uses the highest single-sentence estimates. Reservations cover one call at a time, including each retry. OpenRouter routes to the selected provider with token and request price limits.

The grammar list starts the shared system message. Set `cache.read` to the endpoint's published cache-read price in USD per token. Add `cache.write` for an explicit cache breakpoint. Set `cache.writeSurcharge` when the write price is added to the input price. The estimate includes cold writes. `warmCacheEstimatedUsd` models a warm prefix after the first request. The reservation covers cold input rates. Set `maxInputTokens` below an endpoint's higher price tier to keep every batch and retry under that threshold.

Split the experiment allocation across the six runs. Set `OPENROUTER_API_KEY` for the paid command and pass that run's allocation to `--budget`. The runner checks the endpoint's current rates and token limits before requesting a completion.

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json \
  --out /path/to/results --run annotator --budget "$ANNOTATION_BUDGET_USD"
```

Use a separate results directory and add `--limit 16` to probe all six runs on the same first 16 sentences, with one annotation attempt each. Use the same limit for probe estimates and status. Run `--estimate --limit 16 --probe-results /path/to/probes` against the same input and plan to price the observed rejection rate and project first-pass output tokens and cost from the settled probe. The projection scales the full estimate by observed-to-estimated probe ratios. Warm caches and sentence lengths can change those ratios. Reservations still use the configured bounds. Status reports how many requested sentences were accepted on their first attempt. A repaired sentence counts as accepted.

Keep the same input, plan settings and results directory to resume a run. The rejection-rate estimate can change. The runner skips valid records. It retries `429` and OpenRouter `5xx` error responses without a completion, with backoff and any `Retry-After` delay. An ambiguous gateway failure keeps its reservation. The budget on resume covers total charges and outstanding reservations for that journal. A reported charge or token count above the reservation's bounds halts the journal. After an uncatchable termination, remove the empty `<run>.journal.jsonl.lock` directory only after confirming the runner has exited. `--status` prints charges and outstanding reservations without a model call.

## Score

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json \
  --out /path/to/results --report --baseline /path/to/baseline.jsonl
```

`gold.jsonl` contains per-field gold and all three model answers. The fields use serialized span or grammar occurrence keys. A null value marks an undecided position. The file omits agreed absences. Omitted grammar positions are undecided if `grammarAbsenceKnown` is false. Each row includes its split. Join the annotation and gold rows to `attribution.jsonl` on `key` for sentence and translation credits. `gold-review.md` lists disagreements, missing answers and up to 50 unanimous records. `gold-spot-check.md` shows up to 50 per-field gold sentences. Both review files show only the development split until the follow-up has returned all its records.

The runner keeps a sentence when its units tile the text and its linked entries exist. It drops invalid readings, senses, grammar occurrences and stray reasons, and keeps the raw completion in the journal when it drops a field or rejects a sentence. The report counts drops by field and run. A dropped scored field counts as a miss. Gold records with drops go to human review.

`report.json` gives field scores, coverage, model agreement, accuracy on agreed cheap predictions and measured costs. Per-field scoring was chosen after the initial results were seen. A gold value needs two matching votes, including votes for absence. A missing reviewer or a dropped field contributes no vote for that value. A reviewer who dropped a grammar occurrence can vote for the points it reported. The scorer counts and excludes undecided positions. It retains the original unanimous record count as a measure of agreement. `pass` is null if any field has fewer than 100 positive gold items or either run lacks coverage of the scored gold sentences.

Segmentation uses all spans. Entry and sense use spans with a link. Reading uses spans with a reading and requires the entry to match too. Before scoring, it removes readings on spans written entirely in kana from every answer. The conditional reading score counts positions with a gold reading and a matching entry, including omitted readings as misses. Grammar uses exact point and span combinations. Each score uses the union of eligible gold and predicted positions. A missing prediction contributes zero matches. The projection uses the measured spend per valid sentence for each complete run.

Sort the gold sentence keys by SHA-256. Use the first half to develop the prompt. The last half is the held-out split. The report gives scores for the whole gold sample and both splits.

Pass `--particle-points /path/to/jargon/languages/ja/particle-points.json` to add points from selected particle entry and sense pairs to the existing annotator answers before scoring. This is an offline comparison. The mapping uses the experiment's lexicon and grammar list.

Add `--grammar-followup --run annotator` to estimate, run or inspect the grammar prompt on just the original gold sample. Keep its journals in a separate `--out` directory. To compare it with the first run, add `--followup-results /path/to/followup` to the report command above and keep `--out` pointed at the original journals.

`calls.jsonl` contains the call charges and token counts. Use pinned annotation files as build inputs. The annotation command runs separately from the build.
