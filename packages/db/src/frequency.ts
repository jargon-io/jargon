/**
 * The scheme of the dataset's frequency for a kana spelling no word counts as its own, as たべる for 食べる: no word's value sums
 * it, and a use written in kana rates by it (`kanaUseRating` in `difficulty.ts`).
 */
export const kanaSpellingScheme = "spelling";

// Normalize spellings NFKC-normalized and case-folded for Japanese.
export const spellingKey = (text: string) => text.normalize("NFKC").toLowerCase();

/**
 * The spellings a use in the sentences spells, of `forms`, the texts of its word's written forms: those that share the
 * longest start with `surface`, the use's text as the sentence has it, inflected or not. 出来なかった is 出来る, not
 * できる or 出きる. None when no form shares even its first character, as a katakana use of a word with no katakana form.
 */
export function usedSpellings(surface: string, forms: readonly string[]): number[] {
  const text = [...spellingKey(surface)];
  const shared = forms.map((form) => {
    const chars = [...spellingKey(form)];
    let n = 0;
    while (n < chars.length && n < text.length && chars[n] === text[n]) n++;
    return n;
  });
  const longest = Math.max(0, ...shared);
  return longest === 0 ? [] : shared.flatMap((n, i) => (n === longest ? [i] : []));
}
