# Check a language's annotations

1. Find faults from unlinked words, independent-vendor disagreements and agreed spans.
2. Count one cause on a frozen development split.
3. Fix the cause with one general change.
4. Score two baseline runs and the change on held-out sentences.
5. Stop when the change passes or the round hits a known limit.

A model judges the language. Code only moves rows. Pin the model's answer as a
file. Turn a fault into a gold case. Keep specific words and sentences out of
code. A second rule written to repair the first is a sign to stop.

From the repo root ([AGENTS.md](../AGENTS.md)), set `LANGUAGE`, `INPUT` (pinned
sample JSON) and `WORK` (outside the repo), using absolute paths.

For `N` sentences split evenly at batch size `B`, one full round runs seven
half-sample passes (`3.5 * N / B` calls) when the annotator is one vendor:
three on development (baseline, second vendor, change) and four on held-out
(`before-a`, `before-b`, `after`, second vendor). Lookup retries run on each
pass (10% to 50% of sentences in Japanese), plus 4 to 6 judge and review calls.
At `B = 1`, expect 235 to 325 calls for 60 sentences and 775 to 1,060 for 200
(at `B = 10`, 30 to 40 and 80 to 115). Add `N / B` plus lookups if both
comparison vendors are separate from the annotator.

### 1. Find faults

Use at least 200 distinct sentences for a decision (about 100 per split), or
fewer for discovery. Pin credits, dictionary, grammar catalogue and keys. From
an annotation export, rebuild the matching queue input per
`languages/<LANGUAGE>/ANNOTATION.md` (join on SHA-256 of exact text), verify
input pins separately, and rerun both vendors if pins differ.

Save the frozen split rosters first, before reading any archived answers:

```sh
batch() { pnpm --silent --filter "@jargon/$LANGUAGE" annotate:batch "$@"; }
batch keys --input "$INPUT" --split development > "$WORK/development.keys"
batch keys --input "$INPUT" --split held-out > "$WORK/held-out.keys"
```

Filter archived exports to `$WORK/development.keys` before reading so held-out
answers stay sealed until the fix is frozen. Report and exclude any leaked key.

Run the file queue on `SPLIT=development` with a fresh queue directory `QUEUE`
and export path `RECORDS`:

```sh
scope=(--input "$INPUT" --out "$QUEUE" --split "$SPLIT")
batch claim "${scope[@]}" --batch-size 1
batch check --input "$INPUT" --batch "$BATCH" --answer "$ANSWER"
batch import "${scope[@]}" --batch-id "$ID" --answer "$ANSWER"
batch records "${scope[@]}" > "$RECORDS"
```

`claim` prints `{ batchId, path, sentences }` (default `--batch-size 1`), or
`null` when done. Send each batch file's `system`, `user` and `answerSchema` to
a model, save the raw reply, and write `$ANSWER` per `batch schema` (copying
`version`, `task` and `batchId` from the claim, with full `model`, `route` and
`annotations`). Repeat until `claim` returns `null` or missing keys are logged.

Run the lexicon check on the first development export before comparing vendors:

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:lexicon-gaps \
  --input "$INPUT" --records "$RECORDS" > "$WORK/lexicon-gaps.json"
```

It ranks `matched` out of `unlinked` units (including expression parts),
commonest first, with entry IDs and spans. Check what the saved batch sent
(candidate IDs and dictionary fields such as sense usage notes) before blaming
the model or prompt.

If `languages/<LANGUAGE>/ANNOTATION.md` documents lookup requests, set
`FIRST="$RECORDS"` and rerun the batch loop with `--out "$SECOND_QUEUE" --lookup-from "$FIRST"`
(`--lookup-from "$FIRST"` without `--out` on `check`) to export `$SECOND`.
Compare and merge (`review merge` fails if any requested retry is missing):

```sh
review() { pnpm --silent --filter "@jargon/$LANGUAGE" annotate:review "$@"; }
review compare --records "$FIRST" --after "$SECOND" > "$WORK/lookup.json"
review merge --records "$FIRST" --after "$SECOND" > "$MERGED"
```

Repeat with a second vendor on the same input (`LEFT` is the baseline's final
development export, `RIGHT` the second vendor's):

```sh
review marks --records "$LEFT" > "$WORK/marks.jsonl"
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements \
  --left "$LEFT" --right "$RIGHT" > "$WORK/differences.json"
```

Inspect `marks.jsonl` (uncertain links), `differences.json` (competing labels
joined to dictionary, translations and credits) and a sample of agreed spans.
Two agreeing models can both lack the same input or miss the same fault, and an
expression and its parts can both be valid. Check display faults with `pnpm dev`
([AGENTS.md](../AGENTS.md#web)) or [built packs](packs.md#load-built-packs).

### 2. Count one cause

Save a count script over the baseline, independent exports and source rows
across all development keys, including agreements, separating missing
candidates, wrong choices, source errors and display errors
([worked query](#worked-japanese-example)). Confirm the fault on the current
baseline before writing a fix. If it appears only in archived answers, pick
another cause or stop.

In an unfamiliar language, blind a fresh judge to answer origins and mix at
least two known correct and two known wrong controls per judged field (from
fluent review or published examples). Ask for `correct`, `wrong` or `unclear`
with source evidence. Require every control to pass (abstentions count as
misses). Leave failed-control fields unresolved and mark unchecked verdicts and
provisional gold rows `humanChecked: false`.

### 3. Fix the cause

Make one general change: fix source data, improve candidate retrieval, or
clarify a general prompt instruction. Record special-rule causes as known
limits. Add verified or provisional development cases with source credits to
the language's gold set, outside held-out.

Verify keys did not drift (`batch keys --input "$INPUT" --split "$SPLIT" | diff "$WORK/$SPLIT.keys" -`
for both splits), rerun development in a fresh queue with the same settings,
rerun the count script, and freeze the fix (commit or patch) before opening
held-out.

### 4. Score held-out results

Set `SPLIT=held-out`. In separate queues, run two unchanged baseline runs
(`before-a`, `before-b`) from the original checkout and input, and one run of
the frozen change (`after`), saving `$WORK/{before-a,before-b,after}.jsonl`.

For a prompt change, test on random sentences that never informed prompt edits.
Run `annotate:disagreements --left "$WORK/before-b.jsonl" --right "$WORK/after.jsonl"`
and read every changed link in context. A fix can drop another class without
moving a field score.

Run the second vendor on the original held-out input to freeze eligible
occurrences (or freeze on `before-a` and compare `before-b` with `after` if
baseline-dependent). Build one `GOLD` file in the
[per-field gold format](../packages/annotate/src/score.ts) with one `held-out`
row per key in `$WORK/held-out.keys`, judged independently of tested answers,
leaving uncertain positions open:

```sh
for run in before-a before-b after; do
  pnpm --silent --filter "@jargon/$LANGUAGE" annotate:score \
    --gold "$GOLD" --records "$WORK/$run.jsonl" > "$WORK/$run.score.json"
done
```

(`--gold-runs` scores against multi-vendor exports instead of `GOLD`, as in the
worked example.) Read `heldOut` coverage, `correct/total` on `segmentation`,
`entry`, `sense`, `reading` and `grammar`, grammar recall, and the frozen cause
script on the same eligible occurrences. A partial gold file can count a
correct extra link as wrong. When a rate falls, inspect extra links and raw
correct counts before calling it a regression.

### 5. Stop

Each field's noise allowance is the absolute difference between the two
baseline fractions. A field regresses only if `after` falls below their mean by
more than that allowance. Treat zero-item, sparse, or low-count fields as
inconclusive, and enlarge the sample if your call budget allows.

Keep the fix when held-out cause faults drop, coverage holds on the same keys,
and no field regresses past its allowance. Otherwise stop and record the limit.
Stop at your call budget or when the next change needs an exception.

The PR must link pinned inputs, records and source evidence, and report the
cause script, before and after counts with denominators, all five held-out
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
