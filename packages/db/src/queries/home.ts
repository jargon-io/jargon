import { readCharacter, withRating } from "./character.ts";
import type { QueryContext } from "./context.ts";
import { frequencyStats } from "./frequency-stats.ts";
import { memoBy, readerMemo } from "./memo.ts";
import { pageRequest, str } from "./shared.ts";
import { selectSources } from "./source.ts";
import type { Home } from "./types.ts";
import { hits } from "./word.ts";

/** What a homepage draws at random, fixed for a test. */
export interface HomeOptions {
  /** The spotlight character's text. */
  spotlight?: string;
  /** Numbers from 0 to 1 for the draws: `Math.random` by default. */
  random?: () => number;
}

/** How many of the most common kanji the homepage's spotlight is drawn from. */
export const spotlightPool = 500;

// A spotlight character's page, kept: the pool is the few hundred most common kanji.
const readSpotlight = readerMemo((ctx: QueryContext) => memoBy((text: string) => readCharacter(ctx, text)));

/**
 * What the homepage shows for `language`: its `words` most frequent lexemes
 * by Zipf value, and the characters at the first level of `characterScheme`,
 * fewest strokes first. Its sources are every source but the models. The
 * dataset is read-only, so the words are built once per language, and the
 * characters once per scheme.
 */
export async function readHomePage(ctx: QueryContext, language: string, characterScheme: string, words = 20, options: HomeOptions = {}): Promise<Home> {
  const [home, characters, stats, kanjiStats] = await Promise.all([
    cachedHome(ctx, JSON.stringify([language, words])),
    levelCharacters(ctx, JSON.stringify([language, characterScheme])),
    frequencyStats(ctx, language),
    // The tiles' levels are rated by rank among Japanese kanji, as their own pages are.
    frequencyStats(ctx, "ja"),
  ]);
  // The spotlight is drawn from the most common kanji, so it's one a reader meets.
  const pool = stats.kanjiByRank.slice(0, spotlightPool);
  const drawn = options.spotlight ?? pool[Math.floor((options.random ?? Math.random)() * pool.length)];
  const spotlight = drawn === undefined ? undefined : await readSpotlight(ctx, drawn);
  return {
    ...home,
    ...characters,
    coverage: stats.coverage,
    scripts: stats.scripts,
    productive: stats.productive.map((p) => withRating(p, kanjiStats)),
    kanjiCount: stats.kanjiCount,
    ...(spotlight === undefined ? {} : { spotlight }),
  };
}

// Only languages with ranked words are kept, so a request can't grow the cache with made-up names.
export const cachedHome = readerMemo((ctx: QueryContext) => memoBy((key: string) => readHome(ctx, ...(JSON.parse(key) as [string, number])), { keep: (home) => home.words.length > 0 }));

export async function readHome(ctx: QueryContext, language: string, words: number): Promise<Home> {
  const frequent = await ctx.all(
    // A word that shares its counted spelling with one a reader more likely means isn't among the most common.
    `SELECT sr.lexeme_id, sr.zipf FROM spelling_rank sr
     JOIN lexeme l ON l.id = sr.lexeme_id AND l.language = $1
     WHERE sr.counted AND sr.counted_nth = 1
     ORDER BY sr.zipf DESC, sr.lexeme_id LIMIT $2`,
    language,
    pageRequest(1, words).size,
  );
  // A model's source joins only with the themes that show what it made.
  return {
    words: await hits(ctx, frequent.map((r) => Number(r.lexeme_id))),
    characters: [],
    sources: selectSources(ctx).filter((s) => s.kind !== "model"),
  };
}

// The characters at the first level of a character scheme in one language, fewest strokes first, with their first meaning.
// Only schemes the dataset has are kept, so the cache holds no made-up names.
export const levelCharacters = readerMemo((ctx: QueryContext) => memoBy(
  async (key: string): Promise<Pick<Home, "characters" | "characterLevel">> => {
    const [language, scheme] = JSON.parse(key) as [string, string];
    // Each rated by its rank among Japanese kanji, as its own page is.
    const stats = await frequencyStats(ctx, "ja");
    const [first] = await ctx.all(
      "SELECT level, rank FROM character_level WHERE language = $1 AND scheme = $2 ORDER BY rank, level LIMIT 1",
      language,
      scheme,
    );
    if (!first) return { characters: [] };
    const characters = (
      await ctx.all(
        `SELECT c.text, (
           SELECT m.text FROM character_meaning m WHERE m.codepoint = c.codepoint AND m.language = $1
           ORDER BY m.gloss_language <> 'en', m.source_id, m.position LIMIT 1
         ) AS meaning
         FROM character c
         WHERE c.codepoint IN (SELECT codepoint FROM character_level WHERE language = $1 AND scheme = $2 AND rank = $3)
         ORDER BY (SELECT min(count) FROM character_stroke_count s WHERE s.codepoint = c.codepoint AND s.language = $1) NULLS FIRST,
           c.codepoint`,
        language,
        scheme,
        Number(first.rank),
      )
    ).map((r) => withRating({ text: str(r.text), language, ...(r.meaning == null ? {} : { meaning: str(r.meaning) }) }, stats));
    return { characters, characterLevel: { scheme, level: str(first.level) } };
  },
  { keep: (result) => result.characterLevel !== undefined },
));
