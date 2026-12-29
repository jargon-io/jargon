# Check a language's annotations

Run one round on a small, frozen sample. Use the Node and pnpm versions in
[AGENTS.md](../AGENTS.md) and run `pnpm install` at the repo root. In the commands
below, `LANGUAGE` is the language package name (for example, `ja`) and file
paths are absolute. Use Bash and keep the run files outside the checkout.

### 1. Pin the sample and its answers

Save the input, translations, candidate dictionary version, grammar catalogue,
sentence keys, and attribution. Choose common words with examples first.
Include contrasting uses of the same spelling and expressions with parts.
Freeze development and held-out keys before reading answers. Use development
to choose and count faults. Open the held-out answers after the fix is frozen.

For a fresh run, prepare `INPUT` in the format in the language's annotation
guide. Include the sample metadata, analyzer tokens, lexicon and grammar.
Keep sense order and entry IDs from the pinned source. Run this command on
the same input for each vendor, with a new `QUEUE` for each.

```sh
pnpm --filter "@jargon/$LANGUAGE" annotate:batch claim --input "$INPUT" --out "$QUEUE"
```

The claim prints a batch path and ID. Give each model only its batch, then
check, import and export its answers as described in the
[file workflow](../languages/ja/ANNOTATION.md#work-from-files). Use at least
two different vendors. Save the model IDs, prompts, raw answers and dropped
fields. A paid or subscription route stays within the contributor's budget.
This step is done when both exports contain the same sentence keys, or the
missing keys are recorded.

For a Japanese replay, set `LANGUAGE=ja`. Download and unpack the
[public annotation sample](https://github.com/jargon-io/jargon/releases/tag/annotation-sample-2026-12-28)
and verify `SHA256SUMS` with `shasum -a 256 -c SHA256SUMS` in the extracted
directory. Set `SAMPLE` to its absolute path. Freeze the first 45 of the 90
sorted keys for development.

```sh
node --input-type=module - "$SAMPLE" "$WORK" <<'JS'
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
const [sample, work] = process.argv.slice(2)
const rows = (name) => readFileSync(`${sample}/${name}.jsonl`, "utf8")
  .trim().split("\n").map((line) => JSON.parse(line))
const keys = rows("gold-1").map(({ key }) => key).sort()
const development = new Set(keys.slice(0, 45))
mkdirSync(`${work}/development`, { recursive: true })
for (const name of ["gold-1", "gold-2", "gold-3", "annotator"]) {
  const subset = rows(name).filter(({ key }) => development.has(key))
  writeFileSync(`${work}/development/${name}.jsonl`, subset.map((row) => JSON.stringify(row)).join("\n") + "\n")
}
writeFileSync(`${work}/development.keys`, [...development].join("\n") + "\n")
writeFileSync(`${work}/held-out.keys`, keys.slice(45).join("\n") + "\n")
JS
```

Use `$WORK/development/gold-1.jsonl` for `LEFT` and the matching
`gold-3.jsonl` for `RIGHT`. Use the development `annotator.jsonl` as the
baseline and join `$SAMPLE/attribution.jsonl` for evidence. The release contains
saved answers. Exact historical prompts and candidate lists require their
original input, which this release omits.

### 2. Find and count one cause

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements --left "$LEFT" --right "$RIGHT" > "$WORK/differences.json"
```

`paired` counts shared sentences. `onlyLeft` and `onlyRight` list missing
answers. Inspect `differences` by field. Each row gives
the sentence, spans, surfaces and competing labels. A dropped label is
unknown. A complete expression and its parts can both be valid.
For a baseline score during discovery, run the step 4 command with the
development reference and records and read `allGold`. In the replay, set
`gold=(--gold-runs "$WORK/development")` for this score.

- For entry and sense faults, join on the sentence key to its translation.
  Check the exact sense and its restrictions in the pinned dictionary. Compare
  conflicting uses of a spelling and look for entries that never get linked.
  A translation can omit meaning, so count suspicion only after checking the
  original sentence and competing entries.
- Start the fixture site with `pnpm dev` after starting
  [Postgres with pgvector](../AGENTS.md#web), or
  [load the corpus packs](packs.md#load-built-packs) and serve that dataset.
  Open common-word and sentence pages from search. If the fixture lacks a
  page, try the [public site](https://jargon.io) and record its dataset
  separately. Give a strong model the built pages and source records. Ask
  which examples link to an unrelated meaning and which distinct meanings
  lack examples. Record page URLs, dataset, sample size and missing pages.

Write a predicate that identifies the cause without naming a word or a
sentence. Run it across the development sample, including unanimous answers.
Keep the count, denominator and evidence per occurrence. Distinguish a
missing candidate, a wrong choice among available candidates, a source
problem and a display error. Keep the exact count command so it can run on
both record files. For a local Node query, run
`node "$WORK/count-cause.mjs" "$RECORDS" "$KEYS"` with the same key list.
The output gives matching occurrences, eligible occurrences and source keys.

### Check the judge

Shuffle independently confirmed correct and incorrect controls into the
review rows. Use a fluent reader's labels or unambiguous published examples
with their dictionary senses and translations. Include controls from each
field you judge. Give a fresh model rows with an ID, field, source text,
translation, spans, proposed annotation and source evidence. Keep the answer
key and origins in a separate file. Ask for the ID, `correct`, `wrong` or
`unclear`, and the evidence for each verdict. Compare with the key. Report
correct verdicts over total controls by label and field. Count abstentions
as missed controls.

Set the pass bar before asking the judge. For a small check, use at least two
correct and two incorrect controls per field and require all four verdicts.
Leave the field unresolved if controls fail or evidence or a judge is
unavailable. Two vendor answers can agree and still be wrong. In the review
and gold records, use `humanChecked: false` for every answer that a person
has yet to check. This includes judgments grounded in a published source.

### 3. Make one general fix

Change source data when it is wrong, the candidate selection when the right
choice is unavailable, or the prompt when the model has the right choice and
misses it. Keep specific words and sentences out of code. Record any cause
that needs a special-case rule as a known limit. Add reviewed development
cases to the gold set with source attribution and verification status.

Re-run step 1 with the patched input or prompt and a new queue. Keep the
model, evaluation keys and other settings fixed. Export the changed records.

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:batch records --input "$INPUT" --out "$QUEUE" > "$AFTER"
```

In the replay, freeze the cause query and use
`$SAMPLE/annotator-2/annotator.jsonl` as the changed records. Compare the
historical runs by their recorded model, prompt and lexicon IDs. Exact
settings for both calls cannot be verified from the archive.

### 4. Score again and stop

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:score "${gold[@]}" --records "$RECORDS" > "$SCORE"
```

Run this for the baseline and the changed records with the same reference.
Set `gold=(--gold "$GOLD")` for a per-field file. In the replay use
`gold=(--gold-runs "$SAMPLE")` and the two full annotator files. The scorer
builds majority gold from all three `gold-N.jsonl` model runs. The archived
`report.json` and `gold.jsonl` cover the old unanimous reference.
The checked-in
`languages/ja/gold.jsonl` is a separate 60-sentence provisional reference
for runs that cover those sentences. Match keys before scoring. Never grade a
model against its own answer as the sole reference.

Compare `heldOut` coverage and the `correct/total` fractions for segmentation,
entry, sense, reading and grammar. For partial grammar keys report recall.
Rerun the cause query on the same before and after cohort. Keep the fix when
the cause count falls, coverage holds, and no scored held-out field gets
worse. A field with zero reviewed items supplies no evidence. If one change
misses that bar, uses up the budget or needs an exception, stop and record the
limit.

The pull request includes the cause and its query, before and after counts
with denominators, held-out scores for all five fields, coverage, model IDs,
control results and the limits that remain. Link the pinned inputs, records
and source evidence. Label provisional judgments.
