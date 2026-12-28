import { describe, expect, test } from "vitest";
import { commonPart, crowdedRows, meaningPart, merge, rank, score, textPart, uncrowd, type Candidate, type Features } from "./ranking.ts";

describe("score", () => {
  test("weighs a text match by its route and how, less a step for each sense before the one that matched", () => {
    expect(textPart({ route: "spelling", how: "exact" })).toBe(1);
    expect(textPart({ route: "spelling", how: "prefix" })).toBeLessThan(textPart({ route: "gloss", how: "exact" }));
    expect(textPart({ route: "gloss", how: "exact", position: 1 })).toBeLessThan(textPart({ route: "gloss", how: "exact", position: 0 }));
    expect(textPart({ route: "gloss", how: "exact", position: 50 })).toBe(textPart({ route: "gloss", how: "exact", position: 5 }));
    // An exact gloss beats a reading its romaji spells: "same" is 同じ before 鮫.
    expect(textPart({ route: "gloss", how: "exact" })).toBeGreaterThan(textPart({ route: "romaji", how: "exact" }));
    expect(textPart(undefined)).toBe(0);
  });

  test("scales similarity by kind, from nothing at the floor to all at the ceiling", () => {
    expect(meaningPart("word", 0.4)).toBe(0);
    expect(meaningPart("word", 0.95)).toBe(1);
    // Sentences sit nearer their queries than words do: the same similarity counts for less.
    expect(meaningPart("sentence", 0.8)).toBeLessThan(meaningPart("word", 0.8));
    expect(meaningPart("word", undefined)).toBe(0);
  });

  test("counts a common, easy, leveled word with many sentences as common", () => {
    const easy: Features = { rating: 700, level: 1, common: true, sentences: 5000 };
    const rare: Features = { rating: 2300, sentences: 0 };
    expect(commonPart(easy)).toBeGreaterThan(0.8);
    expect(commonPart(rare)).toBeLessThan(0.1);
    // Of words that share a spelling and its Zipf value, the easier level counts for more: 人【ひと】 before 人【じん】.
    expect(commonPart({ rating: 880, level: 1 })).toBeGreaterThan(commonPart({ rating: 880, level: 5 }));
    // No level counts as the rating does, not as the hardest level.
    expect(commonPart({ rating: 1000 })).toBeGreaterThan(commonPart({ rating: 1000, level: 5 }));
  });

  test("takes the weight of a dated word off its score", () => {
    const f: Features = { text: { route: "reading", how: "exact" }, rating: 1500 };
    expect(score("word", { ...f, dated: true }).score).toBeLessThan(score("word", f).score);
    expect(score("word", { ...f, dated: true }).dated).toBeLessThan(0);
  });
});

describe("rank", () => {
  test("orders candidates by score, a tie by kind and then by ID", () => {
    const exact: Features = { text: { route: "spelling", how: "exact" } };
    const ranked = rank([
      { kind: "sentence", id: 1, features: exact },
      { kind: "word", id: 9, features: { text: { route: "spelling", how: "prefix" } } },
      { kind: "word", id: 3, features: exact },
      { kind: "word", id: 2, features: exact },
    ]);
    expect(ranked.map((c) => `${c.kind}/${c.id}`)).toEqual(["word/2", "word/3", "sentence/1", "word/9"]);
    expect(ranked[0]!.score.score).toBe(ranked[0]!.score.text);
  });
});

describe("merge", () => {
  test("makes a node found by text and by meaning one candidate, with its best text match and its similarity", () => {
    const merged = merge([
      { kind: "word", id: 1, features: { text: { route: "gloss", how: "contains" }, rating: 1200 } },
      { kind: "word", id: 1, features: { text: { route: "gloss", how: "exact" } } },
      { kind: "word", id: 1, features: { similarity: 0.8 }, meaningSense: "to eat" } as Candidate,
      { kind: "character", id: 1, features: { text: { route: "character", how: "exact" } } },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toEqual({
      kind: "word",
      id: 1,
      meaningSense: "to eat",
      features: { text: { route: "gloss", how: "exact" }, rating: 1200, similarity: 0.8 },
    });
  });
});

describe("crowded kinds", () => {
  const text = { route: "spelling", how: "prefix" } as const;
  const word = (id: number, rating: number): Candidate => ({ kind: "word", id, features: { text, rating } });
  const name = (id: number, rating: number): Candidate => ({ ...word(id, rating), crowded: "name" });
  const ids = (candidates: Candidate[]) => candidates.map((c) => c.id);

  test("ranks a name after a word of the same score, and before a word of a lower one", () => {
    expect(ids(rank([name(1, 1500), word(2, 1500), word(3, 2000)]))).toEqual([2, 1, 3]);
  });

  test("keeps the first of the names where they rank, and counts the rest", () => {
    const ranked = rank([name(1, 1000), word(2, 1100), name(3, 1200), name(4, 1300), word(5, 1400), name(6, 1500), name(7, 1600)]);
    const { listed, more } = uncrowd(ranked);
    expect(ids(listed)).toEqual([1, 2, 3, 4, 5]);
    expect(more).toEqual([{ kind: "name", count: 5 - crowdedRows.name }]);
  });

  test("leaves a list alone that has no more names than it keeps, or nothing but names", () => {
    const few = rank([word(1, 1000), name(2, 1100), name(3, 1200)]);
    expect(uncrowd(few)).toEqual({ listed: few, more: [] });
    const names = rank([1, 2, 3, 4, 5].map((id) => name(id, 1000 + id)));
    expect(uncrowd(names)).toEqual({ listed: names, more: [] });
  });
});
