# Japanese annotation experiment

The runner reads a pinned Japanese sample and writes one annotation per sentence. Each JSONL row has a SHA-256 `key` of the UTF-8 sentence and an `annotation` with the text, units, grammar and model provenance. New records include `annotation.by.route`. Spans use zero-based Unicode code point offsets and exclusive ends.

## Inputs

- `input.json` holds `dataset`, per-corpus `counts`, `sources`, `samples`, `lexicon` and `grammar`. The types in `src/annotation.ts` describe the fields. Pin the sample and retain source licenses and attributions. Mark the gold subset with `gold: true`. Include analyzer lemmas and their readings when available to retrieve candidates for inflected tokens.
- `plan.json` holds `gold-1`, `gold-2`, `gold-3`, `annotator`, `cheap-1` and `cheap-2`. Each entry gives `model` (full ID), `provider` (endpoint slug), `rates` (`prompt` and `completion` in USD per token and `request` in USD per call), `batchSize` and `attempts`. Set `reasoning` to `{"effort":"none"}` when the endpoint supports disabling reasoning, or set an advertised effort and a per-call `outputTokens` allowance for reasoning. The completion rate must cover reasoning tokens. Set `rejectionRate` to a planning assumption between zero and one. Choose three gold models from three vendors. The first two give the strong-model agreement measure.
- `baseline.jsonl` holds the rule-based baseline, supplied as a file. Each row has `key`, `text`, `units` and `grammar` for the same sentence. Only `--report` reads this file.

Candidate lookup uses analyzer token spans, their readings and lemmas, and individual kanji. A multi-token span can end in the final token's lemma. The glossary keeps every sense in order and shows its first two glosses and any usage notes.

The prompt asks for every applicable grammar point. `particle-points.json` also adds exact occurrences from validated JMdict entries and sense numbers when the grammar list contains the mapped point. An existing point at the same span counts once. `annotation.by.grammarRule` identifies the mapping by content hash. The gold and cheap runs record their model answers without the mapping.

## Work from files

### Contribute sentence annotations

1. Get a batch JSON file and its pinned input. On a shared queue, use
   `pnpm --filter @jargon/ja annotate:batch claim --input INPUT --out QUEUE`
   with the maintainer's queue options.
2. Give the batch to a coding agent, or send its `system` and `user` messages
   to an API or local model. Save the reply as `answer.json` using the batch's
   `answerSchema`. Copy `version`, `task` and `batchId` from the batch and record
   the full model ID and route.
3. Check the answer using the pinned input and the batch file. The check runs
   locally without a queue, credentials or network.

   ```sh
   pnpm --filter @jargon/ja annotate:batch check --input input.json \
     --batch batch.json --answer answer.json
   ```

4. Send `answer.json` to the person who supplied the batch for import. If the
   check reports both accepted and rejected sentences, send the partial answer
   so the accepted sentences can be imported.

To score exported records on the public sample, see [Score your answers](#score-your-answers).

### File format and queue commands

Run `pnpm --filter @jargon/ja annotate:batch schema` to print three JSON
schemas. `batch` describes the request file, `answer` describes the return
file, and `output` describes the model's reply before the worker adds metadata.
Files are UTF-8 JSON. Each batch contains these fields.

| Field | Meaning |
| --- | --- |
| `version` | File format version, currently `1`. |
| `task` | The task that defines the payload. This workflow uses `sentence-annotation`. |
| `batchId` | The ID of this claim. |
| `input` | SHA-256 digest of the pinned input file. |
| `sentences` | Ordered SHA-256 keys of the sentences in the batch. |
| `system`, `user` | The complete model instructions and input. |
| `answerSchema` | The schema for the file to return for this task. |

A worker reads one batch file and writes one answer file. A coding agent can
write the file directly. For an API or local model, send `system` and `user`
as the corresponding messages. Request the `output` schema if the model
supports structured output. Put its `annotations` array in the answer file.
Copy `version`, `task` and `batchId` from the batch. Set `model` to the full
model ID in `namespace/model` form and `route` to `subagent`, `api` or `local`.
Resolve aliases before submitting. Each annotation's `number` is its one-based
position in `sentences`. The answer may omit sentences a worker could not finish.

The queue commands take `--input` and `--out`. Use the same pinned input file
and queue directory across invocations. Add `--gold-only` to each command when
the queue is scoped to the gold rows.
Use `--split development` or `--split held-out` with a separate queue for each
split. After applying `--gold-only`, the command assigns SHA-256 sentence keys
beginning with `0` through `7` to development and `8` through `f` to held-out.
`check` uses the batch's keys directly.

- `claim [--batch-size N]` writes one batch file and prints its path and ID.
  Workers can claim concurrently from the same queue on a shared filesystem.
  A `null` response means every sentence is finished or has an active claim.
- `import --batch-id ID --answer ANSWER_FILE` stores accepted records and releases
  rejected sentences for another claim. It exits with status `1` if any
  sentence was rejected, including when it stored other answers from that
  batch. Submitting the same answer again returns the original receipt. Keep the
  claimed batch file in the queue directory with its original contents.
- `status` lists active claims and the latest rejection for each unfinished
  sentence. `resume --batch-id ID` writes the same batch file again. Use
  `release --batch-id ID` to return an abandoned claim to the queue after its
  worker stops. Completed sentences stay out of new batches.
- `records` writes the stored records as JSONL to stdout. Pass `--silent`
  to pnpm when redirecting stdout to a file.
- `keys` prints the selected sentence keys in sorted order, one per line.
  It takes `--input` and the same selection flags as the queue.

Run `check --input INPUT --batch BATCH_FILE --answer ANSWER_FILE` on its own to
validate before sending the answer file back for import. Use the pinned input
that came with the batch. The check reads the sentence keys from the batch.
It needs no queue, credentials or network. It prints accepted keys,
dropped fields and rejection reasons. An omitted sentence counts as rejected.
The check exits with status `1` if any sentence was rejected. Return a partial
answer for import if it contains accepted sentences. Import applies the same
validation and releases rejected sentences for another claim.

If a queue process is killed while writing, remove the empty `queue.lock`
directory after confirming the process has exited. `status` shows which
claims or submissions were saved. Keep sentence and translation attribution
with exported annotation records.

## Estimate and run

The built-in OpenRouter `annotator` run uses the same message text, output
schema and annotation validation as the file workflow. Its records use the
`openrouter` route and the full model ID from the completion. It falls back to
the configured full ID when the completion omits the model. A reported alias
or malformed ID rejects the reply.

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

Keep the same input, plan settings and results directory to resume a run. Use a new results directory after changing the prompt or grammar mapping. The rejection-rate estimate can change. The runner skips valid records. It retries `429` and OpenRouter `5xx` error responses without a completion, with backoff and any `Retry-After` delay. An ambiguous gateway failure keeps its reservation. The budget on resume covers total charges and outstanding reservations for that journal. A reported charge or token count above the reservation's bounds halts the journal. After an uncatchable termination, remove the empty `<run>.journal.jsonl.lock` directory only after confirming the runner has exited. `--status` prints charges and outstanding reservations without a model call.

## Score

```sh
pnpm --filter @jargon/ja annotate --input /path/to/input.json --plan /path/to/plan.json \
  --out /path/to/results --report --baseline /path/to/baseline.jsonl
```

`gold.jsonl` contains per-field gold and all three model answers. The fields use serialized span or grammar occurrence keys. A null value marks an undecided position. The file omits agreed absences. Omitted grammar positions are undecided if `grammarAbsenceKnown` is false. Each row includes its split. Join the annotation and gold rows to `attribution.jsonl` on `key` for sentence and translation credits. `gold-review.md` lists disagreements, missing answers and up to 50 unanimous records. `gold-spot-check.md` shows up to 50 per-field gold sentences. Both review files show the development split until the annotator has returned all gold records.

The runner keeps a sentence when its units tile the text and its linked entries exist. It drops invalid readings, senses, grammar occurrences and stray reasons, and keeps the raw completion in the journal when it drops a field or rejects a sentence. The report counts drops by field and run. A dropped scored field counts as a miss. Gold records with drops go to human review.

`report.json` gives field scores, coverage, model agreement, accuracy on agreed cheap predictions and measured costs. Per-field scoring was chosen after the initial results were seen. A gold value needs two matching votes, including votes for absence. A missing reviewer or a dropped field contributes no vote for that value. A reviewer who dropped a grammar occurrence can vote for the points it reported. The scorer counts and excludes undecided positions. It retains the original unanimous record count as a measure of agreement. `pass` is null if any field has fewer than 100 positive gold items or either run lacks coverage of the scored gold sentences.

Segmentation uses all spans. Entry and sense use spans with a link. Reading uses spans with a reading and requires the entry to match too. Before scoring, it removes readings on spans written entirely in kana from every answer. The conditional reading score counts positions with a gold reading and a matching entry, including omitted readings as misses. Grammar uses exact point and span combinations. Each score uses the union of eligible gold and predicted positions. A missing prediction contributes zero matches. The projection uses the measured spend per valid sentence for each complete run.

Sort the gold sentence keys by SHA-256. Use the first half to develop the prompt. The last half is the held-out split. The report gives scores for the whole gold sample and both splits.

`calls.jsonl` contains the call charges and token counts. Use pinned annotation files as build inputs. The annotation command runs separately from the build.

### Score your answers

Download and extract `annotation-sample-2026-12-28.tar.gz` from the
[public annotation sample release](https://github.com/jargon-io/jargon/releases/tag/annotation-sample-2026-12-28).
Export accepted batch answers with the `records` command under
[Work from files](#work-from-files), or use the runner's JSONL records. From
the workspace root, pass absolute paths to the extracted folder and your records.

```sh
pnpm --silent --filter @jargon/ja annotate:score \
  --gold-runs /path/to/annotation-sample-2026-12-28 \
  --records /path/to/records.jsonl
```

The scorer builds per-field gold from `gold-1.jsonl`, `gold-2.jsonl` and
`gold-3.jsonl` and reports coverage and scores for all 90 gold sentences
and the held-out 45. Annotations outside the gold set are skipped. Use
`--gold-runs` for this release. Its `gold.jsonl` contains one unanimous record
from the first scoring run.

Use `--gold` with a per-field gold file produced by `annotate --report`.

```sh
pnpm --silent --filter @jargon/ja annotate:score \
  --gold /path/to/per-field-gold.jsonl --records /path/to/records.jsonl
```

With either gold source, add `--baseline` when `--records` is a flat baseline JSONL file.

## Build a Tatoeba annotation pack

`annotate:sample` reads the `ja` and `tatoeba` pack directories. It selects
distinct visible Japanese texts with at least one visible English translation.
The December 2026 snapshot uses its own exclusion list because it predates
visibility metadata. Other snapshots use their pack's visibility rows.
It walks words in descending dictionary frequency. For each uncovered word,
it picks the sentence with the largest weighted gain in uncovered words
matched by exact written form. A tie goes to the shorter sentence and then
the lower Tatoeba ID. If the coverage pass exhausts the written-form matches,
it fills the sample in the same length and ID order. These matches only
guide selection. The annotation supplies the links.

Set `DATABASE_URL` and use absolute paths. `POINTS.json` lists the grammar
points by `slug`, `pattern` and `summary`. An optional `--hints` file supplies
analyzer tokens as JSONL rows with `sourceRef`, `text` and `tokens`.
The sampler reuses hints only for the same source reference and exact text.
Otherwise, the sampler uses Japanese word boundaries from `Intl.Segmenter`.
The Tatoeba pack has sentences and translations. Analyzer lemmas and lemma
readings are supplied separately. Use `--snapshot-hints` with the analyzed
[December 5, 2026 Tatoeba snapshot](https://github.com/jargon-io/jargon/releases/tag/tatoeba-2026-12-05)
to load Lindera and UniDic tokens, including lemmas and lemma readings.
This option requires an exact ID and text match for every selected sentence.
Keep the original snapshot and its SHA-256 with the annotation inputs.
The output keeps the selected sentence and translation credits and pins both
pack hashes. A sample without gold rows can run with `--run annotator`.

```sh
pnpm --filter @jargon/ja annotate:sample /packs/ja /packs/tatoeba /data/input.json \
  --grammar /data/points.json --snapshot-hints /data/tatoeba-jpn-eng-2026-12-05.jsonl.gz --size 7000
```

Keep the resulting JSONL records and their input. The records name the full
model, prompt version and dictionary content hash. Build the dependent pack
from those records without calling a model. The optional `--distribution`
gives the download URL of the record file. Pass the saved sampler output
as `--input` to use analyzer readings for exact token spans where the
model's dictionary reading differs from the inflected surface.

To rebuild the released sample, download the records, sampler and original pack manifests from the
[annotation input release](https://github.com/jargon-io/jargon/releases/tag/tatoeba-annotations-2026-12-29).
Run `sha256sum -c SHA256SUMS SHA256SUMS.manifests` beside the downloaded
files and decompress the sampler with `gzip -d tatoeba-sampler-2026-12-29.json.gz`. Use the
records' download URL as `--distribution` to reproduce the released
pack's source row. The manifest records the dependency packs used in the build.

```sh
pnpm --filter @jargon/ja annotate:pack /packs/tatoeba-annotations /packs/ja \
  /packs/tatoeba /data/tatoeba-annotations-2026-12-29.jsonl \
  --input /data/tatoeba-sampler-2026-12-29.json \
  --original-ja-manifest /data/ja-manifest.json \
  --original-tatoeba-manifest /data/tatoeba-manifest.json \
  --distribution https://github.com/jargon-io/jargon/releases/download/tatoeba-annotations-2026-12-29/tatoeba-annotations-2026-12-29.jsonl
JARGON_PACKS=ja,tatoeba,tatoeba-annotations pnpm --filter @jargon/db dataset:load /packs
```

The builder stores leaves as tokens and each linked parent as a span over
its descendant tokens. Both can carry senses. Each sentence credits its
record's model. The builder keeps
readings where the text matches a dictionary form or an analyzer token. It resolves entries and one-based sense numbers against
`ja`, and skips and counts records for missing sentences, entries, senses or readings. The
JSONL retains grammar occurrences for a pack with grammar points. The output
prints record and coverage counts.

### Reuse released sentence rows

For a fresh queue, download the sampler and manifests from the
[annotation input release](https://github.com/jargon-io/jargon/releases/tag/tatoeba-annotations-2026-12-29).
Keep archived answers sealed. Verify the sampler against `SHA256SUMS` before
decompressing it. It holds `dataset` and `samples`, including credits and
analyzer tokens. The `lexicon` and `grammar` come from the new queue input.

Get `ja` and `tatoeba` from [pack releases](../../docs/packs.md#release-packs)
or build them from the pinned sources in [Data packs](../../docs/packs.md).
Check the downloaded or built packs' manifest `contentHash` values against
the released sampler's `dataset`. Record any changed pins. Run
`annotate:sample` as above with both packs,
`--size 1` and a pinned grammar catalogue. The sampler exports the dictionary
for the whole pack. The queue selects candidates for each sentence from it.
The released sampler omits the historical grammar catalogue. For a fresh
round, you can use the [fixture grammar](../../fixtures/README.md#sources-and-licenses)
in the `POINTS.json` format above. It has 24 points and no summaries. Report
that scope when scoring grammar.

```sh
node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const rows = readFileSync("fixtures/tables/grammar_point.copy", "utf8").trimEnd().split("\n");
  const points = rows.map(row => {
    const [, , slug, , pattern] = row.split("\t");
    return { slug, pattern, summary: null };
  });
  console.log(JSON.stringify(points));
' > /data/points.json
```

For a fixed cohort, compute the SHA-256 of each released row's exact text.
Require one match per cohort key before replacing `samples`. Keep the
generated input's pack identifiers and update its sampled and gold counts.
Record the selected keys and the new input checksum.

### Score nested expressions

Each root covers a dictionary expression. Its `children` can partition it into
two or more smaller units, recursively. All spans use sentence offsets. A leaf
has an empty array in the reply. Stored leaves may omit it.

The 60 sentences in [gold.jsonl](gold.jsonl) have provisional annotations.
No person has checked them (`humanChecked: false`). Each row credits the
[Tatoeba](https://tatoeba.org/) sentence and its author where known under
[CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/).

```sh
pnpm --silent --filter @jargon/ja annotate:score --gold gold.jsonl --records /path/to/records.jsonl
```

A partial key scores only the marked regions and known grammar occurrences.
One row covers grammar alone. A marked span with no entry means the unit is unlinked.
An explicit null field value leaves that judgment open. The scorer accepts a listed expression, a complete
partition into its listed parts, or both. Each supplied level counts once.
An incorrect link on a supplied part still counts as an error. Grammar recall
measures coverage of the listed occurrences. Extra occurrences are unreviewed.

### Resolve lookup requests

The first pass uses the usual exact candidate search. A unit with reason
`no-entry` can include up to three dictionary forms in `lookup`.
Export first-pass records before starting the second pass.

```sh
pnpm --silent --filter @jargon/ja annotate:batch records --input "$INPUT" \
  --out "$FIRST_QUEUE" > "$FIRST_RECORDS"
pnpm --silent --filter @jargon/ja annotate:batch claim --input "$INPUT" \
  --out "$SECOND_QUEUE" --lookup-from "$FIRST_RECORDS"
```

Use the same `--lookup-from` for each second-pass queue command, including
`check`, `import` and `records`. The queue is pinned to the first-pass file.
Start both passes with the same checkout and input.
Only texts with a lookup request enter the second queue. The prompt lists
each requested form and its exact spelling or reading matches. The model
annotates the whole text with the original and additional candidates.

The OpenRouter `annotate --run annotator` command also accepts
`--lookup-from "$FIRST_RECORDS"`. Give the second pass a fresh `--out`
directory and its own budget. The estimate uses only the requested texts.

```sh
pnpm --silent --filter @jargon/ja annotate:review compare --records "$FIRST_RECORDS" \
  --after "$SECOND_RECORDS" --gold "$GOLD"
pnpm --silent --filter @jargon/ja annotate:review merge --records "$FIRST_RECORDS" \
  --after "$SECOND_RECORDS" > "$MERGED_RECORDS"
```

The comparison reports both `no-entry` totals over the same texts and
lists every link added at a previously unlinked span. A null
`priorReason` means the span did not exist in the first pass. Missing
second-pass records are listed and retain their first-pass annotation in
the comparison. The merge requires a complete second pass.

To find doubtful choices, run both passes on the same input with a second
model and compare the merged exports. The report lists unpaired texts and
the spans where the models differ. Paired annotations must use the same
dictionary.

```sh
pnpm --silent --filter @jargon/ja annotate:disagreements \
  --left "$MERGED_RECORDS" --right "$OTHER_RECORDS"
```

For archived trial records with an `unsure` field, `annotate:review marks`
lists the model's marks. The comparison with `--gold` gives wrong, judged
and unjudged link counts by mark. A reviewed entry or sense mismatch counts
as wrong, including a missing reviewed sense.

To try the same workflow on dictionary parts, prepare an input from a
sampler input with the dictionary and one or more entry IDs with
unresolved parts. Each selected spelling becomes one item. Its dictionary
entry supplies context for the parts.

```sh
pnpm --silent --filter @jargon/ja annotate:word-parts --input "$INPUT" \
  --out "$WORD_INPUT" --entry "$ENTRY"
```

Run both passes with `WORD_INPUT` as the input. The resulting records are
available for review before editing the pinned
[word parts](README.md#word-parts).
