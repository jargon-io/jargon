/** Tokens of the requested sentences, indexed in the order response arrays use. */
export const orderedSentenceTokens = `
  SELECT t.*, (row_number() OVER (PARTITION BY sentence_id ORDER BY position) - 1)::integer AS token_index,
         count(*) OVER (PARTITION BY sentence_id)::integer AS token_count
  FROM sentence_token t WHERE t.sentence_id = ANY($1::int[])
`;

/** Single-token and multi-token links, with positions in the response's token array and senses of their own lexeme. */
export const sentenceWordLinks = `
  WITH tokens AS MATERIALIZED (${orderedSentenceTokens}), links AS (
    SELECT sentence_id, position, token_index, token_count, 1 AS length, lexeme_id FROM tokens WHERE lexeme_id IS NOT NULL
    UNION ALL
    SELECT s.sentence_id, s.position, t.token_index, t.token_count, s.length, s.lexeme_id
    FROM sentence_span s JOIN tokens t USING (sentence_id, position)
  )
  SELECT l.sentence_id, l.token_index AS position, least(l.length, l.token_count - l.token_index) AS length,
         l.lexeme_id, s.sense_id, s.source_id AS sense_source
  FROM links l
  LEFT JOIN sentence_sense s ON s.sentence_id = l.sentence_id AND s.position = l.position AND s.length = l.length
    AND EXISTS (SELECT 1 FROM sense x WHERE x.id = s.sense_id AND x.lexeme_id = l.lexeme_id)
`;

/** Match runs in the order and coordinate system used by the response's tokens. */
export const sentenceGrammarLinks = `
  SELECT t.sentence_id, t.token_index AS position, least(m.length, t.token_count - t.token_index) AS length, m.grammar_point_id
  FROM (${orderedSentenceTokens}) t JOIN grammar_point_match m USING (sentence_id, position)
  ORDER BY t.sentence_id, t.token_index, m.grammar_point_id
`;
