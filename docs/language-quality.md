# Check a language's annotations

1. Find faults by comparing independent answers and spot-checking agreements.
2. Count one cause on a frozen development sample.
3. Fix the cause with one general change.
4. Score two baseline runs and the change on held-out sentences.
5. Stop when the change passes or the round reaches a known limit.

A model judges the language. Code only moves rows. Pin the model's answer as a
file. Turn a fault into a gold case. Keep specific words and sentences out of
code. A second rule written to repair the first is a sign to stop.

Use Bash at the repo root. Set `LANGUAGE` to the language package name,
`INPUT` to its pinned sample JSON, and `WORK` to a directory outside the repo.
Use absolute paths. Install dependencies as described in [AGENTS.md](../AGENTS.md).

### 1. Find faults

Start with at least 200 distinct sentences for a decision, about 100 per split.
Use a smaller sample for discovery. Include common words, contrasting senses,
and expressions with parts. Pin source and translation credits, candidate
dictionary, grammar catalogue and sample keys in the language's annotation
input format. Keep held-out judgments sealed until the fix is frozen.

Run the file queue on development with two different model vendors and a
separate `QUEUE` per run. Use the same input for both. Set `SPLIT=development`.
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

Run `keys` once before opening answers. It prints the frozen key lists.
`claim` prints the batch path and ID. Send the batch's messages and schema to
the model. Save its answer with the batch metadata, full model ID and route.
`check` and `import` list accepted, rejected and repaired answers. Repeat until
both exports have the same keys or the missing keys are recorded. Pin the
input, prompt, model settings, raw answers and exports.

Set `LEFT` and `RIGHT` to the development exports.

```sh
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements \
  --left "$LEFT" --right "$RIGHT" > "$WORK/differences.json"
```

Inspect the paired count, missing keys and competing labels by field. Join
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
to reproduce its 45 development and 45 held-out keys.
Use `sha256sum -c` if `shasum` is unavailable.

```sh
LANGUAGE=ja
(cd "$SAMPLE" && shasum -a 256 -c SHA256SUMS)
sample_records() {
  node --input-type=module -e '
    import { rows, splitSentenceKeysByRank } from "./packages/annotate/src/index.ts";
    const [roster, file, split, output] = process.argv.slice(1);
    const keys = new Set(splitSentenceKeysByRank([...rows(roster)].map(row => row.key))[split]);
    if (output === "keys") for (const key of keys) console.log(key);
    else for (const row of rows(file)) if (keys.has(row.key)) console.log(JSON.stringify(row));
  ' "$SAMPLE/gold-1.jsonl" "$1" "$2" "${3:-records}"
}
mkdir -p "$WORK/development"
for file in gold-1 gold-3 annotator; do
  sample_records "$SAMPLE/$file.jsonl" development > "$WORK/development/$file.jsonl"
done
pnpm --silent --filter "@jargon/$LANGUAGE" annotate:disagreements \
  --left "$WORK/development/gold-1.jsonl" --right "$WORK/development/gold-3.jsonl" \
  > "$WORK/differences.json"
```

The query found baseline dictionary links with the same span, entry and sense
in both independent exports. It kept matching `prt` senses in pinned JMdict
that have a grammar point in [the particle map](../languages/ja/particle-points.json).
Run the same predicate on before and after records. Freeze eligibility from
the baseline. Count overlapping spans, dropped grammar and missing records
apart from omissions. Every linguistic judgment here has `humanChecked: false`.
This historical count conditions on baseline links to isolate omissions in
records that already found the particle sense. The archive has no second
baseline for an independent comparison on that cohort.

Download the [pinned JMdict archive](https://github.com/scriptin/jmdict-simplified/releases/download/3.6.2%2B20261201004531/jmdict-eng-3.6.2%2B20261201004531.json.tgz)
to `JMDICT`. Verify it against the [dictionary pin](../languages/ja/src/dictionary/pins.ts)
and extract `jmdict-eng-3.6.2.json` to `WORK`. Save this query as `$WORK/count-particles.py`.

```python
import json, sys, unicodedata
from collections import Counter
from pathlib import Path

def keyed(path): return {row["key"]: row for row in map(json.loads, Path(path).open())}
def units(nodes):
    for unit in nodes:
        yield unit
        yield from units(unit.get("children", []))

def links(row):
    dropped = {tuple(f["span"]) for f in row.get("dropped", []) if f["kind"] == "sense"}
    return {(tuple(u["span"]), u["entry"], str(u["sense"])) for u in units(row["annotation"]["units"])
            if u.get("entry") and u.get("sense") and tuple(u["span"]) not in dropped}

def kana(text):
    return "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c
                   for c in unicodedata.normalize("NFKC", text))

def result(row, point, a, b):
    if row is None: return "missing-record"
    spans = [g["spans"] for g in row["annotation"]["grammar"] if g["point"] == point]
    if [[a, b]] in spans: return "exact"
    if any(f["kind"] == "grammar" for f in row.get("dropped", [])): return "unknown"
    if any(s < b and a < e for group in spans for s, e in group): return "overlap"
    return "omitted"

keys = Path(sys.argv[1]).read_text().splitlines()
left, right, baseline, answers = map(keyed, sys.argv[2:6])
mapping, dictionary = (json.loads(Path(path).read_text()) for path in sys.argv[6:])
words = {f"jmdict/{word['id']}": word for word in dictionary["words"]}
rows = []
available = baseline.keys() & left.keys() & right.keys()
missing_reference = sorted(set(keys) - available)
for key in keys:
    if key not in available: continue
    before = baseline[key]
    text = before["annotation"]["text"]
    for (a, b), entry, sense in sorted(links(before) & links(left[key]) & links(right[key])):
        point = mapping.get(entry, {}).get(sense)
        if point is None: continue
        word = words[entry]
        forms = {kana(form["text"]) for kind in ("kana", "kanji") for form in word[kind]}
        if kana(text[a:b]) in forms and "prt" in word["sense"][int(sense) - 1]["partOfSpeech"]:
            rows.append(dict(key=key, span=[a, b], point=point, humanChecked=False,
                             result=result(answers.get(key), point, a, b)))
print(json.dumps(dict(eligible=len(rows), counts=Counter(r["result"] for r in rows),
                      missingReference=missing_reference, rows=rows)))
```

After freezing the query, compare both archive runs on both splits. Join
`attribution.jsonl` by `key` for the source sentence and translation.

```sh
printf '%s  %s\n' 7cfd77275c340adce8bd71041a6f5d36a3f27c8b459f7a650c8f74b87ce0c5c1 "$JMDICT" | shasum -a 256 -c -
tar -xzf "$JMDICT" -C "$WORK" jmdict-eng-3.6.2.json
for split in development held-out; do
  mkdir -p "$WORK/$split"
  sample_records "$SAMPLE/gold-1.jsonl" "$split" keys > "$WORK/$split.keys"
  for file in gold-1 gold-3 annotator; do
    sample_records "$SAMPLE/$file.jsonl" "$split" > "$WORK/$split/$file.jsonl"
  done
  sample_records "$SAMPLE/annotator-2/annotator.jsonl" "$split" > "$WORK/$split/after.jsonl"
  for run in annotator after; do
    python3 "$WORK/count-particles.py" "$WORK/$split.keys" "$WORK/$split/gold-1.jsonl" \
      "$WORK/$split/gold-3.jsonl" "$WORK/$split/annotator.jsonl" "$WORK/$split/$run.jsonl" \
      languages/ja/particle-points.json "$WORK/jmdict-eng-3.6.2.json" > "$WORK/$split/$run.count.json"
  done
done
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
