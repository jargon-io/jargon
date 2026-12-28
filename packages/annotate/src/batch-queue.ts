import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { batchFingerprint, checkFileAnswer, makeBatch, type BatchSource } from "./batch.ts";
import type { Result } from "./journal.ts";
import { hash } from "./record.ts";

type Submission = ReturnType<typeof checkFileAnswer>;
type Receipt = { answer: string; accepted: string[]; repaired: string[]; rejected: Submission["rejected"] };
type Claim = { sentences: string[]; digest: string };
type State = {
  fingerprint: string;
  claims: Record<string, Claim>;
  receipts: Record<string, Receipt>;
  records: Record<string, Result>;
};

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

function writeAtomic(path: string, contents: string) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, contents, { flag: "wx", flush: true });
  renameSync(temporary, path);
}

function answerDigest(answer: unknown) {
  return hash(JSON.stringify(answer, (_key, value: unknown) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
    const row = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(row).sort().map((key) => [key, row[key]]));
  }));
}

async function lock(path: string) {
  const end = Date.now() + 5_000;
  for (;;) {
    try {
      mkdirSync(path);
      return;
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
      if (Date.now() >= end) throw new Error(`Queue is locked at ${path}`);
      await sleep(25);
    }
  }
}

function summary({ accepted, rejected, repaired }: Receipt) {
  return { accepted, rejected, repaired };
}

export class BatchQueue {
  private readonly directory: string;
  private readonly source: BatchSource;
  private readonly statePath: string;
  private readonly lockPath: string;
  private readonly fingerprint: string;

  constructor(directory: string, source: BatchSource) {
    this.directory = directory;
    this.source = source;
    this.statePath = join(directory, "queue.json");
    this.lockPath = join(directory, "queue.lock");
    this.fingerprint = hash(JSON.stringify([1, batchFingerprint(source)]));
  }

  private read(): State {
    let raw: string;
    try {
      raw = readFileSync(this.statePath, "utf8");
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
      return { fingerprint: this.fingerprint, claims: {}, receipts: {}, records: {} };
    }
    const state = JSON.parse(raw) as State;
    if (state.fingerprint !== this.fingerprint) throw new Error("Queue belongs to a different input or prompt");
    return state;
  }

  private async update<T>(change: (state: State) => T): Promise<T> {
    mkdirSync(this.directory, { recursive: true });
    await lock(this.lockPath);
    try {
      const state = this.read();
      const result = change(state);
      writeAtomic(this.statePath, JSON.stringify(state) + "\n");
      return result;
    } finally {
      rmdirSync(this.lockPath);
    }
  }

  private batchPath(batchId: string) {
    return join(this.directory, `${batchId}.batch.json`);
  }

  private saveBatch(batchId: string, sentences: string[], expected?: string) {
    const path = this.batchPath(batchId);
    const contents = JSON.stringify(makeBatch(this.source, batchId, sentences)) + "\n";
    const digest = hash(contents);
    if (expected !== undefined && expected !== digest) {
      throw new Error("Pinned batch prompt changed. Release the claim and claim the sentences again");
    }
    writeAtomic(path, contents);
    return { batchId, path, sentences, digest };
  }

  async claim(size: number) {
    if (!Number.isSafeInteger(size) || size < 1) throw new Error("Batch size must be a positive integer");
    return this.update((state) => {
      const reserved = new Set(Object.values(state.claims).flatMap(({ sentences }) => sentences));
      const attempted = new Set(Object.values(state.receipts).flatMap(({ rejected }) => rejected.map(({ key }) => key)));
      const open = [...this.source.texts.keys()].filter((key) => !state.records[key] && !reserved.has(key));
      // Finish first attempts before retrying failed sentences.
      const sentences = [...open.filter((key) => !attempted.has(key)), ...open.filter((key) => attempted.has(key))].slice(0, size);
      if (!sentences.length) return null;
      const batchId = randomUUID();
      const { path, digest } = this.saveBatch(batchId, sentences);
      state.claims[batchId] = { sentences, digest };
      return { batchId, path, sentences };
    });
  }

  async resume(batchId: string) {
    return this.update(({ claims }) => {
      if (!Object.hasOwn(claims, batchId)) throw new Error("No active batch with that ID");
      const { sentences, digest } = claims[batchId]!;
      const { path } = this.saveBatch(batchId, sentences, digest);
      return { batchId, path, sentences };
    });
  }

  async release(batchId: string) {
    return this.update(({ claims }) => {
      if (!Object.hasOwn(claims, batchId)) throw new Error("No active batch with that ID");
      const { sentences } = claims[batchId]!;
      delete claims[batchId];
      return { batchId, sentences };
    });
  }

  async submit(batchId: string, answer: unknown) {
    return this.update((state) => {
      const answerHash = answerDigest(answer);
      if (Object.hasOwn(state.receipts, batchId)) {
        const receipt = state.receipts[batchId]!;
        if (receipt.answer !== answerHash) throw new Error("Batch already has a different submission");
        return summary(receipt);
      }
      if (!Object.hasOwn(state.claims, batchId)) throw new Error("No active batch with that ID");
      const { sentences, digest } = state.claims[batchId]!;
      let batch: Buffer | undefined;
      try {
        batch = readFileSync(this.batchPath(batchId));
      } catch (error) {
        if (errorCode(error) !== "ENOENT") throw error;
      }
      if (!batch || hash(batch) !== digest) {
        throw new Error("Batch file is missing or changed. Resume the claim and use the restored file");
      }
      const { records, rejected } = checkFileAnswer(this.source, batchId, sentences, answer);
      for (const record of records) state.records[record.key] = record;
      const receipt = { answer: answerHash, rejected, accepted: records.map(({ key }) => key),
        repaired: records.filter(({ dropped }) => dropped?.length).map(({ key }) => key) };
      state.receipts[batchId] = receipt;
      delete state.claims[batchId];
      return summary(receipt);
    });
  }

  status() {
    const { claims, receipts, records } = this.read();
    const first = new Map<string, "accepted" | "repaired" | "rejected">();
    const failures = new Map<string, string>();
    for (const { accepted, repaired, rejected } of Object.values(receipts)) {
      const repairedKeys = new Set(repaired);
      for (const key of accepted) {
        failures.delete(key);
        if (!first.has(key)) first.set(key, repairedKeys.has(key) ? "repaired" : "accepted");
      }
      for (const { key, error } of rejected) {
        failures.set(key, error);
        if (!first.has(key)) first.set(key, "rejected");
      }
    }
    const finished = Object.keys(records).length;
    const active = Object.entries(claims).map(([batchId, { sentences }]) => [batchId, sentences] as const);
    const inProgress = active.reduce((count, [, sentences]) => count + sentences.length, 0);
    const attempted = [...first.values()];
    return {
      requested: this.source.texts.size, finished, open: this.source.texts.size - finished - inProgress,
      claims: Object.fromEntries(active),
      firstPassAttempted: first.size,
      firstPassAccepted: attempted.filter((result) => result !== "rejected").length,
      firstPassUnrepaired: attempted.filter((result) => result === "accepted").length,
      failed: [...failures].map(([key, error]) => ({ key, error })),
    };
  }

  *records() {
    const { records } = this.read();
    for (const key of this.source.texts.keys()) {
      if (records[key]) yield records[key];
    }
  }
}
