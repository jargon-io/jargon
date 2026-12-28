// Examples and observed uses of a grammar point. A sentence can be linked more than once.
const grammarExampleLinks = `
  SELECT grammar_point_id, sentence_id, source_id FROM grammar_point_sentence
  UNION ALL
  SELECT p.grammar_point_id, e.sentence_id, e.source_id
  FROM grammar_point_source_sentence e JOIN grammar_point_source p USING (source_id, source_ref)
  WHERE p.grammar_point_id IS NOT NULL
  UNION ALL
  SELECT grammar_point_id, sentence_id, source_id FROM grammar_point_match
`;

const grammarExamples = `
  SELECT e.grammar_point_id, e.sentence_id, s.text, r.rating, r.level,
         coalesce(r.words, 0) AS words, array_agg(DISTINCT e.source_id ORDER BY e.source_id) AS source_ids
  FROM (${grammarExampleLinks}) e
  JOIN sentence s ON s.id = e.sentence_id LEFT JOIN sentence_rating r ON r.sentence_id = e.sentence_id
  WHERE NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = e.sentence_id)
  GROUP BY e.grammar_point_id, e.sentence_id, s.text, r.rating, r.level, r.words
`;

export const listedGrammarExamples = `
  SELECT e.*, row_number() OVER (PARTITION BY grammar_point_id ORDER BY rating NULLS LAST, sentence_id) AS position
  FROM (
    SELECT DISTINCT ON (grammar_point_id, text) * FROM (${grammarExamples}) examples
    ORDER BY grammar_point_id, text, rating NULLS LAST, sentence_id
  ) e
`;
