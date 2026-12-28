import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { get } from "node:http";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import type { Dictionary, Entry, SearchResult, SentenceDetail, SentenceSpeech, Source, SourceDetail } from "@jargon/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { characterPath, entryPath, grammarPath, modelPath, modelsPath, sentencePath, sourcePath, sourcesPath, taskPath } from "../src/links.ts";
import { render } from "../src/render.tsx";
import { createApp } from "./app.ts";
import type { PageDictionary } from "./routes.ts";
import { createSemanticSearch } from "./semantic-search.ts";
import type { EmbedApi } from "./semantic.ts";
import { openDictionary } from "./startup.ts";

const source: Source = {
  id: "dictionary", name: "Dictionary", version: "1", url: "https://example.org",
  license: "CC0-1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  attribution: "Dictionary attribution", kind: "source",
};
const entry: Entry = {
  headword: "Headword", language: "en", sourceId: source.id, ref: "part/whole",
  forms: [], readings: [], frequencies: [], levels: [], sources: [source],
};
const name: Entry = { ...entry, headword: "Name", sourceId: "names" };
const speech: SentenceSpeech = {
  mediaId: 1, sourceId: source.id, page: source.url, url: "https://example.org/voice.ogg",
  mime: "audio/ogg", license: source.license, licenseUrl: source.licenseUrl,
};
const sentence: SentenceDetail = {
  sourceId: source.id, ref: "sample", language: "en", text: "Sample sentence", author: "Sentence contributor", license: source.license,
  tokens: [], words: [], grammar: [], characters: [], sources: [source],
  translations: [{ sourceId: source.id, ref: "translation", language: "en", text: "A translation", author: "Translation contributor", license: "CC-BY-2.0-FR" }],
  speech: [speech],
  pictures: [{ ...speech, mediaId: 2, url: "https://example.org/picture.png", mime: "image/png" }],
};
const tatoeba: Source = {
  ...source, id: "tatoeba", name: "Tatoeba", url: "https://tatoeba.org/en",
  license: "CC-BY-2.0-FR", licenseUrl: "https://creativecommons.org/licenses/by/2.0/fr/",
};
const tatoebaSentence: SentenceDetail = {
  ...sentence, sourceId: tatoeba.id, ref: "101", author: undefined, license: tatoeba.license,
  sources: [tatoeba], speech: [], pictures: [],
  translations: [
    { sourceId: tatoeba.id, ref: "202", language: "en", text: "A translation", author: "Translator", license: tatoeba.license },
    { sourceId: tatoeba.id, ref: "303", language: "en", text: "Another translation", license: tatoeba.license },
  ],
};
const wordAddress = { sourceId: entry.sourceId, ref: entry.ref };
const annotated: SentenceDetail = {
  ...sentence,
  ref: "annotated",
  tokens: [{ text: "Sample ", entry: wordAddress }, { text: "sentence", entry: wordAddress }],
  words: [{
    ...wordAddress, headword: entry.headword, pos: [], rating: 1, positions: [0, 1], runs: [{ position: 0, length: 2 }],
    sense: { index: 1, by: "model" }, gloss: "Chosen meaning",
  }],
  grammar: [{ slug: "sample-pattern", pattern: "Sample pattern", positions: [1] }],
};
const wordsOnly: SentenceDetail = { ...annotated, ref: "words-only", grammar: [], pictures: [] };
const senses = (id: string, modelName: string, rows: number): SourceDetail => ({
  ...source, id, name: `${modelName}: word senses`, kind: "model", language: "ja", rows: [{ table: "sentence_sense", rows }],
  producer: { task: "word-senses", modelName, method: "senses.ts", methodVersion: "1", given: "Text", ranAt: "2026-12-17", prompt: `Prompt for ${modelName}:\n\n{{sentence.text}}`, outputSchema: { type: "array" } },
});
const listed: SourceDetail[] = [
  { ...source, corpus: { id: source.id, name: source.name }, rows: [{ table: "sentence_token", rows: 42 }], sentences: [{ language: "es", count: 7 }] },
  senses("senses-a", "Model A", 1),
  senses("senses-b", "Model B", 2),
];
const facet = { all: 0, values: [] };
const dictionary: PageDictionary = {
  character: async () => undefined,
  grammarPoint: async () => undefined,
  sentence: async (sourceId, ref) => [sentence, annotated, wordsOnly, tatoebaSentence].find((item) => item.sourceId === sourceId && item.ref === ref),
  name: async (sourceId, ref) => sourceId === name.sourceId && ref === name.ref ? name : undefined,
  sourceList: async () => ({ sources: listed }),
  modelList: async () => ({ models: listed.filter((item) => item.kind === "model") }),
  examples: async (id) => [{ capturedAt: "2026-12-18", subject: { kind: "sentence", source: "corpus", ref: "7" }, messages: [
    { role: "user", content: `Question for ${id}` }, { role: "assistant", content: '{"1": 2}' },
  ] }],
  word: async (sourceId, ref) => sourceId === entry.sourceId && ref === entry.ref ? entry : undefined,
  home: async () => ({ words: [], characters: [], sources: [] }),
  search: async (query) => ({
    query, results: [], sources: [], filter: {}, page: { page: 1, total: 0, size: 16 },
    facets: { kind: facet, level: facet, reading: facet },
  }),
};

describe("HTTP pages", () => {
  let origin: string;
  let server: ReturnType<typeof serve>;
  let ready = false;

  beforeAll(async () => {
    const shell = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const app = createApp({ dictionary: () => ready ? dictionary : undefined, render: (view) => render(view, shell) });
    server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Server did not bind a port");
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  test("liveness answers before readiness", async () => {
    ready = false;
    expect((await fetch(`${origin}/livez`)).status).toBe(200);
    expect((await fetch(`${origin}/readyz`)).status).toBe(503);
    expect((await fetch(`${origin}/`)).status).toBe(503);
    ready = true;
    expect((await fetch(`${origin}/readyz`)).status).toBe(200);
  });

  test.each([
    ["/", 200, /<h1[^>]*>An open language graph/],
    ["/search?q=%3Cterm%3E", 200, /0 results for “<span[^>]*>&lt;term&gt;<\/span>”/],
    ["/entry/dictionary/part%2Fwhole", 200, /<h1[^>]*aria-label="Headword"/],
    [entryPath(name), 200, /<h1[^>]*aria-label="Name"/],
    ["/entry/names/missing", 404, /<h1[^>]*>No such entry\.<\/h1>/],
    ["/entry/dictionary/missing", 404, /<h1[^>]*>No such entry\.<\/h1>/],
    ["/entry/dictionary/%ZZ", 404, /<h1[^>]*>No such entry\.<\/h1>/],
    [sourcesPath, 200, /<h1[^>]*>Sources<\/h1>/],
    [modelsPath, 200, /<h1[^>]*>Models<\/h1>/],
    [modelPath("senses-a"), 200, /<h1[^>]*>Word senses<\/h1>/],
    [taskPath({ id: "word-senses", language: "ja" }), 200, /<h1[^>]*>Word senses<\/h1>/],
    [taskPath({ id: "word-senses", language: "es" }), 404, /<h1[^>]*>No such task\.<\/h1>/],
    [sourcePath("senses-a"), 200, /<h1[^>]*>Word senses<\/h1>/],
    [sourcePath("dictionary"), 200, /<h1[^>]*>Dictionary<\/h1>/],
    [modelPath("dictionary"), 404, /<h1[^>]*>No such source\.<\/h1>/],
    [sourcePath("missing"), 404, /<h1[^>]*>No such source\.<\/h1>/],
    ["/missing", 404, /<h1[^>]*>No such page\.<\/h1>/],
  ])("%s answers %i with its main heading", async (path, status, heading) => {
    ready = true;
    const response = await fetch(origin + path);
    expect(response.status).toBe(status);
    expect(await response.text()).toMatch(heading);
  });

  test("a task opens on the recipe that made the most rows, with its example", async () => {
    ready = true;
    const html = await (await fetch(origin + taskPath({ id: "word-senses", language: "ja" }))).text();
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Model B<\/a>/);
    expect(html).toMatch(/Question for senses-b[^]*Prompt for/);
    expect(html).toContain('href="/sentence/corpus/7"');
  });

  test("a word frame includes the footer for the displayed list", async () => {
    ready = true;
    const response = await fetch(`${origin}/entry/dictionary/part%2Fwhole?kind=sentence`, {
      headers: { "Turbo-Frame": "node-list" },
    });
    expect(await response.text()).toMatch(/<turbo-frame[^>]*id="node-list"[\s\S]*<footer[\s\S]*href="\/sources\/dictionary"[\s\S]*<\/turbo-frame>/);
  });

  test("serves sentence media with compact controls and omits empty annotation sections", async () => {
    ready = true;
    const response = await fetch(origin + sentencePath(sentence));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("A translation");
    expect(html).toMatch(/Sentence:[\s\S]*Dictionary #sample by Sentence contributor, <a[^>]*>CC0 1\.0<\/a>/);
    expect(html).toMatch(/Translation:[\s\S]*Dictionary #translation by Translation contributor, <a[^>]*>CC BY 2\.0 FR<\/a>/);
    expect(html).toMatch(/<a[^>]*href="https:\/\/example\.org\/voice\.ogg"[^>]*aria-label="Play the sentence"/);
    expect(html).toContain('<a href="https://example.org/picture.png"');
    expect(html).toMatch(/<form[^>]*method="dialog"/);
    expect(html).not.toMatch(/<h2[^>]*>(Words|Grammar)<\/h2>/);
  });

  test("renders a selected sense and matched grammar when annotated", async () => {
    ready = true;
    const response = await fetch(origin + sentencePath(annotated));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Chosen meaning");
    expect(html).toContain('aria-label="Words and grammar"');
    expect(html).toContain('data-row="w0"');
    expect(html).toContain('data-row="g0"');
    expect(html).toContain('data-wt="w0"');
    expect(html).toContain('data-gt="g0"');
    expect(html).toContain(`href="${grammarPath("sample-pattern")}"`);
    expect(html).not.toMatch(/<h2[^>]*>(Words|Grammar)<\/h2>/);
  });

  test("renders the shared outline for words without matched grammar", async () => {
    ready = true;
    const response = await fetch(origin + sentencePath(wordsOnly));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('aria-label="Words and grammar"');
    expect(html).toContain('data-row="w0"');
    expect(html).not.toContain('data-row="g0"');
    expect(html).not.toMatch(/<h2[^>]*>(Words|Grammar)<\/h2>/);
  });

  test("links each Tatoeba credit to its sentence and the Sources footer to its source record", async () => {
    ready = true;
    const response = await fetch(origin + sentencePath(tatoebaSentence));
    expect(response.status).toBe(200);
    const html = await response.text();
    const credit = (ref: string) => `href="https://tatoeba.org/en/sentences/show/${ref}"`;
    for (const ref of ["101", "202", "303"]) {
      expect(html).toContain(credit(ref));
      expect(html).toContain(`>Tatoeba #${ref}</a>`);
    }
    expect(html).toMatch(/Tatoeba #202<\/a> by Translator, <a[^>]*>CC BY 2\.0 FR<\/a>/);
    expect(html).toMatch(new RegExp(`<footer[\\s\\S]*href="${sourcePath(tatoeba.id)}"[^>]*>Tatoeba</a>`));
  });

  test("lists a corpus with its languages and license, and its page has its counts and credit", async () => {
    ready = true;
    const index = await (await fetch(origin + sourcesPath)).text();
    expect(index).toMatch(/<h2[^>]*>Corpora<\/h2>[\s\S]*<tr[^>]*id="dictionary"[\s\S]*7 Spanish[\s\S]*CC0 1\.0/);
    expect(index).toMatch(/href="\/models"[^>]*>1 task</);
    expect(index).not.toContain("Dictionary attribution");
    const page = await (await fetch(origin + sourcePath("dictionary"))).text();
    expect(page).toContain("sentence token");
    expect(page).toContain("Dictionary attribution");
    expect(page).toContain("Stated by the source");
    expect(page).not.toContain('aria-current="page"');
    expect(page).toMatch(/<a[^>]*href="\/sources\/dictionary"[^>]*aria-current="true"/);
  });

  test("lists a task once, and its page switches between the models that did it", async () => {
    ready = true;
    const index = await (await fetch(origin + modelsPath)).text();
    expect(index.match(/>Word senses</g)).toHaveLength(1);
    expect(index).toMatch(/<h2[^>]*>Japanese<\/h2>[^]*href="\/models\/ja\/word-senses"/);
    expect(index).toMatch(/<th[^>]*scope="rowgroup"[^>]*rowSpan="2"[^>]*>[^]*?>Word senses</i);
    expect(index).toContain(">Dec 17, 2026<");
    for (const id of ["senses-a", "senses-b"]) expect(index).toMatch(new RegExp(`<tr[^>]*id="${id}"[^>]*>[\\s\\S]*?href="${modelPath(id)}"`));
    expect(index).not.toContain("Prompt for");
    const page = await (await fetch(origin + modelPath("senses-b"))).text();
    expect(page).toContain("<title>Word senses, Model B · Jargon</title>");
    expect(/Prompt<\/h2><pre[^>]*>(.*?)<\/pre>/s.exec(page)?.[1]?.replace(/<[^>]+>/g, "")).toBe("Prompt for Model B:\n\n{{sentence.text}}");
    expect(page).toMatch(/<span style="color:var\(--code-input\)">sentence\.text</);
    expect(page).toMatch(/<span style="color:var\(--code-key\)">type</);
    expect(page).not.toContain("Prompt for Model A");
    expect(page).toMatch(/December 18, 2026[^]*href="\/sentence\/corpus\/7"[^]*User<[^]*Question for senses-b[^]*Assistant</);
    const tabs = page.match(/<nav aria-label="Models that did this task"[\s\S]*?<\/nav>/)?.[0];
    expect(tabs?.match(/<a[^>]*aria-current="page"[^>]*>([^<]*)/)?.[1]).toBe("Model B");
    expect(tabs).toContain(`href="${modelPath("senses-a")}"`);
  });

  test("a failed frame request shows the error as a full document", async () => {
    ready = true;
    const response = await fetch(`${origin}/entry/dictionary/missing`, {
      headers: { "Turbo-Frame": "node-list" },
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toContain('<meta name="turbo-visit-control" content="reload"/>');
  });
});

describe("crawler rules and request logs", () => {
  beforeEach(() => {
    vi.stubEnv("JARGON_REQUEST_LOG", undefined);
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  test("serves crawler rules before the dictionary is ready", async () => {
    const render = vi.fn(() => "");
    const app = createApp({ dictionary: () => undefined, render });
    const response = await app.request("/robots.txt");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/plain\b/);
    expect(await response.text()).toBe("User-agent: *\nDisallow: /search\nDisallow: /*?\n");
    expect(render).not.toHaveBeenCalled();
    expect(console.info).not.toHaveBeenCalled();
  });

  test("logs one JSON line with the path and user agent but without private request data", async () => {
    const app = createApp({ dictionary: () => dictionary, render: () => "" });
    const response = await app.request("/search?q=private-search", {
      headers: { "User-Agent": 'ExampleBot/1.0 "crawler"', Cookie: "session=private-cookie", "CF-Connecting-IP": "192.0.2.1" },
    });
    expect(response.status).toBe(200);
    const calls = vi.mocked(console.info).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(1);
    const line = String(calls[0]?.[0]);
    expect(line).not.toMatch(/private-search|private-cookie|192\.0\.2\.1|[\r\n]/);
    expect(JSON.parse(line)).toEqual({
      event: "page_request",
      time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      method: "GET",
      path: "/search",
      status: 200,
      durationMs: expect.any(Number),
      waitMs: 0,
      userAgent: 'ExampleBot/1.0 "crawler"',
    });
  });

  test("logs HEAD and the status of a missing page", async () => {
    const app = createApp({ dictionary: () => dictionary, render: () => "" });
    expect((await app.request("/missing", { method: "HEAD" })).status).toBe(404);
    expect(console.info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(vi.mocked(console.info).mock.calls[0]?.[0]))).toMatchObject({
      method: "HEAD", path: "/missing", status: 404, userAgent: null,
    });
  });

  describe("page request queue", () => {
    afterEach(() => { vi.useRealTimers(); });

    function deferred<T>() {
      let resolve!: (value: T | PromiseLike<T>) => void;
      const promise = new Promise<T>((done) => { resolve = done; });
      return { promise, resolve };
    }

    function saturate() {
      const slots = Array.from({ length: 6 }, () => deferred<void>());
      const blocked = slots.values();
      const home = vi.fn<PageDictionary["home"]>(async (...args) => {
        await blocked.next().value?.promise;
        return dictionary.home(...args);
      });
      const search = vi.fn(dictionary.search);
      const currentDictionary = vi.fn((): PageDictionary | undefined => ({ ...dictionary, home, search }));
      const app = createApp({ dictionary: currentDictionary, render: (view) => view.title });
      const requests = slots.map(() => app.request("/"));
      return {
        app,
        currentDictionary,
        home,
        search,
        releaseOne: slots[0]!.resolve,
        async releaseAll() {
          for (const slot of slots) slot.resolve();
          await Promise.all(requests);
        },
      };
    }

    function searchLogs() {
      return vi.mocked(console.info).mock.calls
        .map(([line]) => JSON.parse(String(line)))
        .filter((line) => line.path === "/search");
    }

    async function immediate(response: Response | Promise<Response>) {
      await vi.advanceTimersByTimeAsync(0);
      const reply = await Promise.race([response, undefined]);
      if (!reply) throw new Error("Request did not respond without advancing the queue clock");
      return reply;
    }

    test("hands a slot to waiting requests in arrival order and logs the wait", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      const { app, home, search, releaseOne, releaseAll } = saturate();
      const first = app.request("/search?q=first");
      const second = app.request("/search?q=second");
      try {
        await vi.advanceTimersByTimeAsync(100);
        expect(home).toHaveBeenCalledTimes(6);
        expect(search).not.toHaveBeenCalled();
        releaseOne();
        const newcomer = app.request("/search?q=newcomer");
        for (const response of await Promise.all([first, second, newcomer])) {
          expect(response.status).toBe(200);
        }
        expect(search.mock.calls.map(([query]) => query)).toEqual(["first", "second", "newcomer"]);
        expect(searchLogs().map(({ waitMs }) => waitMs)).toEqual([100, 100, 0]);
        expect(searchLogs()[0].durationMs).toBeGreaterThanOrEqual(100);
      } finally {
        await releaseAll();
      }
    });

    test("returns the busy page when the two-second wait expires", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      const { app, search, releaseAll } = saturate();
      try {
        const reply = vi.fn();
        const queued = Promise.resolve(app.request("/search?q=timeout")).then((response) => {
          reply();
          return response;
        });
        await vi.advanceTimersByTimeAsync(1999);
        expect(reply).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        const response = await immediate(queued);
        expect(response.status).toBe(503);
        expect(response.headers.get("Retry-After")).toBe("5");
        expect(await response.text()).toBe("Try again in a few seconds");
        expect(search).not.toHaveBeenCalled();
        expect(searchLogs()).toMatchObject([{ status: 503, durationMs: 2000, waitMs: 2000 }]);
      } finally {
        await releaseAll();
      }
    });

    test("returns the startup page immediately while all six slots are occupied", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      const { app, currentDictionary, home, releaseAll } = saturate();
      try {
        await vi.advanceTimersByTimeAsync(0);
        expect(home).toHaveBeenCalledTimes(6);
        currentDictionary.mockReturnValueOnce(undefined);
        const response = await immediate(app.request("/search?q=starting"));
        expect(response.status).toBe(503);
        expect(response.headers.get("Retry-After")).toBe("5");
        expect(await response.text()).toBe("Jargon is starting");
        expect(searchLogs()).toMatchObject([{ status: 503, waitMs: 0 }]);
      } finally {
        await releaseAll();
      }
    });

    test("rejects requests immediately when all 24 waiting places are occupied", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      const { app, search, releaseAll } = saturate();
      const queued = Promise.all(Array.from({ length: 24 }, (_, index) => app.request(`/search?q=${index}`)));
      try {
        const response = await immediate(app.request("/search?q=overflow"));
        expect(response.status).toBe(503);
        expect(response.headers.get("Retry-After")).toBe("5");
        expect(await response.text()).toBe("Try again in a few seconds");
        expect(searchLogs()).toMatchObject([{ status: 503, waitMs: 0 }]);
        expect(search).not.toHaveBeenCalled();
      } finally {
        await releaseAll();
        await queued;
      }
      for (const response of await queued) expect(response.status).toBe(200);
    });

    test("removes a disconnected HTTP client from the queue without serving it", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      const { app, search, releaseOne, releaseAll } = saturate();
      const arrived = deferred<void>();
      const handled = deferred<Response>();
      const server = serve({
        fetch(request) {
          const result = app.fetch(request);
          arrived.resolve();
          handled.resolve(result);
          return result;
        },
        hostname: "127.0.0.1",
        port: 0,
      });
      let client: ReturnType<typeof get> | undefined;
      try {
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string") throw new Error("Server did not bind a port");
        client = get(`http://127.0.0.1:${address.port}/search?q=disconnect`);
        const disconnected = once(client, "error");
        await arrived.promise;
        const queued = Array.from({ length: 23 }, (_, index) => app.request(`/search?q=${index}`));
        expect((await immediate(app.request("/search?q=queue-full"))).status).toBe(503);
        await vi.advanceTimersByTimeAsync(100);
        client.destroy();
        expect(await disconnected).toMatchObject([{ code: "ECONNRESET" }]);
        expect((await handled.promise).status).toBe(499);
        const replacement = app.request("/search?q=replacement");
        releaseOne();
        for (const response of await Promise.all([...queued, replacement])) expect(response.status).toBe(200);
        expect(search.mock.calls.map(([query]) => query)).not.toContain("disconnect");
        expect(searchLogs()).toContainEqual(expect.objectContaining({ status: 499, waitMs: 100 }));
      } finally {
        client?.destroy();
        await releaseAll();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });

  test("skips health checks and static assets, including missing assets", async () => {
    const assetRoot = relative(process.cwd(), fileURLToPath(new URL("../public", import.meta.url)));
    const app = createApp({ dictionary: () => dictionary, render: () => "", assetRoot });
    for (const path of ["/livez", "/readyz", "/healthz", "/favicon.png", "/icon-192.png"]) {
      const response = await app.request(path);
      expect(response.status).toBe(200);
      await response.arrayBuffer();
    }
    expect((await app.request("/assets/missing.css")).status).toBe(404);
    expect(console.info).not.toHaveBeenCalled();
  });

  test("can turn off page request logging", async () => {
    vi.stubEnv("JARGON_REQUEST_LOG", "0");
    const app = createApp({ dictionary: () => dictionary, render: () => "" });
    expect((await app.request("/")).status).toBe(200);
    expect(console.info).not.toHaveBeenCalled();
  });

  test("only query links in a word's list are marked nofollow", async () => {
    const word: Entry = {
      ...entry,
      list: {
        items: [{ kind: "sentence", sentence, score: 1, relation: "sentence" }],
        filter: {},
        page: { page: 1, size: 1, total: 2 },
        facets: {
          kind: { all: 2, values: [{ value: "sentence", count: 2 }] },
          level: { all: 2, values: [{ value: 1, count: 1 }, { value: 2, count: 1 }] },
          reading: facet,
        },
      },
    };
    const shell = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const app = createApp({ dictionary: () => ({ ...dictionary, word: async () => word }), render: (view) => render(view, shell) });
    const path = entryPath(entry);
    const html = await (await app.request(path)).text();
    const anchors = html.match(/<a\s[^>]*>/g) ?? [];
    for (const query of ["kind=sentence", "level=1", "page=2"]) {
      const links = anchors.filter((anchor) => anchor.includes(`href="${path}?${query}"`));
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) expect(link).toMatch(/ rel="(?:next )?nofollow"/);
    }
    for (const href of [path, sentencePath(sentence)]) {
      const links = anchors.filter((anchor) => anchor.includes(`href="${href}"`));
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) expect(link).not.toContain("nofollow");
    }
  });
});

describe("search by meaning", () => {
  const model: Source = { ...source, id: "embeddings", name: "Embedding model", kind: "model" };
  const index = { model: "test/model", dimensions: 4, queryPrefix: "query: ", sourceId: model.id };
  const score = { score: 1, text: 0, meaning: 1, common: 0, dated: 0 };
  const related = {
    kind: "word",
    word: { ...wordAddress, language: "ja", headword: "食う" },
    match: { meaning: { similarity: 1 }, score },
  } satisfies SearchResult;
  const api: EmbedApi = async (_model, input) => input.map(() => [1, 0, 0, 0]);

  async function setup(embed: EmbedApi | undefined, semanticIndex: Dictionary["semanticIndex"]) {
    const home = async () => ({
      words: [], characters: [{ text: "一", language: "ja" }], characterLevel: { scheme: "grade", level: "1" }, sources: [source],
    });
    const search = vi.fn<Dictionary["search"]>(async (query, page = 1, size = 16, vector) => {
      const base = await dictionary.search(query);
      const hits = query === "食べる" ? [related] : Array.from({ length: size }, (_, i) => ({
        ...related, word: { ...related.word, ref: String(i) },
      }));
      return {
        ...base,
        results: vector ? hits : [],
        page: { page, size, total: vector ? 20 : 0 },
        sources: vector ? [source, model] : [],
      };
    });
    const db = { ...dictionary, home, search, semanticIndex, sources: (ids?: string[]) => [source, model].filter((s) => !ids || ids.includes(s.id)) };
    const shell = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const semantic = createSemanticSearch(db, embed);
    const app = createApp({ dictionary: () => db, semantic: () => semantic, render: (view) => render(view, shell) });
    return { app, search };
  }

  test("passes the query vector and search filters, then labels a result found by meaning", async () => {
    const embed = vi.fn(api);
    const { app, search } = await setup(embed, index);
    const response = await app.request("/search?q=%20食べる%20&kind=word");
    expect(response.status).toBe(200);
    expect(await response.text()).toMatch(/食う[\s\S]*By meaning/);
    expect(embed).toHaveBeenCalledWith(index.model, ["query: 食べる"]);
    expect(search).toHaveBeenCalledWith("食べる", 1, undefined, Int8Array.of(127, 0, 0, 0), { kind: "word", level: [], reading: undefined });
  });

  test("draws two topics with ten unfaceted results each, links and credit", async () => {
    const embed = vi.fn(api);
    const { app, search } = await setup(embed, index);
    const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      const response = await app.request("/");
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain('aria-label="rain"');
      expect(html).toContain('aria-label="cooking in the kitchen"');
      expect(html).toContain('href="/search?q=rain" rel="nofollow"');
      expect(html).toContain('href="/search?q=cooking%20in%20the%20kitchen" rel="nofollow"');
      expect(html.match(/href="\/entry\/dictionary\/\d+"/g)).toHaveLength(20);
      expect(html).toContain(modelPath(model.id));
      expect(html).not.toContain('aria-label="Characters"');
      for (const title of ["rain", "cooking in the kitchen"]) {
        expect(search).toHaveBeenCalledWith(title, 1, 10, Int8Array.of(127, 0, 0, 0), {}, false);
      }
      await app.request("/");
      expect(search).toHaveBeenCalledTimes(2);
      random.mockReturnValue(0);
      const next = await app.request("/");
      expect(await next.text()).toContain('aria-label="trains and stations"');
    } finally {
      random.mockRestore();
    }
  });

  test.each([
    { key: false, data: true },
    { key: true, data: false },
  ])("falls back without embeddings when key=$key and index=$data", async ({ key, data }) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const embed = vi.fn(api);
    try {
      const { app, search } = await setup(key ? embed : undefined, data ? index : undefined);
      expect(await (await app.request("/")).text()).toContain('aria-label="Characters"');
      expect((await app.request("/search?q=食べる")).status).toBe(200);
      expect(search.mock.calls[0]?.[3]).toBeUndefined();
      expect(embed).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledTimes(1);
    } finally {
      log.mockRestore();
    }
  });

  test("falls back on API errors and logs at most once per minute", async () => {
    const { app, search } = await setup(async () => { throw new Error("API unavailable"); }, index);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      expect((await app.request("/search?q=食べる")).status).toBe(200);
      expect(search.mock.calls[0]?.[3]).toBeUndefined();
      expect(await (await app.request("/")).text()).toContain('aria-label="Characters"');
      expect(log).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith("Search embedding failed", "API unavailable");
      now.mockReturnValue(60_000);
      expect((await app.request("/search?q=食べる")).status).toBe(200);
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
      now.mockRestore();
    }
  });

  test("search waits at most 1.5 seconds, then reuses a vector that finishes late", async () => {
    let finish!: (vector: number[][]) => void;
    const pending = new Promise<number[][]>((resolve) => { finish = resolve; });
    const embed = vi.fn(() => pending);
    const { app, search } = await setup(embed, index);
    vi.useFakeTimers();
    try {
      const response = app.request("/search?q=食べる");
      await vi.advanceTimersByTimeAsync(1499);
      expect(search).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect((await response).status).toBe(200);
      expect(search.mock.calls[0]?.[3]).toBeUndefined();
      finish([[1, 0, 0, 0]]);
      const later = await app.request("/search?q=食べる");
      expect(await later.text()).toContain("By meaning");
      expect(embed).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

const fixtureUrl = process.env.JARGON_TEST_DATABASE_URL;
const fixtureId = process.env.JARGON_TEST_FIXTURE_ID;
if (process.env.CI && (!fixtureUrl || !fixtureId)) throw new Error("CI requires a loaded fixture pack for the HTTP tests");

test.skipIf(!fixtureUrl || !fixtureId)("serves real pages from the fixture dataset", async () => {
  const shell = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const database = openDictionary(fixtureUrl!, fixtureId);
  const app = createApp({ dictionary: database.current, render: (view) => render(view, shell) });
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  try {
    await Promise.all([once(server, "listening"), database.startup]);
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Server did not bind a port");
    const origin = `http://127.0.0.1:${address.port}`;
    const sample = await database.current()?.word("jmdict", "1000320");
    if (!sample) throw new Error("The fixture word is missing");
    const path = entryPath(sample);

    const home = await fetch(origin + "/");
    expect(home.status).toBe(200);
    expect(await home.text()).toMatch(/<h1[^>]*>An open language graph/);

    const word = await fetch(origin + path);
    expect(word.status).toBe(200);
    expect((await word.text()).match(/<h1[^>]*aria-label="([^"]+)"/)?.[1]).toBe(sample.headword);

    const search = await fetch(origin + `/search?q=${encodeURIComponent(sample.headword)}`);
    expect(search.status).toBe(200);
    const html = await search.text();
    expect(html).toMatch(/results? for “/);
    expect(html).toContain(`href="${path}"`);

    const name = await database.current()?.name("jmnedict", "5000000");
    if (!name) throw new Error("The fixture name is missing");
    const namePath = entryPath(name);
    const nameSearch = await fetch(origin + `/search?q=${encodeURIComponent(name.headword)}&kind=name`);
    expect(nameSearch.status).toBe(200);
    expect(await nameSearch.text()).toContain(`href="${namePath}"`);

    const namePage = await fetch(origin + namePath);
    expect(namePage.status).toBe(200);
    const nameHtml = await namePage.text();
    expect(nameHtml.match(/<h1[^>]*aria-label="([^"]+)"/)?.[1]).toBe(name.headword);
    expect(nameHtml).toContain(`href="${sourcePath(name.sourceId)}"`);
    expect((await fetch(origin + entryPath({ ...name, ref: "missing" }))).status).toBe(404);

    const sourceIndex = await fetch(origin + sourcesPath);
    expect(sourceIndex.status).toBe(200);
    const sourceHtml = await sourceIndex.text();
    expect(sourceHtml).toMatch(/<h1[^>]*>Sources<\/h1>/);
    expect(sourceHtml).toContain(`id="${name.sourceId}"`);
    expect(sourceHtml).toContain("CC BY-SA 4.0");
    const sourcePage = await fetch(origin + sourcePath(name.sourceId));
    expect(await sourcePage.text()).toContain("Electronic Dictionary Research and Development Group");

    const character = await database.current()?.character("一");
    const grammar = await database.current()?.grammarPoint("です");
    const sentence = await database.current()?.sentence("wikibooks-jlpt", "4567610-1");
    if (!character || !grammar || !sentence) throw new Error("A reading page fixture record is missing");

    for (const [url, heading, labelled, missing] of [
      [characterPath(character.text), character.text, true, characterPath("\u{e000}")],
      [grammarPath(grammar.slug), grammar.pattern, false, grammarPath("missing")],
      [sentencePath(sentence), sentence.text, true, sentencePath({ sourceId: sentence.sourceId, ref: "missing" })],
    ] as const) {
      const response = await fetch(origin + url);
      expect(response.status).toBe(200);
      const body = await response.text();
      const mainHeading = labelled ? body.match(/<h1[^>]*aria-label="([^"]+)"/)?.[1] : body.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1]?.trim();
      expect(mainHeading).toBe(heading);
      const frame = await fetch(origin + url, { headers: { "Turbo-Frame": "node-list" } });
      expect(frame.status).toBe(200);
      expect(await frame.text()).toMatch(/<turbo-frame[^>]*id="node-list"[\s\S]*<footer[\s\S]*<\/turbo-frame>/);
      const missingResponse = await fetch(origin + missing);
      expect(missingResponse.status).toBe(404);
      expect(await missingResponse.text()).toMatch(/<h1[^>]*>No such [^<]+<\/h1>/);
    }

    const response = await fetch(origin + grammarPath(grammar.slug) + "?kind=sentence", {
      headers: { "Turbo-Frame": "node-list" },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toMatch(/<turbo-frame[^>]*id="node-list"[\s\S]*Sentences[\s\S]*<footer[\s\S]*<\/turbo-frame>/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await database.close();
  }
}, 15_000);
