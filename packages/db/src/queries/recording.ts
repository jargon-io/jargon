import type { Db } from "../dataset.ts";
import { listedGrammarExamples } from "./grammar-examples.ts";
import { listPageSize } from "./ranking.ts";

export interface RecordingSentence {
  source: string;
  ref: string;
  language: string;
  text: string;
}

/** The first page a reader could encounter each sentence on, then difficulty for unlisted sentences. */
export function recordingSentences(db: Db, source: string, language: string): Promise<RecordingSentence[]> {
  return db<RecordingSentence[]>`
    WITH candidates AS MATERIALIZED (
      SELECT s.id, s.source_id, s.source_ref, s.language, s.text FROM sentence s
      WHERE s.source_id = ${source} AND s.language = ${language} AND btrim(s.text) <> ''
        AND NOT EXISTS (SELECT 1 FROM sentence_hidden h WHERE h.sentence_id = s.id)
        AND NOT EXISTS (
          SELECT 1 FROM sentence_media l JOIN media m ON m.id = l.media_id
          WHERE l.sentence_id = s.id AND l.role = 'speech' AND m.file_url ~ '^https?://'
        )
    ), met AS (
      SELECT l.sentence_id, (l.position - 1) / ${listPageSize}::integer AS page,
        1 AS list_kind, l.position, r.rating AS word_rating
      FROM lexeme_sentence l JOIN candidates s ON s.id = l.sentence_id
      LEFT JOIN lexeme_rating r USING (lexeme_id)
      UNION ALL
      SELECT g.sentence_id, (g.position - 1) / ${listPageSize}::integer, 0, g.position, NULL
      FROM (${db.unsafe(listedGrammarExamples)}) g JOIN candidates s ON s.id = g.sentence_id
    ), first_seen AS (
      SELECT DISTINCT ON (sentence_id) sentence_id, page, list_kind, position, word_rating FROM met
      ORDER BY sentence_id, page, list_kind, word_rating NULLS LAST, position
    )
    SELECT s.source_id AS source, s.source_ref AS ref, s.language, s.text
    FROM candidates s LEFT JOIN first_seen f ON f.sentence_id = s.id LEFT JOIN sentence_rating r ON r.sentence_id = s.id
    ORDER BY f.page NULLS LAST, f.list_kind, f.word_rating NULLS LAST, f.position, r.rating NULLS LAST, s.id`;
}
