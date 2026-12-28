// What a search marks in a sentence it lists: the tokens that spell the query, as an entry's list marks its word.
// The server marks them; a story marks a fixture's sentence the same way.

/**
 * The positions of the tokens that spell `needle`, at each place their joined text holds it. `spell` reads a token
 * another way, such as by its reading.
 */
export function queryPositions<T extends { text: string }>(tokens: readonly T[], needle: string, spell: (token: T) => string = (t) => t.text): Set<number> {
  const positions = new Set<number>();
  if (!needle) return positions;
  const spelled = tokens.map(spell);
  const starts: number[] = [];
  let joined = "";
  for (const t of spelled) {
    starts.push(joined.length);
    joined += t;
  }
  for (let at = joined.indexOf(needle); at !== -1; at = joined.indexOf(needle, at + needle.length)) {
    const end = at + needle.length;
    spelled.forEach((t, p) => {
      if (starts[p]! < end && starts[p]! + t.length > at) positions.add(p);
    });
  }
  return positions;
}

/**
 * The tokens with those that spell `needle` marked, as a listed sentence marks its page's word. A marked token links to
 * nothing: the row around it is the link. A token marked already stays marked. `spell` is `queryPositions`'.
 */
export function markQuery<T extends { text: string; marked?: boolean; entry?: unknown }>(tokens: readonly T[], needle: string, spell?: (token: T) => string): T[] {
  const marked = queryPositions(tokens, needle, spell);
  if (marked.size === 0) return [...tokens];
  return tokens.map((token, p) => {
    if (!marked.has(p) || token.marked) return token;
    const markedToken = { ...token, marked: true };
    delete markedToken.entry;
    return markedToken;
  });
}
