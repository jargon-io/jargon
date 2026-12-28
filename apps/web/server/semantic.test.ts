import { describe, expect, test, vi } from "vitest";
import { cachedQueries, callsAtOnce, callsPerMinute, openRouter, QueryEmbedder, quantize, type EmbedApi } from "./semantic.ts";

const index = { model: "test/model", dimensions: 4, queryPrefix: "query: ", sourceId: "embeddings" };

// An API that answers a fixed vector and records what it was asked.
function fakeApi(answer: number[] = [1, 0, 0, 0, 9]) {
  const calls: { model: string; input: string[] }[] = [];
  const api: EmbedApi = async (model, input) => {
    calls.push({ model, input });
    return input.map(() => answer);
  };
  return { api, calls };
}

describe("quantize", () => {
  test("normalizes the retained dimensions, then scales and rounds", () => {
    expect(quantize([3, -4, 0, 100], 3)).toEqual(Int8Array.of(76, -102, 0));
  });
});

describe("query embedder", () => {
  test("sends the model and prefix, and cuts the answer to the index's width", async () => {
    const { api, calls } = fakeApi();
    const vector = await new QueryEmbedder(index, api).embed("cat");
    expect(calls).toEqual([{ model: "test/model", input: ["query: cat"] }]);
    expect([...vector]).toEqual([127, 0, 0, 0]);
  });

  test("asks the API once for a repeated query", async () => {
    const { api, calls } = fakeApi();
    const embedder = new QueryEmbedder(index, api);
    await embedder.embed("cat");
    await embedder.embed("cat");
    expect(calls).toHaveLength(1);
  });

  test("forgets the oldest query past the cache size", async () => {
    const { api, calls } = fakeApi();
    const embedder = new QueryEmbedder(index, api, { perMinute: Infinity });
    for (let i = 0; i <= cachedQueries; i++) await embedder.embed(`q${i}`);
    await embedder.embed("q0");
    expect(calls).toHaveLength(cachedQueries + 2);
  });

  test("doesn't keep a failure", async () => {
    let fail = true;
    const api: EmbedApi = async (_model, input) => {
      if (fail) throw new Error("down");
      return input.map(() => [1, 0, 0, 0]);
    };
    const embedder = new QueryEmbedder(index, api);
    await expect(embedder.embed("cat")).rejects.toThrow("down");
    fail = false;
    await expect(embedder.embed("cat")).resolves.toHaveLength(4);
  });

  test("refuses an answer narrower than the index", async () => {
    const { api } = fakeApi([1, 0]);
    await expect(new QueryEmbedder(index, api).embed("cat")).rejects.toThrow("answered 2 dimensions");
  });

  test.each([
    [NaN, 0, 0, 0],
    [0, 0, 0, 0],
  ])("refuses an unusable vector", async (...answer) => {
    const { api } = fakeApi(answer);
    await expect(new QueryEmbedder(index, api).embed("cat")).rejects.toThrow("embedding");
  });

  test("refuses more calls in a minute than the cap", async () => {
    const { api } = fakeApi();
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      const embedder = new QueryEmbedder(index, api);
      for (let i = 0; i < callsPerMinute; i++) await embedder.embed(`q${i}`);
      now.mockReturnValue(59_999);
      await expect(embedder.embed("one more")).rejects.toThrow("rate limit");
      await expect(embedder.embed("q0")).resolves.toHaveLength(4);
      now.mockReturnValue(60_000);
      await expect(embedder.embed("one more")).resolves.toHaveLength(4);
    } finally {
      now.mockRestore();
    }
  });

  test("refuses more calls at once than the cap", async () => {
    const pending: (() => void)[] = [];
    let hold = true;
    const answer = (input: string[]) => input.map(() => [1, 0, 0, 0]);
    const api: EmbedApi = async (_model, input) => (hold ? new Promise((resolve) => pending.push(() => resolve(answer(input)))) : answer(input));
    const embedder = new QueryEmbedder(index, api);
    const calls = Array.from({ length: callsAtOnce }, (_, i) => embedder.embed(`q${i}`));
    expect(embedder.embed("q0")).toBe(calls[0]);
    await expect(embedder.embed("one more")).rejects.toThrow("rate limit");
    hold = false;
    for (const resolve of pending) resolve();
    await Promise.all(calls);
    await expect(embedder.embed("one more")).resolves.toHaveLength(4);
  });
});

test("posts embeddings to OpenRouter with the selected model and key", async () => {
  const fetch = vi.fn(() => Promise.resolve(Response.json({ data: [{ index: 0, embedding: [1, 0, 0, 0] }] })));
  vi.stubGlobal("fetch", fetch);
  try {
    const vector = await new QueryEmbedder(index, openRouter("test-key")).embed("cat");
    expect(vector).toEqual(Int8Array.of(127, 0, 0, 0));
    expect(fetch).toHaveBeenCalledWith("https://openrouter.ai/api/v1/embeddings", expect.objectContaining({
      method: "POST",
      headers: { Authorization: "Bearer test-key", "Content-Type": "application/json" },
      body: JSON.stringify({ model: index.model, input: ["query: cat"] }),
      signal: expect.any(AbortSignal),
    }));
  } finally {
    vi.unstubAllGlobals();
  }
});
