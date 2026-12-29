# Check a language's annotations

1. Find faults from unlinked words, independent-vendor disagreements and agreed spans.
2. Count one cause on a frozen development split.
3. Fix the cause with one general change.
4. Score two baseline runs and the change on held-out sentences.
5. Stop when the change passes or the round hits a known limit.

A model judges the language. Code only moves rows. Pin the model's answer as a
file. Turn a fault into a gold case. Keep specific words and sentences out of
code. A second rule written to repair the first is a sign to stop.

Install dependencies ([AGENTS.md](../AGENTS.md)) and run from the repo root
with absolute paths (`LANGUAGE`, pinned `INPUT` JSON, `WORK` outside the repo).
For `N` sentences split evenly at fixed batch size `B`, one round runs seven
half-sample passes (`3.5 * N / B` calls) when the annotator is one comparison
vendor: three on development (baseline, second vendor, change) and four on
held-out (`before-a`, `before-b`, `after`, second vendor). Add `N / B` (one
extra pass per split) if both vendors are separate. Lookup-capable languages
add retries on each pass (10% to 50% in Japanese), plus 4 to 6 judge and review
calls. At `B=1`, expect about 235 to 325 calls for 60 sentences and 775 to
1,060 for 200 (about 30 to 40 and 80 to 115 when running at `B=10`).

### 1. Find faults

Use at least 200 distinct sentences for a decision (about 100 per split) or
fewer for discovery, covering common words, contrasting senses and expressions
with parts. Pin credits, dictionary, grammar catalogue and keys. From an export,
rebuild the input per `languages/<LANGUAGE>/ANNOTATION.md` (join on SHA-256 of
exact text, keeping credits and tokens), verify pins separately, and rerun both
vendors if pins differ. Save split rosters before reading any archived answers:

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:batch keys --input "$INPUT" --split development > "$WORK/development.keys"
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:batch keys --input "$INPUT" --split held-out > "$WORK/held-out.keys"
```

Filter archived exports to `$WORK/development.keys` so held-out stays sealed
until the fix is frozen. Report and exclude any leaked key. Run the development
queue (`--split development`, fresh `--out "$QUEUE"`) per
`languages/<LANGUAGE>/ANNOTATION.md` (`annotate:batch claim`, `check`, `import`,
`records`, default `--batch-size 1`). Send each batch's `system` and `user`
with the `output` schema from `annotate:batch schema`, keep raw replies, and
wrap answers per `answerSchema` (`version`, `task`, `batchId` from the claim,
full `model`, `route`, `annotations`). Probe at `B=1` until answers return
complete, then pick fixed `B`. Repeat until `claim` returns `null` or only
persistently rejected sentences remain, export `$FIRST`, record missing keys,
and pin prompt, settings and exports.

Check unlinked spans against the lexicon on `$FIRST` before comparing vendors:

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:lexicon-gaps --input "$INPUT" --records "$FIRST" > "$WORK/lexicon-gaps.json"
```

It ranks `matched` out of `unlinked` units in the export (including expression
parts), commonest first, as leads for review. Check what the saved batch sent
(candidate IDs and dictionary fields such as sense usage notes) before blaming
the model or prompt.

If the language supports lookups, rerun the queue in a fresh `--out` with
`--lookup-from "$FIRST"` on `claim`, `import`, `records` (keeping `--split`)
and on `check` (with `--input`, `--batch`, `--answer` and no `--out` or
`--split`) to export `$SECOND`, keeping both passes, then compare and merge
into `$LEFT` (`merge` fails on missing retries):

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:review compare --records "$FIRST" --after "$SECOND" > "$WORK/lookup.json"
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:review merge --records "$FIRST" --after "$SECOND" > "$LEFT"
```

Without lookups, set `LEFT="$FIRST"`. Repeat the full workflow (including
lookups) with a second vendor as `$RIGHT`, then inspect uncertain marks,
disagreements (joining keys to `$INPUT` for dictionary, translations and
credits) and a sample of agreed spans:

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:review marks --records "$LEFT" > "$WORK/marks.jsonl"
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements --left "$LEFT" --right "$RIGHT" > "$WORK/differences.json"
```

Two agreeing models can both lack the same input or miss the same fault, and an
expression and its parts can both be valid.

### 2. Count one cause

Save a count script over baseline, independent exports and source rows across
all development keys (including agreements), separating missing candidates,
wrong choices and source errors. Confirm the fault on the current baseline
before writing a fix. If it appears only in archived answers, pick another
cause or stop.

Blind a fresh judge to answer origins with at least two known correct and two
known wrong controls per judged field (fluent review or published examples).
Ask for `correct`, `wrong` or `unclear` with source evidence and require every
control to pass (abstentions count as misses). Leave failed-control fields
unresolved and mark unchecked verdicts and provisional gold rows
`humanChecked: false`.

### 3. Fix the cause

Make one general change: fix source data, improve candidate retrieval, or
clarify a general prompt instruction. Record special-rule causes as known
limits. Add development cases with source credits to the language's gold set,
outside held-out. Verify split keys did not drift
(`pnpm --silent --filter "@jargon/$LANGUAGE" annotate:batch keys --input "$INPUT" --split "$SPLIT" | diff "$WORK/$SPLIT.keys" -`
for each split), rerun the full development workflow (including lookups) in a
fresh queue with the same settings, rerun the count script, and freeze the fix
before opening held-out.

### 4. Score held-out results

In separate `--split held-out` queues, run the full workflow (including
lookups) twice on the original checkout and input (`before-a`, `before-b`) and
once on the frozen change (`after`), saving `$WORK/{before-a,before-b,after}.jsonl`.
For a prompt change, test on untouched random sentences (such as held-out), run
`pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements --left "$WORK/before-b.jsonl" --right "$WORK/after.jsonl"`
and read every changed link in context: a fix can drop another class without
moving a field score.

Run the comparison vendors, with lookups, on the original held-out input to
freeze eligible occurrences (or freeze on `before-a` and compare `before-b`
with `after` if baseline-dependent), checking for missing keys. Build `GOLD` in
the [per-field gold format](../packages/annotate/src/score.ts) (one `held-out`
row per key, judged from the comparison export and source rows without
consulting tested answers, leaving uncertain positions open). Set
`partial: true` and `grammarAbsenceKnown: false` when only sampled positions
are judged:

```sh
for run in before-a before-b after; do
  pnpm --silent --filter "@jargon/$LANGUAGE" annotate:score --gold "$GOLD" --records "$WORK/$run.jsonl" > "$WORK/$run.score.json"
done
```

Read `heldOut` coverage, `correct/total` on `segmentation`, `entry`, `sense`,
`reading` and `grammar`, grammar recall, and rerun the frozen cause script on
the same eligible occurrences. Record denominators, missing keys and sparse
fields. Partial gold can count a correct extra link as wrong: when a rate
falls, inspect extra links and raw correct counts before calling a regression.

### 5. Stop

Each field's noise allowance is the absolute difference between the two
baseline fractions. A field regresses only if `after` falls below their mean by
more than that allowance. Zero reviewed items give no evidence. Treat sparse
fields or too few cause occurrences as inconclusive. Keep the fix when held-out
cause faults drop, coverage holds on the same keys, and no field regresses past
its allowance. Otherwise stop and record the limit. Stop at the call budget or
when the next change needs an exception. The PR links pinned inputs, records
and evidence, and reports the cause script, before and after counts with
denominators, all five held-out field scores, coverage, model IDs, control
scores and remaining limits.

## Worked Japanese example

In the 90-sentence [public annotation sample](https://github.com/jargon-io/jargon/releases/tag/annotation-sample-2026-12-28)
(45 development, 45 held-out), agreed standalone particle links often lacked
matching particle grammar tags. The revision cut omissions from 62/85 to 5/85
on development and from 57/80 to 11/80 on held-out. Held-out grammar rose from
72/239 to 146/275. Reading went from 135/171 to 135/174 (same correct count,
larger denominator). With one baseline and 45 held-out sentences, the archive
illustrates cause counting and partial scoring, not a promotion decision.
