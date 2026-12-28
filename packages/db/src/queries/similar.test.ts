import { describe, expect, test } from "vitest";
import { pointWeight, similarScore } from "./similar.ts";

describe("similar sentences", () => {
  const noPoints = new Set<number>();
  const rarePoint = new Set([1]);
  const commonPoint = new Set([2]);
  const weight = (point: number) => pointWeight(point === 2 ? 200 : 2, 1000);

  test("applies the meaning floor before blending", () => {
    expect(similarScore(noPoints, noPoints, weight, 0.79)).toBeCloseTo(0.15);
    expect(similarScore(noPoints, noPoints, weight, 0.789)).toBeUndefined();
  });

  test("requires both rarity and enough overlap to list by grammar alone", () => {
    expect(similarScore(rarePoint, rarePoint, weight)).toBe(1);
    expect(similarScore(rarePoint, rarePoint, weight, 0.7)).toBe(0.5);
    expect(similarScore(commonPoint, commonPoint, weight)).toBeUndefined();
    expect(similarScore(rarePoint, new Set([1, 3]), weight)).toBeUndefined();
  });

  test("includes the rarity and overlap boundaries", () => {
    const atRarityFloor = pointWeight(2, 300);
    expect(similarScore(rarePoint, rarePoint, () => atRarityFloor)).toBe(1);
    expect(similarScore(rarePoint, rarePoint, () => pointWeight(3, 300))).toBeUndefined();
    const overlapWeight = (point: number) => point === 1 ? 6 : 2;
    expect(similarScore(rarePoint, new Set([1, 2]), overlapWeight)).toBe(0.75);
  });

  test("ranks shared grammar alongside meaning", () => {
    expect(similarScore(rarePoint, rarePoint, weight, 0.79))
      .toBeGreaterThan(similarScore(rarePoint, noPoints, weight, 0.9)!);
  });
});
