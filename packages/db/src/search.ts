/**
 * Normalizes glosses and queries for full-text search. Drop diacritics, lowercase the
 * text, and split at runs of characters outside letters and digits.
 */
export function searchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
