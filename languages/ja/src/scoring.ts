import { type ScoredFields, type Span, type Unit } from "@jargon/annotate";

const kana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー\u3099\u309a]+$/u;

export function normalizeReadings(text: string, fields: ScoredFields): ScoredFields {
  const chars = [...text];
  const allKana = ([start, end]: Span) => kana.test(chars.slice(start, end).join("").normalize("NFKC"));
  function normalize(unit: Unit): Unit {
    if (unit.children) unit = { ...unit, children: unit.children.map(normalize) };
    if (!("entry" in unit) || unit.reading === undefined || !allKana(unit.span)) return unit;
    const normalized = { ...unit };
    delete normalized.reading;
    return normalized;
  }
  return {
    units: fields.units.map(normalize),
    grammar: fields.grammar,
    ...(fields.dropped ? { dropped: fields.dropped.filter((field) => field.kind !== "reading" || !allKana(field.span)) } : {}),
  };
}
