import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BatchQueue } from "./batch-queue.ts";
import { makeBatch, validateBatchAnswer, type BatchSource } from "./batch.ts";
import { checkBatch, hash } from "./record.ts";

const texts = ["a", "b", "c", "d"];
const keys = texts.map((text) => hash(text));
const source: BatchSource = {
  inputVersion: hash("sample"), promptVersion: "example-1", lexiconVersion: "example@1",
  texts: new Map(texts.map((text) => [hash(text), text])),
  system: "Write a sentence annotation.", prompt: (keys) => JSON.stringify(keys),
  reference: { entries: new Map([["dict/1", { senses: 1, readings: ["a"] }]]), points: new Set() },
};
const annotations = [{ number: 1, units: [{ span: [0, 1], entry: "dict/1", sense: 1, reading: "bad" }], grammar: [] }];
const answer = (batchId: string) => ({
  batchId, version: 1, task: "sentence-annotation", model: "example/model-v1", route: "local", annotations,
});

describe("annotation files", () => {
  it("validates a batch offline and records provenance and the same repairs as OpenRouter", () => {
    const id = "00000000-0000-0000-0000-000000000001";
    const batch = makeBatch(source, id, keys.slice(0, 2));
    const file = validateBatchAnswer(source, batch, answer(id));
    const api = checkBatch({ annotations }, texts.slice(0, 2), source, "example/model-v1", "openrouter");
    expect(file).toEqual({ ...api, records: api.records.map((record) => ({
      ...record, annotation: { ...record.annotation, by: { ...record.annotation.by, route: "local" } },
    })) });
    expect(file.records[0]?.dropped).toEqual([{ kind: "reading", span: [0, 1] }]);
    expect(file.rejected).toEqual([{ key: keys[1], error: "Missing or duplicate answer" }]);
    expect(() => validateBatchAnswer(source, { ...batch, system: "changed" }, answer(id))).toThrow(/prompt/);
    for (const model of [undefined, "", "opus", "example/haiku", "example/model:latest", "example/model@latest"]) {
      expect(() => validateBatchAnswer(source, batch, { ...answer(id), model })).toThrow(/full model ID/);
    }
  });

  it("claims disjoint batches, resumes active claims and retries only unfinished sentences", async () => {
    const directory = mkdtempSync(join(tmpdir(), "annotation-queue-"));
    try {
      const queue = new BatchQueue(directory, source);
      const resumed = new BatchQueue(directory, source);
      const claims = await Promise.all([queue.claim(2), resumed.claim(2)]);
      expect(claims.flatMap((claim) => claim!.sentences).sort()).toEqual([...keys].sort());
      const first = claims.find((claim) => claim!.sentences.includes(keys[0]!))!;
      const second = claims.find((claim) => claim !== first)!;
      expect(await queue.claim(1)).toBeNull();
      expect(await resumed.resume(second.batchId)).toEqual(second);
      expect(JSON.parse(readFileSync(first.path, "utf8")).sentences).toEqual(first.sentences);
      writeFileSync(first.path, "{}");
      await expect(queue.submit(first.batchId, answer(first.batchId))).rejects.toThrow(/Resume the claim/);
      unlinkSync(first.path);
      await expect(queue.submit(first.batchId, answer(first.batchId))).rejects.toThrow(/Resume the claim/);
      await resumed.resume(first.batchId);
      await expect(queue.submit(first.batchId, { ...answer(first.batchId), model: "" })).rejects.toThrow(/full model ID/);
      const receipt = await queue.submit(first.batchId, answer(first.batchId));
      expect(receipt.repaired).toEqual([keys[0]]);
      const reordered = Object.fromEntries(Object.entries(answer(first.batchId)).reverse());
      expect(await resumed.submit(first.batchId, reordered)).toEqual(receipt);
      expect([...resumed.records()].map(({ key }) => key)).toEqual([keys[0]]);
      expect(resumed.status()).toMatchObject({ finished: 1, firstPassAttempted: 2, firstPassAccepted: 1, firstPassUnrepaired: 0 });
      const retry = await resumed.claim(1);
      expect(retry?.sentences).toEqual([keys[1]]);
      await queue.release(second.batchId);
      await expect(queue.submit(second.batchId, answer(second.batchId))).rejects.toThrow(/No active batch/);
      expect((await queue.claim(2))?.sentences).toEqual(second.sentences);
      expect(() => new BatchQueue(directory, { ...source, system: "changed" }).status()).toThrow(/different input or prompt/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
