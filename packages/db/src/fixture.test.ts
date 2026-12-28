import { describe, expect, test } from "vitest";
import { connect } from "./dataset.ts";
import { datasetSchema } from "./finish.ts";

const url = process.env.JARGON_TEST_DATABASE_URL;
const id = process.env.JARGON_TEST_FIXTURE_ID;
if (process.env.CI && (!url || !id)) throw new Error("CI requires a loaded fixture pack");

describe.skipIf(!url || !id)("published fixture pack", () => {
  test("has words, names, characters, sentences and grammar with resolved links", async () => {
    const db = connect(url!, { schema: datasetSchema(id!) });
    try {
      const [counts] = await db`
        SELECT
          (SELECT count(*) FROM lexeme WHERE kind = 'word') AS words,
          (SELECT count(*) FROM lexeme WHERE kind = 'name') AS names,
          (SELECT count(*) FROM character) AS characters,
          (SELECT count(*) FROM grammar_point) AS grammar,
          (SELECT count(*) FROM grammar_explanation) AS explanations,
          (SELECT count(*) FROM sentence) AS sentences,
          (SELECT count(*) FROM translation) AS translations`;
      expect(counts?.words).toBeGreaterThanOrEqual(200);
      expect(counts?.sentences).toBeGreaterThanOrEqual(200);
      for (const field of ["names", "characters", "grammar", "explanations", "translations"]) {
        expect(counts?.[field]).toBeGreaterThan(0);
      }
      const [link] = await db`
        SELECT EXISTS (
          SELECT 1 FROM sentence s
          JOIN grammar_point_sentence g ON g.sentence_id = s.id
          JOIN sentence_token t ON t.sentence_id = s.id
          JOIN lexeme l ON l.id = t.lexeme_id AND l.kind = 'word'
          JOIN character_sentence c ON c.sentence_id = s.id
          JOIN translation tr ON tr.sentence_id = s.id
        ) AS found`;
      expect(link?.found).toBe(true);
      const [forms] = await db`
        SELECT EXISTS (
          SELECT 1 FROM lexeme l
          JOIN written_form w ON w.lexeme_id = l.id
          JOIN reading r ON r.lexeme_id = l.id
          JOIN sense s ON s.lexeme_id = l.id
          JOIN gloss g ON g.sense_id = s.id
          WHERE l.kind = 'word'
        ) AS found`;
      expect(forms?.found).toBe(true);
    } finally {
      await db.end();
    }
  });
});
