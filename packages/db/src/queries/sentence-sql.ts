/** Tokens of the requested sentences, indexed in the order response arrays use. */
export const orderedSentenceTokens = `
  SELECT t.*, (row_number() OVER (PARTITION BY sentence_id ORDER BY position) - 1)::integer AS token_index
  FROM sentence_token t WHERE t.sentence_id = ANY($1::int[])
`;
