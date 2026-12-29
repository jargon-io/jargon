import { appendFileSync, closeSync, existsSync, ftruncateSync, fsyncSync, mkdirSync, openSync, readFileSync, rmdirSync } from "node:fs";
import type { Annotation, DroppedField } from "./record.ts";

export type Result = { key: string; annotation: Annotation; dropped?: DroppedField[] };
export const nanosPerDollar = 1e9;
type Start = { kind: "run"; fingerprint: string; cap: number };
type Reserve = { kind: "reserve"; id: string; keys: string[]; maximum: number };
type Finish = {
  kind: "finish";
  id: string;
  generation: string;
  cost: number;
  inputTokens: number;
  outputTokens: number;
  finishReason?: string;
  exceededBounds?: boolean;
  records: Result[];
  rejected: { key: string; error: string }[];
};
type Release = { kind: "release"; id: string; status: number };
type Diagnostic = { kind: "completion"; id: string; content: string | null };
type Budget = { kind: "budget"; cap: number };
type Event = Start | Budget | Reserve | Finish | Release | Diagnostic;

function readEvents(data: Buffer, end = data.lastIndexOf(10) + 1): Event[] {
  return end ? data.subarray(0, end - 1).toString().split("\n").map((line) => JSON.parse(line) as Event) : [];
}

export function auditJournal(path: string, fingerprint: string) {
  const [first, ...events] = existsSync(path) ? readEvents(readFileSync(path)) : [];
  if (first && (first.kind !== "run" || first.fingerprint !== fingerprint)) {
    throw new Error("Journal belongs to a different run");
  }
  const pending = new Map<string, Reserve>();
  const records = new Map<string, Result>();
  const calls = [];
  const attempts = new Map<string, number>();
  let firstPassAttempted = 0;
  let firstPassAccepted = 0;
  let releasedCalls = 0;
  const droppedFields: Record<DroppedField["kind"], number> = { sense: 0, reading: 0, grammar: 0, reason: 0, lookup: 0, unsure: 0 };
  let spent = 0;
  let overruns = 0;
  for (const event of events) {
    if (event.kind === "reserve") {
      pending.set(event.id, event);
      for (const key of event.keys) attempts.set(key, (attempts.get(key) ?? 0) + 1);
    }
    if (event.kind === "release") {
      for (const key of pending.get(event.id)?.keys ?? []) attempts.set(key, attempts.get(key)! - 1);
      pending.delete(event.id);
      releasedCalls++;
    }
    if (event.kind === "finish") {
      const reservation = pending.get(event.id);
      pending.delete(event.id);
      spent += event.cost;
      const overrun = event.exceededBounds || (reservation !== undefined && event.cost > reservation.maximum);
      if (overrun) overruns++;
      const accepted = new Set(event.records.map(({ key }) => key));
      for (const key of reservation?.keys ?? []) {
        if (attempts.get(key) === 1) {
          firstPassAttempted++;
          if (accepted.has(key)) firstPassAccepted++;
        }
      }
      for (const record of event.records) {
        records.set(record.key, record);
        for (const field of record.dropped ?? []) droppedFields[field.kind]++;
      }
      calls.push({ costUsd: event.cost / nanosPerDollar, inputTokens: event.inputTokens, outputTokens: event.outputTokens,
        finishReason: event.finishReason, accepted: event.records.length, rejected: event.rejected.length, overrun: Boolean(overrun) });
    }
  }
  const reserved = Array.from(pending.values()).reduce((total, call) => total + call.maximum, 0);
  return { started: Boolean(first), calls, records, spentUsd: spent / nanosPerDollar, overruns,
    firstPassAttempted, firstPassAccepted, droppedFields, releasedCalls,
    unsettledCalls: pending.size, reservedUsd: reserved / nanosPerDollar };
}

export class Journal {
  private fd: number | undefined;
  private readonly lock: string;
  private readonly pending = new Map<string, Reserve>();
  readonly records = new Map<string, Result>();
  readonly attempts = new Map<string, number>();
  spent = 0;
  reserved = 0;
  private overrun = false;
  private cap: number;

  constructor(path: string, header: Start) {
    this.lock = path + ".lock";
    this.cap = header.cap;
    mkdirSync(this.lock);
    try {
      this.fd = openSync(path, "a+");
      const data = readFileSync(path);
      // A torn finish never releases its reservation. A torn reserve was
      // never sent because the request starts after the reserve is flushed.
      const end = data.lastIndexOf(10) + 1;
      if (end < data.length) {
        ftruncateSync(this.fd, end);
        fsyncSync(this.fd);
      }
      if (!end) {
        this.write(header);
        return;
      }
      const [existing, ...events] = readEvents(data, end);
      if (existing?.kind !== "run" || existing.fingerprint !== header.fingerprint) {
        throw new Error("Journal belongs to a different run");
      }
      this.cap = existing.cap;
      for (const event of events) this.apply(event);
      if (this.overrun) throw new Error("This journal records a provider overrun. Inspect --status before any further calls");
      if (header.cap < this.spent + this.reserved) {
        throw new Error("Budget is below the recorded charges and reservations");
      }
      if (header.cap !== this.cap) {
        this.write({ kind: "budget", cap: header.cap });
        this.cap = header.cap;
      }
    } catch (error) {
      this.close();
      throw error;
    }
  }

  private write(event: Event): void {
    appendFileSync(this.fd!, JSON.stringify(event) + "\n");
    fsyncSync(this.fd!);
  }

  private apply(event: Event): void {
    if (event.kind === "budget") {
      this.cap = event.cap;
    } else if (event.kind === "reserve") {
      if (this.pending.has(event.id)) throw new Error("Duplicate reservation");
      this.pending.set(event.id, event);
      this.reserved += event.maximum;
      for (const key of event.keys) this.attempts.set(key, (this.attempts.get(key) ?? 0) + 1);
    } else if (event.kind === "finish" || event.kind === "release") {
      const reservation = this.pending.get(event.id);
      if (!reservation) throw new Error("Result has no reservation");
      this.pending.delete(event.id);
      this.reserved -= reservation.maximum;
      if (event.kind === "finish") {
        this.spent += event.cost;
        for (const result of event.records) this.records.set(result.key, result);
        this.overrun ||= event.cost > reservation.maximum || event.exceededBounds === true;
      } else {
        for (const key of reservation.keys) this.attempts.set(key, this.attempts.get(key)! - 1);
      }
    } else if (event.kind === "completion") {
      if (!this.pending.has(event.id)) throw new Error("Completion has no reservation");
    } else {
      throw new Error("Unexpected journal event");
    }
  }

  reserve(event: Reserve): boolean {
    if (this.spent + this.reserved + event.maximum > this.cap) return false;
    this.write(event);
    this.apply(event);
    return true;
  }

  release(event: Release): void {
    this.write(event);
    this.apply(event);
  }

  completion(event: Diagnostic): void {
    this.write(event);
  }

  finish(event: Finish): void {
    this.write(event);
    this.apply(event);
    if (this.overrun) throw new Error("Provider exceeded the reserved cost or token bounds");
  }

  close(): void {
    if (this.fd !== undefined) {
      closeSync(this.fd);
      this.fd = undefined;
    }
    rmdirSync(this.lock);
  }
}
