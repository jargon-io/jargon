// Embeds search queries for the semantic index, through OpenRouter's embeddings API.
// Queries use the model and prefix recorded in the dataset's semantic index.
import type { SemanticIndex } from "@jargon/db";

/** A function that answers one embedding per input text, in order. */
export type EmbedApi = (model: string, input: string[]) => Promise<number[][]>;

export class EmbeddingLimitError extends Error {}

/** Queries whose vectors the embedder keeps. A repeated search skips the API. */
export const cachedQueries = 1000;

/**
 * API calls the embedder makes at most in a minute, and at once. Past either, a query gets no
 * meaning matches.
 */
export const callsPerMinute = 120;
export const callsAtOnce = 8;

/** The API can finish after a page answers so the next request can reuse the vector. */
const embedTimeoutMs = 5000;

/**
 * The first `dimensions` values, renormalized to unit length, scaled by 127 and rounded.
 */
export function quantize(embedding: ArrayLike<number>, dimensions: number): Int8Array {
  let norm = 0;
  for (let i = 0; i < dimensions; i++) norm += embedding[i]! ** 2;
  norm = Math.sqrt(norm) || 1;
  const out = new Int8Array(dimensions);
  for (let i = 0; i < dimensions; i++) out[i] = Math.max(-127, Math.min(127, Math.round((embedding[i]! / norm) * 127)));
  return out;
}

/** OpenRouter's embeddings endpoint, with `apiKey`. */
export function openRouter(apiKey: string, timeoutMs = embedTimeoutMs): EmbedApi {
  return async (model, input) => {
    const res = await fetch("https://openrouter.ai/api/v1/embeddings", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, input }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`OpenRouter answered ${res.status}`);
    const body = await res.json().catch(() => undefined) as { data?: { embedding: number[]; index: number }[] } | null | undefined;
    if (!Array.isArray(body?.data)) throw new Error("OpenRouter returned no embeddings");
    return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
  };
}

/** Turns a query into the index's `int8` vector, keeping the most recent `cachedQueries`. */
export class QueryEmbedder {
  readonly #index: SemanticIndex;
  readonly #api: EmbedApi;
  readonly #cache = new Map<string, Promise<Int8Array>>();
  readonly #calls: number[] = [];
  readonly #perMinute: number;
  readonly #atOnce: number;
  #inFlight = 0;

  constructor(index: SemanticIndex, api: EmbedApi, { perMinute = callsPerMinute, atOnce = callsAtOnce } = {}) {
    this.#index = index;
    this.#api = api;
    this.#perMinute = perMinute;
    this.#atOnce = atOnce;
  }

  embed(query: string): Promise<Int8Array> {
    const cached = this.#cache.get(query);
    if (cached) {
      // Map keeps insertion order: move the query to the back, as the most recent.
      this.#cache.delete(query);
      this.#cache.set(query, cached);
      return cached;
    }
    // Each distinct query is a paid call: cap how many a busy or abusive minute can make.
    const now = performance.now();
    while (this.#calls.length > 0 && this.#calls[0]! <= now - 60_000) this.#calls.shift();
    if (this.#calls.length >= this.#perMinute || this.#inFlight >= this.#atOnce) {
      return Promise.reject(new EmbeddingLimitError("embedding rate limit reached"));
    }
    this.#calls.push(now);
    this.#inFlight++;
    const vector = this.#request(query);
    this.#cache.set(query, vector);
    // A failure isn't kept: the next search for the query tries again.
    void vector.catch(() => this.#cache.get(query) === vector && this.#cache.delete(query));
    if (this.#cache.size > cachedQueries) this.#cache.delete(this.#cache.keys().next().value!);
    return vector;
  }

  async #request(query: string): Promise<Int8Array> {
    try {
      const [embedding] = await this.#api(this.#index.model, [this.#index.queryPrefix + query]);
      if (!Array.isArray(embedding) || embedding.length < this.#index.dimensions) {
        throw new Error(`${this.#index.model} answered ${embedding?.length ?? 0} dimensions, the index has ${this.#index.dimensions}`);
      }
      const values = embedding.slice(0, this.#index.dimensions);
      if (!values.every(Number.isFinite)) throw new Error("OpenRouter returned nonnumeric embedding values");
      const vector = quantize(values, this.#index.dimensions);
      if (!vector.some(Boolean)) throw new Error("OpenRouter returned a zero embedding");
      return vector;
    } finally {
      this.#inFlight--;
    }
  }
}
