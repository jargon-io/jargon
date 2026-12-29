import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { CopyRows, insertSource, type Db, type Producer } from "@jargon/build";

const path = "languages/ja/word-parts/parts.jsonl.gz";
const data = new URL("../../word-parts/parts.jsonl.gz", import.meta.url);
const credits = new URL("../../word-parts/sources.json", import.meta.url);
const sha256 = "ad79a865bf4527ca7e9a3c67f77615fb7f5bafd9b77dc37a0d7708c53b8f9480";

interface PinnedForm {
  dictionary: string;
  ref: string;
  spelling: string;
  tokens: unknown[];
  parts: unknown[];
}

interface Credit {
  id: string;
  name: string;
  publisher: string;
  version: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  language: string;
  corpus: null;
  producer?: Producer;
}

export async function ingestWordParts(db: Db): Promise<void> {
  const compressed = await readFile(data);
  const digest = createHash("sha256").update(compressed).digest("hex");
  if (digest !== sha256) throw new Error(`${path}: SHA-256 ${digest}, expected ${sha256}`);

  await db`CREATE TEMP TABLE pinned_word_parts (
    dictionary text NOT NULL,
    ref text NOT NULL,
    spelling text NOT NULL,
    tokens jsonb NOT NULL CHECK (jsonb_array_length(tokens) > 0),
    parts jsonb NOT NULL CHECK (jsonb_array_length(parts) > 0),
    PRIMARY KEY (dictionary, ref, spelling)
  ) ON COMMIT DROP`;
  const rows = new CopyRows();
  const columns = ["dictionary", "ref", "spelling", "tokens", "parts"];
  const input = Readable.from(compressed).pipe(createGunzip());
  let count = 0;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    let form: PinnedForm;
    try {
      form = JSON.parse(line) as PinnedForm;
    } catch (cause) {
      throw new Error(`${path}:${count + 1}: invalid JSON`, { cause });
    }
    const { dictionary, ref, spelling, tokens, parts } = form;
    rows.add("pinned_word_parts", columns, dictionary, ref, spelling, JSON.stringify(tokens), JSON.stringify(parts));
    if (++count % 4_000 === 0) await rows.flush(db);
  }
  await rows.flush(db);

  const url = `https://github.com/jargon-io/jargon/blob/main/${path}`;
  const sources = JSON.parse(await readFile(credits, "utf8")) as Credit[];
  for (const source of sources) {
    await insertSource(db, [
      source.id, source.name, source.publisher, source.version, url, path, digest,
      source.license, source.licenseUrl, source.attribution,
    ], { language: source.language, corpus: source.corpus }, source.producer);
  }

  await db`CREATE TEMP TABLE pinned_word_forms ON COMMIT DROP AS
    SELECT w.id, p.*
    FROM pinned_word_parts p
    LEFT JOIN lexeme l ON (l.source_id, l.source_ref) = (p.dictionary, p.ref)
    LEFT JOIN written_form w ON (w.lexeme_id, w.text) = (l.id, p.spelling)`;
  const [missing] = await db<{ dictionary: string; ref: string; spelling: string }[]>`
    SELECT dictionary, ref, spelling FROM pinned_word_forms WHERE id IS NULL LIMIT 1`;
  if (missing) throw new Error(`${path}: missing form ${missing.dictionary}/${missing.ref} ${missing.spelling}`);

  await db`INSERT INTO form_token
    (source_id, written_form_id, position, surface, reading, pos, inflection_class, inflection_form)
    SELECT t.token->>'source', f.id, t.ordinality - 1, t.token->>'surface', t.token->>'reading',
      t.token->>'pos', t.token->>'inflectionClass', t.token->>'inflectionForm'
    FROM pinned_word_forms f
    CROSS JOIN LATERAL jsonb_array_elements(f.tokens) WITH ORDINALITY AS t(token, ordinality)`;

  await db`CREATE TEMP TABLE pinned_parts ON COMMIT DROP AS
    SELECT f.id AS form_id, p.*, target.id AS target_id
    FROM pinned_word_forms f
    CROSS JOIN LATERAL jsonb_to_recordset(f.parts) AS p(
      source text, position integer, length integer, target jsonb, component boolean,
      state text, reason text, sense jsonb
    )
    LEFT JOIN lexeme target ON (target.source_id, target.source_ref) = (p.target->>'dictionary', p.target->>'ref')`;
  await db`INSERT INTO form_part
    (source_id, written_form_id, position, length, part_lexeme_id, component, state, reason)
    SELECT source, form_id, position, length, target_id, component, state, reason
    FROM pinned_parts`;
  await db`INSERT INTO form_sense (source_id, written_form_id, position, length, sense_id)
    SELECT p.sense->>'source', p.form_id, p.position, p.length, s.id
    FROM pinned_parts p
    LEFT JOIN sense s ON (s.lexeme_id, s.position) = (p.target_id, (p.sense->>'position')::integer)
    WHERE p.sense IS NOT NULL`;
}
