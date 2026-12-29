import { type Answer } from "./disagreements.ts";
import { allUnits, type Reason, type Span } from "./record.ts";

type Occurrence = { key: string; span: Span; reason: Reason; humanChecked: false };
type Match = { surface: string; entries: readonly string[]; occurrences: Occurrence[] };

export function lexiconGaps(
  answers: ReadonlyMap<string, Answer>,
  entriesForSurface: (surface: string) => readonly string[],
) {
  let unlinked = 0;
  let matched = 0;
  const bySurface = new Map<string, Match>();
  for (const [key, { text, units }] of answers) {
    const chars = [...text];
    for (const unit of allUnits(units)) {
      if ("entry" in unit) continue;
      unlinked++;
      const [start, end] = unit.span;
      const surface = chars.slice(start, end).join("");
      let match = bySurface.get(surface);
      if (!match) {
        const entries = [...new Set(entriesForSurface(surface))];
        if (!entries.length) continue;
        match = { surface, entries, occurrences: [] };
        bySurface.set(surface, match);
      }
      match.occurrences.push({ key, span: unit.span, reason: unit.reason, humanChecked: false });
      matched++;
    }
  }
  const matches = [...bySurface.values()].map((match) => ({ ...match, count: match.occurrences.length }));
  matches.sort((a, b) => {
    if (a.count !== b.count) return b.count - a.count;
    if (a.surface === b.surface) return 0;
    return a.surface < b.surface ? -1 : 1;
  });
  return { unlinked, matched, matches };
}
