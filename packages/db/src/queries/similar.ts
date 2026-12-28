/** Maximum number of related sentences on a sentence page. */
export const similarSentences = 48;
export const meaningCandidates = 100;
export const candidatePoints = 8;
export const candidatesPerPoint = 4000;
export const grammarCandidates = 200;

const meaningFloor = 0.7;
const similarFloor = 0.3;
const strongGrammar = 0.75;
const grammarWeight = 0.5;
export const rarePointWeight = Math.log(150);

/** Inverse document frequency of a grammar point in its language. */
export function pointWeight(sentences: number, total: number): number {
  return Math.log(Math.max(total, 1) / Math.max(1, Math.min(sentences, total)));
}

/** The score of a candidate that clears the meaning or rare-grammar floor. */
export function similarScore(
  target: ReadonlySet<number>,
  candidate: ReadonlySet<number>,
  weight: (point: number) => number,
  cosine?: number,
): number | undefined {
  let shared = 0;
  let either = 0;
  let rare = false;
  for (const point of target) {
    const w = weight(point);
    either += w;
    if (candidate.has(point)) {
      shared += w;
      rare ||= w >= rarePointWeight;
    }
  }
  for (const point of candidate) {
    if (!target.has(point)) either += weight(point);
  }
  const grammar = either > 0 ? shared / either : 0;
  const meaning = cosine === undefined ? undefined : Math.min(1, Math.max(0, (cosine - meaningFloor) / (1 - meaningFloor)));
  if ((meaning ?? 0) < similarFloor && !(rare && grammar >= strongGrammar)) return undefined;
  return meaning === undefined ? grammar : grammarWeight * grammar + (1 - grammarWeight) * meaning;
}
