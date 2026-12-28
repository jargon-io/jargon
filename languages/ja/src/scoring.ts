import { type Reference, type ScoredFields, type Span } from "@jargon/annotate";

const kana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー\u3099\u309a]+$/u;

export function normalizeReadings(text: string, fields: ScoredFields): ScoredFields {
  const chars = [...text];
  const allKana = ([start, end]: Span) => kana.test(chars.slice(start, end).join("").normalize("NFKC"));
  return {
    units: fields.units.map((unit) => {
      if (!("entry" in unit) || unit.reading === undefined || !allKana(unit.span)) return unit;
      const normalized = { ...unit };
      delete normalized.reading;
      return normalized;
    }),
    grammar: fields.grammar,
    ...(fields.dropped ? { dropped: fields.dropped.filter((field) => field.kind !== "reading" || !allKana(field.span)) } : {}),
  };
}

export type ParticlePoints = Record<string, Record<string, string>>;

export function validateParticlePoints(points: ParticlePoints, reference: Reference) {
  for (const [entry, senses] of Object.entries(points)) {
    for (const [sense, point] of Object.entries(senses)) {
      const index = Number(sense);
      if (!Number.isInteger(index) || index < 1 || index > (reference.entries.get(entry)?.senses ?? 0)
        || !reference.points.has(point)) {
        throw new Error(`Unknown particle entry, sense or point: ${entry} #${sense} ${point}`);
      }
    }
  }
}

export function addParticlePoints(fields: ScoredFields, points: ParticlePoints): ScoredFields {
  const grammar = [...fields.grammar];
  const present = new Set(grammar.map(({ point, spans }) => JSON.stringify([point, spans])));
  for (const unit of fields.units) {
    if (!("entry" in unit) || unit.sense === undefined) continue;
    const point = points[unit.entry]?.[unit.sense];
    if (!point) continue;
    const spans = [unit.span];
    const key = JSON.stringify([point, spans]);
    if (present.has(key)) continue;
    grammar.push({ point, spans });
    present.add(key);
  }
  return { ...fields, grammar };
}
