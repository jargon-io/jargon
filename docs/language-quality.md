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

For a fresh run, make separate queues and run this command for each vendor on
the same pinned input. Set `QUEUE` to a new directory for each vendor.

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

For a Japanese replay, download and unpack the
[public annotation sample](https://github.com/jargon-io/jargon/releases/tag/annotation-sample-2026-12-28)
and verify `SHA256SUMS` with `shasum -a 256 -c SHA256SUMS` in the extracted
directory. Set `SAMPLE` to its absolute path. Use `gold-1.jsonl` and
`gold-3.jsonl` as the independent answers, `annotator.jsonl` as the baseline,
and `attribution.jsonl` for evidence. Work on the 90 keys in `gold-1.jsonl`.
The first 45 keys in sorted order are development. Leave the other 45 and
`annotator-2/annotator.jsonl` for step 4. This replay uses saved calls.

### 2. Find and count one cause

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements --left "$LEFT" --right "$RIGHT" > "$WORK/differences.json"
```

`paired` counts shared sentences. `onlyLeft` and `onlyRight` list missing
answers. Inspect development keys in `differences` by field. Each row gives
the sentence, spans, surfaces and competing labels. A dropped label is
unknown. A complete expression and its parts can both be valid.

- For entry and sense faults, join on the sentence key to its translation.
  Check the exact sense and its restrictions in the pinned dictionary. Compare
  conflicting uses of a spelling and look for entries that never get linked.
  A translation can omit meaning, so count suspicion only after checking the
  original sentence and competing entries.
- Start the fixture site with `pnpm dev` and open the common-word and sentence
  pages from the search results. For a corpus that needs its own packs, use
  [the pack loader](packs.md#load-built-packs). Give a strong model the built
  pages and source records. Ask which examples link to an unrelated meaning,
  or which distinct meanings have no examples. Record the URLs, sample size
  and missing pages. A fixture page can omit a corpus example.

Write a predicate that identifies the cause without naming a word or a
sentence. Run it across the development sample, including unanimous answers.
Keep the count, denominator and evidence per occurrence. Distinguish a
missing candidate, a wrong choice among available candidates, a source
problem and a display error. This step is done when the cause is reproducible
and the count can be rerun using the same query.

### Check the judge

Shuffle independently confirmed correct and incorrect controls into the
review rows. Use a fluent reader's labels or unambiguous published examples
with their dictionary senses and translations. Include controls from each
field you judge. Keep the key and answer origins out of the judge's input.
Ask a fresh model to return each row's ID, `correct`, `wrong` or `unclear`,
and the source evidence. Compare its output with the key. Record correct
verdicts over total controls separately for each label and field. Count an
abstention as a missed control.

Set the pass bar before asking the judge. For a small check, use at least two
correct and two incorrect controls per field and require all four verdicts.
If the controls fail or no known controls exist, leave the field unresolved
until a fluent reader checks it. Two vendor answers can agree and still be
wrong. Mark every answer that a person has not checked `humanChecked: false`,
including the controls if the person checked the published source alone.

### 3. Make one general fix

Change source data when it is wrong, the candidate selection when the right
choice is unavailable, or the prompt when the model has the right choice and
misses it. Keep specific words and sentences out of code. Record any cause
that needs a special-case rule as a known limit. Add reviewed development
cases to the gold set with source attribution and verification status.

Re-run step 1 with the patched input or prompt and a new queue. Keep the
model, evaluation keys and other settings fixed. Export to a new file.
Use `git diff --check` to check the patch. This step is done when the fix
is reproducible or the cause is recorded as a known limit. In the Japanese
replay, use the released second annotator run in step 4 to test the historical
prompt revision. A new correction needs a fresh run or a reproducible change
to the pinned records.

### 4. Score again and stop

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:score "${gold[@]}" --records "$RECORDS" > "$SCORE"
```

Run this for the baseline and the changed records with the same reference.
Set `gold=(--gold "$GOLD")` for a per-field file or
`gold=(--gold-runs "$SAMPLE")` for the 90-sentence replay. The checked-in
`languages/ja/gold.jsonl` is a separate 60-sentence provisional reference
for runs that cover those sentences. Match keys before scoring. Never grade a
model against its own answer as the sole reference.

Compare `heldOut` coverage and the correct and total counts for segmentation,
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
