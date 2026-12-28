// The colours a sentence is read by, as an editor colours code, so a reader sees where one word ends and the next
// begins: a word in its part of speech's colour, a grammar point in another, a particle in a third, and a word less
// common than occasional underlined in its level's hue. The colours are the theme's `--role-*` and `--level-*` tokens, which
// `styles.css` maps to the palette: Dayfox's in the light theme, Duskfox's in the dark.
import type { ReactNode } from "react";
import { levelName, ratingLevel, type LevelName } from "../../levels.ts";
import { cn } from "../../lib/utils.ts";

/**
 * What a token is in its sentence: a word of one of five kinds, a grammar point, a particle, a word of another kind
 * (a conjunction, an interjection), or none of them (punctuation).
 */
export type Role = "noun" | "verb" | "adjective" | "adverb" | "determiner" | "particle" | "grammar" | "word" | "other";

// A mark is a box behind the text (`--mark` in `styles.css`), the one the sentence page highlights a word with
// (`sentenceLinkStyle`), so a word keeps its role's colour through it. Its text and its furigana each take a box of
// their own height, the furigana's set on the text's. A mark keeps the colour it's in: a browser sets a `<mark>` in
// black. A list marks the page's node with it: in a sentence, and in a word's spelling.
export const markClasses = "rounded-sm [background:var(--mark-text)] text-inherit [&_rt>span]:rounded-t-sm [&_rt>span]:bg-mark";

/** How common a word is: its level's name (`src/levels.ts`), lowercased. */
export type Band = Lowercase<LevelName<"frequency">>;

/** The roles with a colour of their own, in the order a key lists them. */
export const keyedRoles = ["noun", "verb", "adjective", "adverb", "determiner", "particle", "grammar"] as const satisfies readonly Role[];

export const roleClasses: Record<Role, string> = {
  noun: "text-role-noun",
  verb: "text-role-verb",
  adjective: "text-role-adjective",
  adverb: "text-role-adverb",
  determiner: "text-role-determiner",
  particle: "text-role-particle",
  grammar: "text-role-grammar",
  word: "text-foreground",
  other: "text-muted-foreground",
};

/**
 * The colour of a word that stands alone, a page's headword or a list's row: its role's, as a sentence colours it. A
 * word of no kind has no colour of its own to take, so it gets no class and stays as it is.
 */
export const standingClass = (role: Role): string | undefined => (role === "word" || role === "other" ? undefined : roleClasses[role]);

// Core, common and occasional words go unmarked: most of a sentence is them. The rest are underlined in their level's
// hue, the one their dots and their page's pills light.
export const bandClasses: Record<Band, string> = {
  core: "",
  common: "",
  occasional: "",
  uncommon: "underline decoration-level-4 decoration-2 underline-offset-[0.25em]",
  rare: "underline decoration-level-5 decoration-2 underline-offset-[0.25em]",
};

/** The bands that underline a word, in the order a key lists them. */
export const underlinedBands = ["uncommon", "rare"] as const satisfies readonly Band[];

export const roleNames: Record<Role, string> = {
  noun: "Noun",
  verb: "Verb",
  adjective: "Adjective",
  adverb: "Adverb",
  determiner: "Determiner",
  particle: "Particle",
  grammar: "Grammar point",
  word: "Other word",
  other: "Unlinked",
};

/**
 * A language's tags for the kinds of word. `token` maps its analyzer's tags, by a tag's first levels, first match
 * first; `"or the word's"` marks a tag the analyzer gives a word that is one kind or another by its use, which takes
 * its dictionary's kind when it has one. `word` maps its dictionary's part-of-speech codes.
 */
interface Tags {
  token: readonly (readonly [tag: string, role: Role, loose?: "or the word's"])[];
  word: readonly (readonly [code: RegExp, role: Role])[];
}

const tags: Record<string, Tags> = {
  // UniDic's tags, as Lindera writes them, and JMdict's codes.
  ja: {
    token: [
      // 元気 and 安全 are nouns that also work as な-adjectives: JMdict says which each is first.
      ["名詞-普通名詞-形状詞可能", "noun", "or the word's"],
      ["名詞", "noun"],
      ["代名詞", "noun"],
      ["動詞", "verb"],
      ["形容詞", "adjective"],
      ["形状詞", "adjective"],
      ["副詞", "adverb"],
      ["連体詞", "determiner"],
      ["助詞", "particle"],
      ["助動詞", "particle"],
      ["接尾辞-名詞的", "noun"],
      ["接尾辞-動詞的", "verb"],
      ["接尾辞-形容詞的", "adjective"],
      ["接尾辞-形状詞的", "adjective"],
      ["接続詞", "word"],
      ["感動詞", "word"],
      ["接頭辞", "word"],
      ["補助記号", "other"],
      ["記号", "other"],
      ["空白", "other"],
    ],
    word: [
      [/^(prt|aux|aux-v|aux-adj|cop|cop-da)$/, "particle"],
      [/^(n|n-.+|pn|num|ctr)$/, "noun"],
      [/^v/, "verb"],
      [/^adj-pn$/, "determiner"],
      [/^adj-/, "adjective"],
      [/^adv/, "adverb"],
    ],
  },
};

/**
 * A word's role by its dictionary's parts of speech: the kind of the first code its language maps, a particle for a
 * particle, auxiliary or copula. A word with no such code, an expression or an interjection, is a word of no kind.
 */
export function wordRole(pos: readonly string[], lang = "ja"): Role {
  const codes = tags[lang]?.word ?? [];
  for (const code of pos) {
    const found = codes.find(([pattern]) => pattern.test(code));
    if (found) return found[1];
  }
  return "word";
}

/**
 * A token's role in its sentence: its analyzer's tag's kind, so a token linked to no word has one too. A token with
 * no tag, or a tag its language doesn't map, takes its word's (`pos`, the word's dictionary codes), and with no word
 * it has none.
 */
export function tagRole(tag: string | undefined, pos: readonly string[] | undefined, lang = "ja"): Role {
  const found = tag === undefined ? undefined : tags[lang]?.token.find(([start]) => tag === start || tag.startsWith(`${start}-`));
  const byWord = pos && wordRole(pos, lang);
  if (!found) return byWord ?? "other";
  return found[2] && byWord && byWord !== "word" ? byWord : found[1];
}

/** A word's band from its rating: its level (`ratingLevel`), the one its row's dots and its page's pills show. */
export function bandOf(rating: number): Band {
  return levelName(ratingLevel(rating), "frequency").toLowerCase() as Band;
}

/** A role's or band's swatch: its name in its colour, or underlined in its level's hue. */
function Swatch({ className, children }: { className: string; children: string }) {
  return <span className={className}>{children}</span>;
}

/**
 * The key to a sentence's colours, as one line of small text: each role named in its colour, then the bands that
 * underline a word. `roles` and `bands` narrow it to the ones a sentence has. With `pick`, each name is a button the
 * sentence outline's island reads (`data-key`): a press picks every token of the sentence in that role or band.
 */
export function RoleKey({ roles = [...keyedRoles], bands = [...underlinedBands], pick, className }: { roles?: Role[]; bands?: Band[]; pick?: boolean; className?: string }) {
  const name = (key: string, swatch: ReactNode) =>
    pick ? (
      <button type="button" data-key={key} aria-pressed={false} className="-mx-1 cursor-pointer rounded-sm px-1 hover:bg-accent aria-pressed:bg-accent">
        {swatch}
      </button>
    ) : (
      swatch
    );
  return (
    <ul aria-label="Colours" className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs", className)}>
      {roles.map((r) => (
        <li key={r}>
          {name(`role:${r}`, <Swatch className={roleClasses[r]}>{roleNames[r]}</Swatch>)}
        </li>
      ))}
      {bands.map((b) => (
        <li key={b}>
          {name(`band:${b}`, <Swatch className={bandClasses[b]}>{`${b[0]!.toUpperCase()}${b.slice(1)} word`}</Swatch>)}
        </li>
      ))}
    </ul>
  );
}
