import terms from "../moderation/terms.json" with { type: "json" };

const japanese = new RegExp(terms.ja.map(RegExp.escape).join("|"), "u");
const english = new RegExp(`(?<![a-z0-9])(?:${terms.en.map(RegExp.escape).join("|")})(?:s|es|ed|ing|ers?)?(?![a-z0-9])`, "u");

export function isReviewCandidate(text: string): boolean {
  const normalized = text.normalize("NFKC").toLowerCase();
  return japanese.test(normalized) || english.test(normalized);
}
