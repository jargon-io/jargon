/**
 * Groups translations that differ only in case, surrounding whitespace or trailing punctuation.
 * A sentence list keeps the easiest sentence for each key.
 */
export function translationKey(text: string): string {
  return text.trim().replace(/[\s\p{P}]+$/u, "").toLowerCase();
}
