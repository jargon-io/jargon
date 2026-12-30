import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { buildPack } from "@jargon/build";
import { connect, loadDataset } from "@jargon/db";
import { expect, test } from "vitest";
import { ingestTatoeba, partitionTatoeba, readLabels, type Labels } from "./pack.ts";
import { license, pin, release } from "./pin.ts";

const url = process.env.JARGON_TEST_DATABASE_URL;
const noLabels: Labels = { tags: new Map(), texts: new Map(), hidden: new Map() };
const judges = ["judge-a", "judge-b", "judge-c"];
const all = (verdict: string, of = judges) => Object.fromEntries(of.map((judge) => [judge, verdict]));
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const jsonl = (lines: unknown[]) => gzipSync(lines.map((line) => JSON.stringify(line)).join("\n") + "\n");

/** A tag list, and a check of `checked` labels with each judge's verdict, `does not fit` or `fits`, in `verdicts`. */
function labelFiles(
  sentences: { sentence: number; text: string; tags: string[] }[],
  checked: { sentence: number; tag: string; verdicts: Record<string, string> }[],
  snapshot: string = pin.sha256,
): [Buffer, Buffer] {
  const text = new Map(sentences.map((s) => [s.sentence, s.text]));
  return [
    jsonl([{ kind: "meta", snapshot: { sha256: snapshot } }, ...sentences.map((s) => ({ ...s, language: "ja" })),
      { sentence: 1, language: "en", text: "An English sentence.", tags: ["colloquial"] }]),
    jsonl([{ kind: "meta", snapshot: { sha256: snapshot }, judges }, ...checked.map((c) => ({
      sentence: c.sentence, textSha256: sha256(text.get(c.sentence) ?? ""), tag: c.tag,
      answers: Object.entries(c.verdicts).map(([model, verdict]) => ({ model, verdict })),
    }))]),
  ];
}

test("hides a label only when every judge answered it and found it doesn't fit", () => {
  const sentences = [
    { sentence: 10, text: "一", tags: ["colloquial", "OK"] },
    { sentence: 11, text: "二", tags: ["colloquial"] },
    { sentence: 12, text: "三", tags: ["formal"] },
    { sentence: 13, text: "四", tags: ["formal"] },
  ];
  const labels = readLabels(...labelFiles(sentences, [
    { sentence: 10, tag: "colloquial", verdicts: all("does not fit") },
    { sentence: 11, tag: "colloquial", verdicts: { ...all("does not fit"), "judge-c": "fits" } },
    { sentence: 12, tag: "formal", verdicts: all("fits") },
    { sentence: 13, tag: "formal", verdicts: all("does not fit", judges.slice(0, 2)) },
  ]));
  expect([...labels.tags]).toEqual([[10, ["colloquial", "OK"]], [11, ["colloquial"]], [12, ["formal"]], [13, ["formal"]]]);
  expect([...labels.hidden]).toEqual([[10, new Set(["colloquial"])]]);

  const [tags, check] = labelFiles(sentences, []);
  const [, otherCheck] = labelFiles([{ ...sentences[0]!, text: "別" }], [{ sentence: 10, tag: "colloquial", verdicts: all("does not fit") }]);
  expect(() => readLabels(tags, otherCheck)).toThrow(/sentence 10/);
  expect(() => readLabels(labelFiles(sentences, [], "0".repeat(64))[0], check)).toThrow(/another snapshot/);
  const twice = { sentence: 10, tag: "colloquial", verdicts: all("does not fit") };
  expect(() => readLabels(...labelFiles(sentences, [twice, twice]))).toThrow(/twice/);
  const [, noJudges] = labelFiles(sentences, []);
  const lines = gunzipSync(noJudges).toString().trimEnd().split("\n");
  const meta = { ...JSON.parse(lines[0]!), judges: [] };
  expect(() => readLabels(tags, jsonl([meta]))).toThrow(/no judges/);
  expect(() => readLabels(tags, jsonl([{ ...meta, judges: ["judge-a", "judge-a"] }]))).toThrow(/one twice/);
  const [, answeredTwice] = labelFiles(sentences, [twice]);
  const [checkMeta, row] = gunzipSync(answeredTwice).toString().trimEnd().split("\n").map((line) => JSON.parse(line));
  expect(() => readLabels(tags, jsonl([checkMeta, { ...row, answers: [...row.answers, row.answers[0]] }]))).toThrow(/twice/);
});

test.skipIf(!url)("keeps licensed sentences and direct links from a snapshot excerpt", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-tatoeba-test-"));
  try {
    const excerpt = await readFile(new URL("../samples/sentences.jsonl", import.meta.url), "utf8");
    const lines = excerpt.trimEnd().split("\n");
    const cc0 = JSON.parse(lines[4]!);
    cc0.author = null;
    cc0.translations.push(cc0.translations[0],
      { ...cc0.translations[0], id: 10, license: null },
      { ...cc0.translations[0], id: 11, license: "unknown" });
    lines[4] = JSON.stringify(cc0);
    lines.push(JSON.stringify({ ...cc0, id: 12, license: null,
      translations: [{ ...cc0.translations[0], id: 13 }] }));
    const snapshot = gzipSync(lines.join("\n") + "\n");
    const pack = await buildPack(url!, join(directory, "tatoeba"), { id: "tatoeba", version: release, license, dependencies: [] }, async (db) => {
      await ingestTatoeba(db, snapshot, await partitionTatoeba(snapshot, new Set()), noLabels);
      expect(await db`SELECT id, source_ref, language, author, license FROM sentence ORDER BY id`).toEqual([
        { id: 1297, source_ref: "1297", language: "ja", author: "xtofu80", license },
        { id: 1401, source_ref: "1401", language: "en", author: "chanchan", license },
        { id: 4724, source_ref: "4724", language: "en", author: "fcbond", license },
        { id: 4820, source_ref: "4820", language: "ja", author: "mookeee", license },
        { id: 75643, source_ref: "75643", language: "ja", author: null, license },
        { id: 328075, source_ref: "328075", language: "en", author: "AlanF_US", license },
        { id: 1277691, source_ref: "1277691", language: "en", author: null, license },
        { id: 10359127, source_ref: "10359127", language: "en", author: "Raizin", license: "CC0-1.0" },
        { id: 10359138, source_ref: "10359138", language: "ja", author: null, license: "CC0-1.0" },
        { id: 13492206, source_ref: "13492206", language: "ja", author: "Gardenia", license },
      ]);
      const [long] = await db<{ text: string }[]>`SELECT text FROM sentence WHERE id = 13492206`;
      expect(long?.text).toBe(JSON.parse(lines[5]!).text);
      expect(long?.text).toContain("\u2028");
      expect(await db`SELECT sentence_id, translation_id FROM translation ORDER BY sentence_id, translation_id`).toEqual([
        { sentence_id: 1297, translation_id: 4724 },
        { sentence_id: 1401, translation_id: 4820 },
        { sentence_id: 4724, translation_id: 1297 },
        { sentence_id: 4820, translation_id: 1401 },
        { sentence_id: 4820, translation_id: 1277691 },
        { sentence_id: 75643, translation_id: 328075 },
        { sentence_id: 328075, translation_id: 75643 },
        { sentence_id: 1277691, translation_id: 4820 },
        { sentence_id: 10359127, translation_id: 10359138 },
        { sentence_id: 10359138, translation_id: 10359127 },
      ]);
    });
    expect(pack.rowCounts).toEqual({ source: 4, producer: 2, sentence: 10, translation: 10, variety: 3, variety_name: 3 });
    expect(pack.dependencies).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);

test.skipIf(!url)("moves marked sentences and exclusive translations together", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-tatoeba-partition-"));
  try {
    const excerpt = await readFile(new URL("../samples/sentences.jsonl", import.meta.url), "utf8");
    const [meta, first, second] = excerpt.split("\n");
    const japanese = JSON.parse(first!);
    const other = JSON.parse(second!);
    const shared = japanese.translations[0];
    const exclusive = { ...shared, id: 100 };
    japanese.translations.push(exclusive);
    other.translations.push(shared);
    const snapshot = gzipSync([meta, JSON.stringify(japanese), JSON.stringify(other)].join("\n") + "\n");
    const marked = new Set<number>([japanese.id, other.translations[0].id]);
    const partition = await partitionTatoeba(snapshot, marked);
    const labels = readLabels(...labelFiles([
      { sentence: japanese.id, text: japanese.text, tags: ["colloquial"] },
      { sentence: other.id, text: other.text, tags: ["formal"] },
    ], [{ sentence: other.id, tag: "formal", verdicts: all("does not fit") }]));
    const baseDir = join(directory, "tatoeba");
    const explicitDir = join(directory, "tatoeba-explicit");
    const base = await buildPack(url!, baseDir, { id: "tatoeba", version: release, license, dependencies: [] },
      (db) => ingestTatoeba(db, snapshot, partition, labels));
    const explicit = await buildPack(url!, explicitDir, {
      id: "tatoeba-explicit", version: release, license, dependencies: [{ id: base.id, contentHash: base.contentHash }],
    }, (db) => ingestTatoeba(db, snapshot, partition, labels, true));

    expect(explicit.rowCounts.sentence_tag).toBe(3);
    const baseDataset = await loadDataset(url!, baseDir, { vectorIndexes: false, keep: false });
    const mergedDataset = await loadDataset(url!, [baseDir, explicitDir], { vectorIndexes: false, keep: false });
    const before = connect(url!, { schema: baseDataset.schema });
    const after = connect(url!, { schema: mergedDataset.schema });
    try {
      expect(await before`SELECT source_ref FROM sentence ORDER BY source_ref`).toEqual(
        [String(other.id), String(shared.id), ...other.translations.slice(1, -1).map(({ id }: { id: number }) => String(id))]
          .sort().map((source_ref) => ({ source_ref })),
      );
      expect(await after`SELECT s.source_ref, t.source_id FROM sentence_tag t JOIN sentence s ON s.id = t.sentence_id
        WHERE t.source_id = 'tatoeba-explicit-review' ORDER BY s.source_ref`)
        .toEqual([...marked].map(String).sort().map((source_ref) => ({ source_ref, source_id: "tatoeba-explicit-review" })));
      expect(await after`SELECT s.source_ref, t.source_id, t.tag, u.register FROM sentence_tag t JOIN sentence s ON s.id = t.sentence_id
        LEFT JOIN tag_usage u ON u.tag_source_id = t.source_id AND u.tag = t.tag
        WHERE t.source_id <> 'tatoeba-explicit-review' ORDER BY s.source_ref`).toEqual([
        { source_ref: String(japanese.id), source_id: "tatoeba-tags", tag: "colloquial", register: "informal" },
        { source_ref: String(other.id), source_id: "tatoeba-usage-check", tag: "formal", register: null },
      ].sort((a, b) => a.source_ref.localeCompare(b.source_ref)));
      expect(await after`SELECT e.source_ref FROM translation t JOIN sentence s ON s.id = t.sentence_id
        JOIN sentence e ON e.id = t.translation_id WHERE s.source_ref = ${String(japanese.id)} ORDER BY e.source_ref`)
        .toEqual([String(exclusive.id), String(shared.id)].sort().map((source_ref) => ({ source_ref })));
    } finally {
      await Promise.all([before.end(), after.end()]);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);

test.skipIf(!url)("labels Japanese sentences through their tags, but for the labels the check hides", async () => {
  const directory = await mkdtemp(join(tmpdir(), "jargon-tatoeba-labels-"));
  try {
    const excerpt = await readFile(new URL("../samples/sentences.jsonl", import.meta.url), "utf8");
    const lines = excerpt.trimEnd().split("\n");
    const [first, second] = lines.slice(1, 3).map((line) => JSON.parse(line) as { id: number; text: string });
    const snapshot = gzipSync(lines.join("\n") + "\n");
    const labels = readLabels(...labelFiles([
      { sentence: first!.id, text: first!.text, tags: ["colloquial", "Kansai dialect", "Tanaka Corpus"] },
      { sentence: second!.id, text: second!.text, tags: ["colloquial"] },
    ], [
      { sentence: first!.id, tag: "colloquial", verdicts: { ...all("does not fit"), "judge-a": "fits" } },
      { sentence: second!.id, tag: "colloquial", verdicts: all("does not fit") },
    ]));
    await buildPack(url!, join(directory, "tatoeba"), { id: "tatoeba", version: release, license, dependencies: [] }, async (db) => {
      await ingestTatoeba(db, snapshot, await partitionTatoeba(snapshot, new Set()), labels);
      expect(await db`SELECT st.sentence_id, st.source_id, st.tag, v.code AS variety, u.register
        FROM sentence_tag st LEFT JOIN tag_usage u ON u.tag_source_id = st.source_id AND u.tag = st.tag
        LEFT JOIN variety v ON v.id = u.variety_id ORDER BY st.sentence_id, st.tag`).toEqual([
        { sentence_id: first!.id, source_id: "tatoeba-tags", tag: "Kansai dialect", variety: "kansai", register: null },
        { sentence_id: first!.id, source_id: "tatoeba-tags", tag: "Tanaka Corpus", variety: null, register: null },
        { sentence_id: first!.id, source_id: "tatoeba-tags", tag: "colloquial", variety: null, register: "informal" },
        { sentence_id: second!.id, source_id: "tatoeba-usage-check", tag: "colloquial", variety: null, register: null },
      ]);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
