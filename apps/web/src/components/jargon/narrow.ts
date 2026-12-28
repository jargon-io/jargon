// An outline narrowed to some of its sentence's tokens: the rows of the nodes over them. The sentence page's
// island narrows it to a selection in the browser, and `SpanOutline` narrows it on the server to the tokens it's given.
// Both keep the rows this rule keeps.

/**
 * Whether the row of a node over the tokens `start` to `end` stays in an outline narrowed to `only`: whether one of
 * them is in `only`. A split pattern covers the words in its gap, as its row holds theirs, so a selected word keeps
 * its row. A node holds every node nested under it, so a row that stays keeps the rows it nests in.
 */
export function touches(start: number, end: number, only: ReadonlySet<number>): boolean {
  for (const p of only) if (p >= start && p <= end) return true;
  return false;
}

/** The most rows an outline shows before it starts narrowed to a part of its sentence. */
export const outlineRows = 4;

/**
 * The tokens a long outline starts narrowed to, or none for an outline of `outlineRows` rows or fewer, which shows
 * whole. A span is a row. The part starts at one node, its seed, a grammar point before a word: with `beyond`, a reader's
 * rating, the node rated least above it, what sits just past what they know; with none, or when nothing is rated above
 * it, the node rated highest, the first of those in the sentence. A word is the seed only when no grammar point is rated. It takes the seed's stretch, or its own tokens when the stretch alone keeps too
 * many rows, then the token after it and the token before it in turn while the rows kept stay within the limit, and last every token of a group it took part of, which may show more rows than the limit.
 */
export function outlineFocus(
  spans: readonly { start: number; end: number; positions: number[]; node: { rating?: number; kind?: string } }[],
  tokens: number,
  beyond?: number,
): number[] | undefined {
  if (spans.length <= outlineRows) return undefined;
  const rows = (only: ReadonlySet<number>) => spans.filter((sp) => touches(sp.start, sp.end, only)).length;
  const seedAmong = (among: typeof spans) => {
    const rated = among.filter((sp) => sp.node.rating !== undefined);
    const past = beyond === undefined ? [] : rated.filter((sp) => sp.node.rating! > beyond).sort((a, b) => a.node.rating! - b.node.rating! || a.start - b.start);
    return past[0] ?? [...rated].sort((a, b) => b.node.rating! - a.node.rating! || a.start - b.start)[0];
  };
  const seed = seedAmong(spans.filter((sp) => sp.node.kind === "grammar")) ?? seedAmong(spans) ?? spans[0]!;
  const stretch = Array.from({ length: seed.end - seed.start + 1 }, (_, i) => seed.start + i);
  const only = new Set(rows(new Set(stretch)) <= outlineRows ? stretch : rows(new Set(seed.positions)) <= outlineRows ? seed.positions : [seed.positions[0] ?? seed.start]);
  return grown(spans, tokens, only);
}

type Stretch = { start: number; end: number; positions?: number[] };

/**
 * A part widened to whole groups: every token of each span that holds one of its tokens, and of the spans over those,
 * so a part never takes half of a group, as その without the 時 of その時. A split pattern adds its own tokens, not the
 * words in its gap, where its tokens are known.
 */
function whole(spans: readonly Stretch[], part: Iterable<number>): number[] {
  const only = new Set(part);
  for (let grew = true; grew; ) {
    grew = false;
    for (const sp of spans) {
      const own = sp.positions ?? Array.from({ length: sp.end - sp.start + 1 }, (_, i) => sp.start + i);
      if (!own.some((p) => only.has(p)) || own.every((p) => only.has(p))) continue;
      for (const p of own) only.add(p);
      grew = true;
    }
  }
  return [...only].sort((a, b) => a - b);
}

/**
 * A part grown from its first tokens: the token after it and the token before it in turn, while the rows kept stay
 * within the limit, then widened to whole groups (`whole`), which may take it past the limit.
 */
function grown(spans: readonly Stretch[], tokens: number, from: Iterable<number>): number[] {
  const rows = (only: ReadonlySet<number>) => spans.filter((sp) => touches(sp.start, sp.end, only)).length;
  const only = new Set(from);
  let [low, high] = [Math.min(...only), Math.max(...only)];
  for (let grew = true; grew; ) {
    grew = false;
    for (const next of [high + 1, low - 1]) {
      if (next < 0 || next >= tokens || rows(new Set([...only, next])) > outlineRows) continue;
      only.add(next);
      [low, high] = [Math.min(low, next), Math.max(high, next)];
      grew = true;
    }
  }
  return whole(spans, only);
}

/**
 * The part of a long outline around one token, as a reader picks it by clicking the token: that token, grown as
 * `outlineFocus` grows its seed. None for an outline that shows whole.
 */
export function outlineFocusAt(spans: readonly Stretch[], tokens: number, at: number): number[] | undefined {
  return spans.length <= outlineRows ? undefined : grown(spans, tokens, [at]);
}
