import type { QueryContext, Row } from "./context.ts";
import type { ReadingRun, ReadingToken } from "./sentence-readings.ts";
import { claimed, hasKanji, mayBeSpelled, mayReadAsName, readsAsItsName, runReach, shownReadings, spelledRuns } from "./sentence-readings.ts";
import { str } from "./shared.ts";

// Rows by one of their columns, in the order they came.
// A token as `#shownReadings` takes it: where it is, its text, the analyzer's reading and part of speech, and the word
// it's linked to.
export interface ShownToken {
  sentence: number;
  position: number;
  text: string;
  reading?: string;
  pos?: string;
  lexeme?: number;
}

// Tokens in runs of consecutive positions of one sentence, in order, each token once.
export function tokenBlocks(tokens: ShownToken[]): ShownToken[][] {
  const blocks: ShownToken[][] = [];
  for (const t of [...tokens].sort((a, b) => a.sentence - b.sentence || a.position - b.position)) {
    const last = blocks.at(-1)?.at(-1);
    if (last && last.sentence === t.sentence && last.position === t.position) continue;
    if (last && last.sentence === t.sentence && last.position + 1 === t.position) blocks.at(-1)!.push(t);
    else blocks.push([t]);
  }
  return blocks;
}

// A letter or a digit: what isn't a closing quote.
export const wordText = /[\p{L}\p{N}]/u;

// A sentence token row as `#shownReadings` takes it.
export function shownToken(t: Row): ShownToken {
  return {
    sentence: Number(t.sentence_id),
    position: Number(t.position),
    text: str(t.surface),
    ...(t.reading == null ? {} : { reading: str(t.reading) }),
    ...(t.pos == null ? {} : { pos: str(t.pos) }),
    ...(t.lexeme_id == null ? {} : { lexeme: Number(t.lexeme_id) }),
  };
}

// The readings a sentence shows over `tokens` (`shownReadings`), in order. `whole` says they are every token of their
// sentences; otherwise the tokens around each are read first, enough to hold the runs it may be in. Then, in one
// lookup each: the readings of the forms the linked tokens spell, the compounds linked to runs of them with the readings
// of the forms the runs spell, the bracketed readings, and the words and names other runs of them spell.
export async function readTokens(ctx: QueryContext, tokens: ShownToken[], whole = false): Promise<(string | undefined)[]> {
  // A token with no reading of its own may take one from a run: a kanji token the analyzer gave none.
  const asked = tokens.filter((t) => t.reading !== undefined || hasKanji(t.text));
  if (asked.length === 0) return tokens.map((t) => t.reading);
  const tokenRows = (rows: Row[]) => rows.map(shownToken);
  let context = whole
    ? tokens
    : tokenRows(
        await ctx.all(
          `WITH n AS (SELECT * FROM unnest($1::int[], $2::int[]) AS n(sentence_id, position)), w AS (
             SELECT sentence_id, position - ${runReach} AS lo, position + ${runReach} AS hi FROM n
           )
           SELECT DISTINCT t.sentence_id, t.position, t.surface, t.reading, t.pos, t.lexeme_id FROM w
           JOIN sentence_token t ON t.sentence_id = w.sentence_id AND t.position BETWEEN w.lo AND w.hi`,
          asked.map((t) => t.sentence),
          asked.map((t) => t.position),
        ),
      );
  let blocks = tokenBlocks(context);
  if (!whole) {
    // Runs that spell a word are taken longest first along a stretch of kanji tokens, so a stretch the window cuts
    // could be taken another way than in the whole sentence: read a sentence whole where an asked token's stretch
    // reaches the window's edge.
    const at = new Map(blocks.flatMap((block) => block.map((t, i) => [`${t.sentence}:${t.position}`, [block, i] as const])));
    const cut = new Set(
      asked.flatMap((t) => {
        const [block, i] = at.get(`${t.sentence}:${t.position}`) ?? [];
        if (!block || !mayBeSpelled(block[i!]!)) return [];
        let [lo, hi] = [i!, i!];
        while (lo > 0 && mayBeSpelled(block[lo - 1]!)) lo--;
        while (hi < block.length - 1 && mayBeSpelled(block[hi + 1]!)) hi++;
        return (lo === 0 && block[0]!.position > 0) || hi === block.length - 1 ? [t.sentence] : [];
      }),
    );
    if (cut.size > 0) {
      const rows = await ctx.all("SELECT sentence_id, position, surface, reading, pos, lexeme_id FROM sentence_token WHERE sentence_id = ANY($1::int[])", [...cut]);
      context = [...context.filter((t) => !cut.has(t.sentence)), ...tokenRows(rows)];
      blocks = tokenBlocks(context);
    }
  }
  const linked = new Map<string, [number, string]>();
  for (const t of context) if (t.lexeme !== undefined && hasKanji(t.text)) linked.set(`${t.lexeme}\t${t.text}`, [t.lexeme, t.text]);
  const spelled = [...new Map(blocks.flatMap((block) => spelledRuns(block).map(({ position, length }) => {
    const text = block.slice(position, position + length).map((t) => t.text).join("");
    return [text, block[0]!.sentence] as const;
  }))).entries()];
  const [forms, words] = await Promise.all([
    linked.size === 0
      ? []
      : ctx.all(
          `SELECT f.lexeme_id, f.text, l.kind, array_agg(r.text ORDER BY r.position) AS readings
           FROM unnest($1::int[], $2::text[]) AS p(lexeme_id, text) JOIN written_form f ON f.lexeme_id = p.lexeme_id AND f.text = p.text
           JOIN lexeme l ON l.id = f.lexeme_id JOIN reading_form rf ON rf.written_form_id = f.id JOIN reading r ON r.id = rf.reading_id AND r.system = 'kana'
           GROUP BY f.lexeme_id, f.text, l.kind`,
          [...linked.values()].map(([lexeme]) => lexeme),
          [...linked.values()].map(([, text]) => text),
        ),
    // Each text's readings as a word and as a name, a word's first.
    spelled.length === 0
      ? []
      : ctx.all(
          `SELECT p.text, l.kind = 'name' AS name, array_agg(r.text ORDER BY f.lexeme_id, r.position) AS readings
           FROM unnest($1::text[], $2::int[]) AS p(text, sentence_id) JOIN sentence s ON s.id = p.sentence_id
           JOIN written_form f ON f.text = p.text JOIN lexeme l ON l.id = f.lexeme_id AND l.language = s.language
           JOIN reading_form rf ON rf.written_form_id = f.id JOIN reading r ON r.id = rf.reading_id AND r.system = 'kana'
           GROUP BY p.text, l.kind = 'name'`,
          spelled.map(([text]) => text),
          spelled.map(([, sentence]) => sentence),
        ),
  ]);
  const formOf = new Map(forms.map((r) => [`${Number(r.lexeme_id)}\t${str(r.text)}`, { name: r.kind === "name", readings: (r.readings as unknown[]).map(str) }]));
  // The readings each text spells as a word, and as a name.
  const wordReadings = new Map<string, { word: string[]; name: string[] }>();
  for (const r of words) {
    const of = wordReadings.get(str(r.text)) ?? { word: [], name: [] };
    of[r.name ? "name" : "word"] = (r.readings as unknown[]).map(str);
    wordReadings.set(str(r.text), of);
  }
  const shownAt = new Map<string, string | undefined>();
  for (const block of blocks) {
    const sentence = block[0]!.sentence;
    const read = block.map((t): ReadingToken => {
      const form = t.lexeme === undefined ? undefined : formOf.get(`${t.lexeme}\t${t.text}`);
      return {
        text: t.text,
        ...(t.reading === undefined ? {} : { reading: t.reading }),
        ...(t.pos === undefined ? {} : { pos: t.pos }),
        ...(form ? { formReadings: form.readings } : {}),
      };
    });
    // A name reads as its form, whatever the analyzer made of it.
    const names = block.flatMap((t, i): ReadingRun[] => {
      const form = t.lexeme === undefined ? undefined : formOf.get(`${t.lexeme}\t${t.text}`);
      return form?.name && !readsAsItsName(t.reading, form.readings) ? [{ position: i, length: 1, readings: form.readings }] : [];
    });
    const spelledHere = spelledRuns(read, new Set(names.map((name) => name.position))).flatMap((run) => {
      const of = wordReadings.get(block.slice(run.position, run.position + run.length).map((t) => t.text).join(""));
      const named = mayReadAsName(block.slice(run.position, run.position + run.length));
      const readings = of ? [...of.word, ...(named ? of.name : [])] : [];
      return readings.length > 0 ? [{ ...run, readings }] : [];
    });
    const shown = shownReadings(read, [...names, ...claimed(spelledHere)]);
    block.forEach((t, i) => shownAt.set(`${sentence}:${t.position}`, shown[i]));
  }
  return tokens.map((t) => (shownAt.has(`${t.sentence}:${t.position}`) ? shownAt.get(`${t.sentence}:${t.position}`) : t.reading));
}
