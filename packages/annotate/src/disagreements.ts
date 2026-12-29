import { allUnits, compareSpans, type Span } from "./record.ts";
import { type ScoredFields } from "./score.ts";

export type Answer = ScoredFields & { text: string };

type Difference =
  | { field: "segmentation"; spans: Span[]; left: boolean; right: boolean }
  | { field: "entry" | "reading"; spans: Span[]; left: string | null; right: string | null }
  | { field: "sense"; spans: Span[]; left: number | null; right: number | null }
  | { field: "grammar"; spans: Span[]; point: string; left: boolean; right: boolean };

function* compare(left: Answer, right: Answer): Generator<Difference> {
  const units = (answer: Answer) =>
    new Map([...allUnits(answer.units)].map((unit) => [JSON.stringify(unit.span), unit]));
  const a = units(left);
  const b = units(right);
  const spans = new Map([...a, ...b]);
  const dropped = new Set([...(left.dropped ?? []), ...(right.dropped ?? [])].flatMap((field) =>
    field.kind === "reading" || field.kind === "sense" ? [`${field.kind}:${JSON.stringify(field.span)}`] : []));
  for (const [at, { span }] of [...spans].sort(([, a], [, b]) => compareSpans(a.span, b.span))) {
    const first = a.get(at);
    const second = b.get(at);
    if (!first || !second) {
      yield { field: "segmentation", spans: [span], left: first !== undefined, right: second !== undefined };
      continue;
    }
    const x = "entry" in first ? first.entry : null;
    const y = "entry" in second ? second.entry : null;
    if (x !== y) yield { field: "entry", spans: [span], left: x, right: y };
    if (!("entry" in first) || !("entry" in second) || x !== y) continue;
    if (first.sense !== second.sense && !dropped.has(`sense:${at}`)) {
      yield { field: "sense", spans: [span], left: first.sense ?? null, right: second.sense ?? null };
    }
    if (first.reading !== second.reading && !dropped.has(`reading:${at}`)) {
      yield { field: "reading", spans: [span], left: first.reading ?? null, right: second.reading ?? null };
    }
  }
  const grammar = (answer: Answer) => new Map(answer.grammar.map(({ point, spans }) => {
    spans = [...spans].sort(compareSpans);
    return [JSON.stringify([point, spans]), { point, spans }];
  }));
  const leftGrammar = grammar(left);
  const rightGrammar = grammar(right);
  const leftDropped = left.dropped?.some(({ kind }) => kind === "grammar");
  const rightDropped = right.dropped?.some(({ kind }) => kind === "grammar");
  for (const [at, mark] of new Map([...leftGrammar, ...rightGrammar])) {
    const first = leftGrammar.has(at);
    const second = rightGrammar.has(at);
    if (first === second || (first ? rightDropped : leftDropped)) continue;
    yield { field: "grammar", ...mark, left: first, right: second };
  }
}

export function disagreements(left: ReadonlyMap<string, Answer>, right: ReadonlyMap<string, Answer>) {
  const onlyLeft: string[] = [];
  const onlyRight = [...right.keys()].filter((key) => !left.has(key)).sort();
  const differences: (Difference & { key: string; text: string; surfaces: string[]; humanChecked: false })[] = [];
  let paired = 0;
  for (const key of [...left.keys()].sort()) {
    const first = left.get(key)!;
    const second = right.get(key);
    if (!second) {
      onlyLeft.push(key);
      continue;
    }
    const { text } = first;
    if (text !== second.text) throw new Error(`Source text differs for ${key}`);
    paired++;
    const chars = [...text];
    for (const difference of compare(first, second)) {
      const surfaces = difference.spans.map(([start, end]) => chars.slice(start, end).join(""));
      differences.push({ key, text, ...difference, surfaces, humanChecked: false });
    }
  }
  return { paired, onlyLeft, onlyRight, differences };
}
