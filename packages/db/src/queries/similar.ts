/** Maximum number of related sentences on a sentence page. */
export const similarSentences = 48;
export const meaningCandidates = 100;

const meaningFloor = 0.7;
const similarFloor = 0.3;

/** Scale cosine similarity to the meaning half of a related sentence's score. */
export function meaningScore(cosine: number): number {
  return 0.5 * Math.min(1, Math.max(0, (cosine - meaningFloor) / (1 - meaningFloor)));
}

export function clearsFloor(score: number): boolean {
  return score >= similarFloor;
}
