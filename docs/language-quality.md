# Check a language's annotations

1. Find faults by checking unlinked words, comparing independent answers and spot-checking agreements.
2. Count one cause on a frozen development sample.
3. Fix the cause with one general change.
4. Score two baseline runs and the change on held-out sentences.
5. Stop when the change passes or the round reaches a known limit.

A model judges the language. Code only moves rows. Pin the model's answer as a
file. Turn a fault into a gold case. Keep specific words and sentences out of
code. A second rule written to repair the first is a sign to stop.

Use Bash at the repo root. Set `LANGUAGE` to the language package name,
`INPUT` to its pinned sample JSON, and `WORK` to a directory outside the repo.
Use absolute file and directory paths in commands.
Install dependencies as described in [AGENTS.md](../AGENTS.md).

### 1. Find faults

Start with at least 200 distinct sentences for a decision, about 100 per split.
Use a smaller sample for discovery. Include common words, contrasting senses,
and expressions with parts. Pin source and translation credits, candidate
dictionary, grammar catalogue and sample keys in the language's annotation
input format. Keep held-out judgments sealed until the fix is frozen.

When starting from an annotation export, get the matching queue input too.
Use `languages/<LANGUAGE>/ANNOTATION.md` to assemble it from pinned public
sources if needed. Join on the SHA-256 of exact sentence text in a script and
keep the credits and analyzer tokens. Inspect provenance separately from the
answers. Use fresh answers from both vendors if the input pins differ.

Run the file queue on development. Set `SPLIT=development`, `QUEUE` to the
queue directory and `RECORDS` to a new JSONL path for its export.
Build `scope` again when changing the queue, input or split.

```sh
batch() { pnpm --silent --filter "@jargon/$LANGUAGE" annotate:batch "$@"; }
batch keys --input "$INPUT" --split development > "$WORK/development.keys"
batch keys --input "$INPUT" --split held-out > "$WORK/held-out.keys"
scope=(--input "$INPUT" --out "$QUEUE" --split "$SPLIT")
batch claim "${scope[@]}"
batch check --input "$INPUT" --batch "$BATCH" --answer "$ANSWER"
batch import "${scope[@]}" --batch-id "$ID" --answer "$ANSWER"
batch records "${scope[@]}" > "$RECORDS"
```

Run `keys` once to save the frozen key lists. Before opening any archived
answers, filter them to `$WORK/development.keys` as in the worked example.
Report any held-out answer you saw during development and exclude its key.
`claim` prints the batch path and ID. Send the batch's messages and schema to
the model and keep its raw reply. For the import file, copy `version`, `task`
and `batchId` from the claim. Record the actual full model ID and route.
Start with one sentence per claim until the model returns a complete answer.
`check` and `import` list accepted, rejected and repaired answers. Repeat
until the export covers the frozen keys or the missing keys are recorded.
Pin the input, prompt, model settings, raw answers and exports.

Run the lexicon check on the first development export.

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:lexicon-gaps \
  --input "$INPUT" --records "$RECORDS" > "$WORK/lexicon-gaps.json"
```

The report gives `matched` out of `unlinked` units, including parts of
expressions. It lists matching surfaces by occurrence count, commonest first,
with entry IDs and spans. Inspect the common matches. Check whether each
entry was offered in the saved batch and fits the context. A form match is a
lead for review. The check covers spans present in the export.

Check what the model received before changing the prompt. Inspect the saved
batch's candidate IDs and glossary fields, including sense usage notes where
available. Two models can agree because both lacked the same entry or field.

If the language supports lookup requests, run the second pass on the same input.
Set `FIRST` to the first-pass export, `SECOND_QUEUE` to a fresh directory,
and `SECOND` and `MERGED` to new export paths.

```sh
review() { pnpm --silent --filter "@jargon/$LANGUAGE" annotate:review "$@"; }
lookup=(--lookup-from "$FIRST")
second_scope=(--input "$INPUT" --out "$SECOND_QUEUE" --split "$SPLIT" "${lookup[@]}")
batch claim "${second_scope[@]}"
batch check --input "$INPUT" "${lookup[@]}" --batch "$BATCH" --answer "$ANSWER"
batch import "${second_scope[@]}" --batch-id "$ID" --answer "$ANSWER"
batch records "${second_scope[@]}" > "$SECOND"
review compare --records "$FIRST" --after "$SECOND" > "$WORK/lookup.json"
review merge --records "$FIRST" --after "$SECOND" > "$MERGED"
```

Answer the second-pass claims until the queue is complete. This pass includes
only sentences with lookup requests. Its glossary adds exact matches for the
requested forms. The comparison lists missing retries and newly linked spans.
The merge requires all requested sentences and produces the export for comparison
and scoring. Keep both passes for inspection.

Repeat the file workflow with a different model vendor and the same input.
Use separate paths for each vendor. Set `LEFT` and `RIGHT` to their final
development exports. If the model marked uncertain links, inspect those too.

```sh
review marks --records "$LEFT" > "$WORK/marks.jsonl"
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements \
  --left "$LEFT" --right "$RIGHT" > "$WORK/differences.json"
```

The marks file lists uncertain links with keys, surfaces and spans. Inspect the
paired count, missing keys and competing labels by field. Join
samples to the pinned dictionary, translations and source credits. Check some
agreements too. Both models can miss the same occurrence, and an expression
and its parts can both be valid. For a display fault, use `pnpm dev` with the
[fixture](../AGENTS.md#web) or [load the matching packs](packs.md#load-built-packs).
Save the evidence and the first cause worth counting.

### 2. Count one cause

Export the current annotator's development run with `batch records` for the
baseline. Freeze a query over baseline, independent exports and source rows.
Distinguish missing candidates, wrong choices, source errors and display errors.
Count across the whole development split, including agreements. The
[worked query](#worked-japanese-example)
prints the eligible count, the fault count and the matching keys and spans.
Confirm the fault in the current baseline before writing a fix. If it only
appears in archived answers, count a different cause or stop.

Blind a fresh judge to the answer origins. Mix at least two known correct and
two known wrong controls into each judged field. Use fluent review or published
examples for the key. Ask for `correct`, `wrong` or `unclear` with source evidence.
Require every control to match. Count abstentions as misses. Save the
verdicts and control scores. Leave fields with failed controls unresolved.
Mark every judgment a person has yet to check with `humanChecked: false`.

### 3. Fix the cause

Correct source data, improve candidate retrieval, or clarify a general prompt
instruction. Use one change. Record a cause that needs a special rule as a known
limit. Add verified or provisional development cases with source credits to the
language's gold set. Keep those cases out of the frozen held-out reference.

With the changed input or prompt, pipe `batch keys --input "$INPUT" --split
"$SPLIT"` to `diff "$WORK/$SPLIT.keys" -` for each split. An empty diff confirms
the frozen keys. Repeat the file workflow on development with a fresh queue.
Keep the model and other settings fixed. Rerun the count query. Freeze the fix
before opening held-out judgments.

### 4. Score held-out results

Set `SPLIT=held-out`. Run the file workflow with separate queues for two
independent calls of the unchanged baseline (`before-a`, `before-b`) and one
call of the frozen change (`after`). Use the original checkout and input for
the baseline calls. Keep the model and settings fixed except for the change
under test. Save their exports as
`$WORK/{before-a,before-b,after}.jsonl`.

For a prompt change, use a random draw of sentences that never informed prompt
edits. Run `annotate:disagreements --left "$WORK/before-b.jsonl" --right
"$WORK/after.jsonl"` through the language package. Read every changed link in
context. A fix can drop a different class of links without moving a field score.

Run the two independent vendors on the original held-out input too. Freeze
eligible occurrences from those exports. If eligibility needs a baseline
answer, use `before-a` to freeze it and compare `before-b` with `after` for
the cause count. Check the frozen roster for keys missing from any required
input. For all three scores, use the same `GOLD` in the
[per-field gold format](../packages/annotate/src/score.ts).
Include one `held-out` row per key in `$WORK/held-out.keys`. Record judgments
independent of the tested answers and leave uncertain positions open.

```sh
for run in before-a before-b after; do
  pnpm --silent --filter "@jargon/$LANGUAGE" annotate:score \
    --gold "$GOLD" --records "$WORK/$run.jsonl" > "$WORK/$run.score.json"
done
```

Read `heldOut` coverage, each field's `correct/total`, and grammar recall for
partial grammar keys. Rerun the frozen cause query on the same eligible
held-out occurrences. Record denominators, missing keys and sparse fields.
A partial gold file can count a correct extra link as wrong. When a rate falls,
inspect the extra links and the raw correct counts before calling it a regression.

### 5. Stop

Compare the three score files. For each field, use the absolute difference
between the two baseline fractions as the noise allowance. A field regresses
only if its fraction falls below their mean by more than that allowance. A
field with zero reviewed items supplies no evidence. Treat sparse fields or
too few occurrences of the target cause as inconclusive and enlarge the
sample if the budget allows.

Keep the fix when held-out omissions or errors for the cause fall, coverage
holds on the same keys, and no measured field regresses beyond its allowance.
Otherwise stop and record the limit. Stop at the budget or when the next change needs an
exception. The PR links the pinned inputs, records and source evidence. Give
the cause query, before and after counts and denominators, all five held-out
field scores, coverage, model IDs, control scores and remaining limits.

## Worked Japanese example

Replay the [public annotation sample](https://github.com/jargon-io/jargon/releases/tag/annotation-sample-2026-12-28).
Unpack it at `SAMPLE` and verify its checksums. The archive holds 90 sentences
answered by three independent vendors, a baseline and a revised run. It
records the model, lexicon and prompt IDs. The exact historical prompts and
candidate lists are unavailable. The example uses the archive's ranked split
on the union of the three gold exports to reproduce 45 keys per split.
Use `sha256sum -c` if `shasum` is unavailable.

```sh
LANGUAGE=ja
(cd "$SAMPLE" && shasum -a 256 -c SHA256SUMS)
sample_records() {
  node --input-type=module -e '
    import { rows, splitSentenceKeysByRank } from "./packages/annotate/src/index.ts";
    const [sample, file, split] = process.argv.slice(1);
    const roster = new Set([1, 2, 3].flatMap(n =>
      [...rows(`${sample}/gold-${n}.jsonl`)].map(row => row.key)));
    const keys = new Set(splitSentenceKeysByRank([...roster])[split]);
    for (const row of rows(file)) if (keys.has(row.key)) console.log(JSON.stringify(row));
  ' "$SAMPLE" "$1" "$2"
}
mkdir -p "$WORK/development"
for file in gold-1 gold-3 annotator; do
  sample_records "$SAMPLE/$file.jsonl" development > "$WORK/development/$file.jsonl"
done
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements \
  --left "$WORK/development/gold-1.jsonl" --right "$WORK/development/gold-3.jsonl" \
  > "$WORK/differences.json"
```

The count joins baseline and independent links by sentence key. Each link
is a `(span, entry, sense)` tuple. `points` maps entry and sense pairs to
[particle grammar points](../languages/ja/particle-points.json).
`particle_links` holds links whose surface matches a form and whose sense
is `prt` in [pinned JMdict](../languages/ja/src/dictionary/pins.ts).
`grammar` holds the scored run's single-span `(point, span)` pairs by key.
Join `attribution.jsonl` by key for the source sentence and translation.

```python
def count_omissions(keys, baseline, left, right, particle_links, points, grammar):
    eligible = 0
    omissions = []
    for key in keys:
        agreed = baseline[key] & left[key] & right[key]
        for span, entry, sense in sorted(agreed & particle_links[key]):
            point = points.get((entry, sense))
            if point is None:
                continue
            eligible += 1
            if (point, span) not in grammar[key]:
                omissions.append(dict(key=key, span=span, point=point, humanChecked=False))
    return {"eligible": eligible, "omitted": len(omissions), "rows": omissions}
```

The full count normalized dictionary forms, excluded dropped senses and
reported overlaps, dropped grammar and missing records separately.
The same eligible baseline links supply the denominator for both runs.
Score both archive runs against the same gold exports.

```sh
for file in annotator annotator-2/annotator; do
  pnpm --silent --filter "@jargon/$LANGUAGE" annotate:score --gold-runs "$SAMPLE" \
    --records "$SAMPLE/$file.jsonl" > "$WORK/${file//\//-}.score.json"
done
```

The grammar omissions fell from 62/85 to 5/85 on development and from 57/80
to 11/80 on held-out. Held-out grammar rose from 72/239 to 146/275. Reading
went from 135/171 to 135/174, a drop of 1.36 percentage points with the same
number correct. The archive has only one baseline and 45 held-out sentences.
It shows the finding and the count. It cannot establish a noise allowance or a
promotion decision.
