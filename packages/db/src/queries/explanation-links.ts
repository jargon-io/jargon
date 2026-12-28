import { characterHits } from "./character.ts";
import type { QueryContext } from "./context.ts";
import { citedNodes, parseMarkup, setSentences } from "./explanation-markup.ts";
import { grammarSummaries, listedPoint } from "./grammar.ts";
import { linkedSentences, modelSources, readSentence } from "./sentence.ts";
import { str } from "./shared.ts";
import type { ExplanationNodes } from "./types.ts";
import { sentenceSources } from "./usage.ts";
import { hits } from "./word.ts";

// The grammar points whose explanations in Jargon's markup link a node, by its address, but the one given: each link an
// explanation makes leads back (AGENTS.md). A word is linked by an explanation that names it, and by one whose
// marked sentence, set as a block, shows the word's row in its outline. The point with the most matched sentences first,
// each with its rating and the sources of the link: the point's and its explanations'.
export async function mentionedIn(ctx: QueryContext, address: string, except?: number): Promise<{ id: number; rating?: number; sources: string[] }[]> {
  // A link's parenthesis, as the parser reads it: the address after any spaces, then a space or the close; or an
  // outline's list, which names the node among others.
  const escaped = address.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = `(\\]\\(\\s*|outline=([^\\s)]*,)?)${escaped}(\\s|\\)|,)`;
  const summaries = await grammarSummaries(ctx);
  const rows = await ctx.all(
    `SELECT p.id AS grammar_point_id, p.source_id AS point_source, array_agg(DISTINCT e.source_id) AS explained_by, array_agg(e.text) AS texts
     FROM grammar_explanation e JOIN grammar_point p ON p.id = e.grammar_point_id
     LEFT JOIN grammar_point_match_summary m ON m.grammar_point_id = p.id
     WHERE e.format = 'jargon' AND p.id <> $2 AND e.text ~ $1
     GROUP BY p.id, p.source_id, m.sentences, p.position
     ORDER BY coalesce(m.sentences, 0) DESC, p.position, p.id`,
    pattern,
    except ?? -1,
  );
  // The pattern finds candidates; the parser confirms each names the node, so prose that only spells an address is no link.
  const linking = rows.filter((r) => (r.texts as string[]).some((t) => citedNodes(parseMarkup(str(t)).paragraphs).includes(address)));
  return linking.flatMap((r) => {
    const point = summaries.get(Number(r.grammar_point_id));
    if (!point) return [];
    return [{ id: Number(r.grammar_point_id), ...(point.rating === undefined ? {} : { rating: point.rating }), sources: [str(r.point_source), ...(r.explained_by as string[]).map(str)] }];
  });
}

/**
 * The nodes explanations in Jargon's markup name, each as its kind's row takes it, and the tokens each
 * sentence they set marks, by `<sentence> <mark>`, with the sources of them all. A node the dataset lacks is left
 * out, and the body that names it draws nothing; the build checks every body against its dataset first.
 */
export async function explanationNodes(ctx: QueryContext, bodies: string[]): Promise<{ nodes: ExplanationNodes; sources: string[] }> {
  const paragraphs = bodies.map((b) => parseMarkup(b).paragraphs);
  const addresses = [...new Set(paragraphs.flatMap((p) => citedNodes(p)))];
  const keys = (kind: string) => addresses.filter((a) => a.startsWith(`${kind}:`)).map((a) => a.slice(kind.length + 1));
  // A grammar point is named by a source point of it, and resolves to the grammar point.
  const byKey = async (table: "sentence" | "lexeme" | "grammar_point_source", kind: string, id = "id") => {
    const list = keys(kind);
    const rows = await ctx.all(
      // A hidden sentence (`sentence_hidden`) is left out, as a node the dataset lacks is.
      `SELECT t.${id} AS id, t.source_id || '/' || t.source_ref AS key FROM unnest($1::text[], $2::text[]) AS k(source_id, source_ref)
       JOIN ${table} t ON t.source_id = k.source_id AND t.source_ref = k.source_ref WHERE t.${id} IS NOT NULL
       ${table === "sentence" ? "AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = t.id)" : ""}`,
      list.map((k) => k.slice(0, k.indexOf("/"))),
      list.map((k) => k.slice(k.indexOf("/") + 1)),
    );
    return new Map(rows.map((r) => [`${kind}:${str(r.key)}`, Number(r.id)]));
  };
  const [sentenceIds, lexemeIds, pointIds] = await Promise.all([byKey("sentence", "sentence"), byKey("lexeme", "word"), byKey("grammar_point_source", "grammar", "grammar_point_id")]);
  const sIds = [...sentenceIds.values()];
  const lIds = [...lexemeIds.values()];
  const pIds = [...new Set(pointIds.values())];
  const [sentences, wordHits, wordRatings, summaries, characters, uses, modelSourceIds] = await Promise.all([
    linkedSentences(ctx, sIds, () => false),
    hits(ctx, lIds),
    ctx.all("SELECT lexeme_id, rating FROM lexeme_rating WHERE lexeme_id = ANY($1::int[])", lIds),
    grammarSummaries(ctx),
    characterHits(ctx, keys("char")),
    ctx.all(
      `SELECT sentence_id, position, 1 AS length, lexeme_id FROM sentence_token WHERE sentence_id = ANY($1::int[]) AND lexeme_id IS NOT NULL`,
      sIds,
    ),
    modelSources(ctx, sIds),
  ]);
  const nodes: ExplanationNodes = { nodes: {}, marks: {} };
  const sources: string[] = [...modelSourceIds];
  [...sentenceIds.keys()].forEach((address, i) => {
    const sentence = sentences[i]!;
    nodes.nodes[address] = { kind: "sentence", sentence, ...(sentence.rating === undefined ? {} : { rating: sentence.rating }) };
    sources.push(...sentenceSources(ctx, sentence));
  });
  const ratingOf = new Map(wordRatings.map((r) => [Number(r.lexeme_id), Math.round(Number(r.rating))]));
  [...lexemeIds.entries()].forEach(([address, id], i) => {
    // An explanation links a word inline by its spelling, whole: it sets no parts.
    const word = wordHits[i]!;
    nodes.nodes[address] = { kind: "word", word, ...(ratingOf.has(id) ? { rating: ratingOf.get(id)! } : {}) };
    sources.push(word.sourceId);
  });
  // Each address of a grammar point is a node of its own, all drawn as the one point.
  const slugOf = new Map<string, string>();
  for (const [address, pid] of pointIds) {
    const point = summaries.get(pid);
    if (!point) continue;
    slugOf.set(address, point.summary.slug);
    const { rating, ...grammar } = listedPoint(point, true);
    nodes.nodes[address] = { kind: "grammar", grammar, ...(rating === undefined ? {} : { rating }) };
  }
  sources.push(...pIds.flatMap((pid) => summaries.get(pid)?.sourceIds ?? []));
  keys("char").forEach((c) => {
    const found = characters.get(c);
    if (!found) return;
    nodes.nodes[`char:${c}`] = { kind: "character", character: found.hit };
    sources.push(...found.sourceIds);
  });
  // Each mark's tokens: a grammar point's match, a word's tokens and spans, the tokens a character is in.
  const sentenceOf = new Map([...sentenceIds.entries()].map(([a, id]) => [id, a]));
  const span = (position: number, length: number) => Array.from({ length }, (_, k) => position + k);
  const wordOf = new Map([...lexemeIds.entries()].map(([a, id]) => [id, a]));
  const add = (key: string, positions: number[]) => (nodes.marks[key] = [...new Set([...(nodes.marks[key] ?? []), ...positions])].sort((a, b) => a - b));
  const set = paragraphs.flatMap((p) => setSentences(p));
  const wanted = new Set(set.flatMap((s) => [...(s.mark ? [s.mark] : []), ...(s.outline ?? [])].map((m) => `${s.sentence} ${m}`)));
  for (const u of uses) {
    const key = `${sentenceOf.get(Number(u.sentence_id))} ${wordOf.get(Number(u.lexeme_id))}`;
    if (wanted.has(key)) add(key, span(Number(u.position), Number(u.length)));
  }
  for (const key of wanted) {
    const [sentence, mark] = key.split(" ") as [string, string];
    const node = nodes.nodes[sentence];
    if (!mark.startsWith("char:") || node?.kind !== "sentence") continue;
    const positions = node.sentence.tokens.flatMap((t, p) => (t.text.includes(mark.slice("char:".length)) ? [p] : []));
    if (positions.length > 0) add(key, positions);
  }
  // The sentences that show an outline: one an `outline=` tags, or one set as a block that marks a word or grammar
  // point. Each comes with its tokens, words and grammar points as its page's outline takes them, whole: the outline
  // starts at the marked tokens and follows a selection anywhere in the sentence.
  const rowed = set.filter((s) => nodes.nodes[s.sentence] && (s.outline || (s.block && s.mark && !s.mark.startsWith("char:"))));
  const outlined = [...new Set(rowed.map((s) => s.sentence))];
  const details = await Promise.all(
    outlined.map((a) => {
      const key = a.slice("sentence:".length);
      return readSentence(ctx, key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1), {}, false);
    }),
  );
  outlined.forEach((a, i) => {
    const detail = details[i];
    if (!detail) return;
    (nodes.outlines ??= {})[a] = { tokens: detail.tokens, words: detail.words, grammar: detail.grammar };
    // The sentence page's sources: its rows' summaries and matchers among them.
    sources.push(...detail.sources.map((s) => s.id));
  });
  return { nodes, sources };
}
