export type Candidate = { id: number; text: string };

export function pickSample(
  sentences: readonly Candidate[], rankedWords: readonly { id: number; forms: string[] }[], size: number,
) {
  const forms = new Map<string, number[]>();
  const lengthsByInitial = new Map<string, Set<number>>();
  for (const [rank, word] of rankedWords.entries()) {
    for (const form of word.forms) {
      if (!form) continue;
      const first = String.fromCodePoint(form.codePointAt(0)!);
      const lengths = lengthsByInitial.get(first) ?? new Set<number>();
      lengths.add(form.length);
      lengthsByInitial.set(first, lengths);
      const list = forms.get(form) ?? [];
      list.push(rank);
      forms.set(form, list);
    }
  }
  const matches = new Map<number, Uint32Array>();
  const byWord = rankedWords.map(() => [] as Candidate[]);
  const sorted = sentences.map((row) => ({ ...row, length: [...row.text].length }))
    .sort((a, b) => a.length - b.length || a.id - b.id);
  const seenTexts = new Set<string>();
  const unique = sorted.filter(({ text }) => {
    if (seenTexts.has(text)) return false;
    seenTexts.add(text);
    return true;
  });
  if (unique.length < size) throw new Error(`Only ${unique.length} eligible distinct sentences for a sample of ${size}`);
  for (const sentence of unique) {
    const found = new Set<number>();
    let start = 0;
    for (const character of sentence.text) {
      for (const length of lengthsByInitial.get(character) ?? []) {
        for (const rank of forms.get(sentence.text.slice(start, start + length)) ?? []) found.add(rank);
      }
      start += character.length;
    }
    if (!found.size) continue;
    matches.set(sentence.id, Uint32Array.from(found));
    for (const rank of found) byWord[rank]!.push(sentence);
  }
  const covered = new Uint8Array(rankedWords.length);
  let coverage = 0;
  const sample = new Map<number, Candidate>();
  const weights = rankedWords.map((_, rank) => Math.floor(10 / Math.sqrt(1 + rank / 1000)) || 1);
  const score = (sentence: Candidate) => {
    let total = 0;
    for (const rank of matches.get(sentence.id) ?? []) {
      if (!covered[rank]) total += weights[rank]!;
    }
    return total;
  };
  const add = (sentence: Candidate) => {
    sample.set(sentence.id, { id: sentence.id, text: sentence.text });
    for (const rank of matches.get(sentence.id) ?? []) {
      if (!covered[rank]) {
        coverage++;
        covered[rank] = 1;
      }
    }
  };
  for (const [rank, candidates] of byWord.entries()) {
    if (sample.size === size) break;
    if (covered[rank] || !candidates.length) continue;
    let best = candidates[0]!;
    let bestScore = score(best);
    for (let i = 1; i < candidates.length; i++) {
      const candidate = candidates[i]!;
      const value = score(candidate);
      if (value > bestScore) {
        best = candidate;
        bestScore = value;
      }
    }
    add(best);
  }
  for (const sentence of unique) {
    if (sample.size === size) break;
    if (!sample.has(sentence.id)) add(sentence);
  }
  return { sample: [...sample.values()], eligible: unique.length, covered: coverage };
}
