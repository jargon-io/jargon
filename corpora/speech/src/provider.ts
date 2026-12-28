import type { Voice } from "./recordings.ts";

export interface SpeechRequest {
  language: string;
  text: string;
  voice: Voice;
}

export interface SpeechQuote {
  /** The expected cost and a conservative per-request upper bound in the same units as the limit. */
  expected: number;
  maximum: number;
}

export interface SpeechBalance {
  plan: string;
  used: number;
  limit: number;
  reserve: number;
}

export interface SpeechProvider {
  name: string;
  unit: string;
  outputFormat: string;
  voices: readonly Voice[];
  /** A synchronous, local quote. A request costing more than its maximum violates the provider contract. */
  quote(request: SpeechRequest): SpeechQuote;
  /** One request with no automatic retries. The result includes MP3 bytes and the charged cost when known. */
  synthesize(request: SpeechRequest): Promise<{ audio: Uint8Array; cost?: number }>;
  /** Optional read-only account snapshot, in the provider's cost units. */
  balance?(): Promise<SpeechBalance>;
}
