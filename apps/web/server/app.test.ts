import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { serve } from "@hono/node-server";
import type { Entry, SentenceDetail, SentenceSpeech, Source } from "@jargon/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { characterPath, entryPath, grammarPath, sentencePath } from "../src/links.ts";
import { render } from "../src/render.tsx";
import { createApp } from "./app.ts";
import type { PageDictionary } from "./routes.ts";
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
const speech: SentenceSpeech = {
  mediaId: 1, sourceId: source.id, page: source.url, url: "https://example.org/voice.ogg",
  mime: "audio/ogg", license: source.license, licenseUrl: source.licenseUrl,
};
const sentence: SentenceDetail = {
  sourceId: source.id, ref: "sample", language: "en", text: "Sample sentence", license: source.license,
  tokens: [], words: [], grammar: [], characters: [], sources: [source],
  translations: [{ sourceId: source.id, ref: "translation", language: "en", text: "A translation", license: source.license }],
  speech: [speech],
  pictures: [{ ...speech, mediaId: 2, url: "https://example.org/picture.png", mime: "image/png" }],
};
const facet = { all: 0, values: [] };
const dictionary: PageDictionary = {
  character: async () => undefined,
  grammarPoint: async () => undefined,
  sentence: async (sourceId, ref) => sourceId === sentence.sourceId && ref === sentence.ref ? sentence : undefined,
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
    ["/search?q=%3Cterm%3E", 200, /<h1[^>]*>&lt;term&gt;<\/h1>/],
    ["/entry/dictionary/part%2Fwhole", 200, /<h1[^>]*aria-label="Headword"/],
    ["/entry/dictionary/missing", 404, /<h1[^>]*>No such entry<\/h1>/],
    ["/entry/dictionary/%ZZ", 404, /<h1[^>]*>No such entry<\/h1>/],
    ["/missing", 404, /<h1[^>]*>Page not found<\/h1>/],
  ])("%s answers %i with its main heading", async (path, status, heading) => {
    ready = true;
    const response = await fetch(origin + path);
    expect(response.status).toBe(status);
    expect(await response.text()).toMatch(heading);
  });

  test("a word frame includes the footer for the displayed list", async () => {
    ready = true;
    const response = await fetch(`${origin}/entry/dictionary/part%2Fwhole?kind=sentence`, {
      headers: { "Turbo-Frame": "node-list" },
    });
    expect(await response.text()).toMatch(/<turbo-frame[^>]*id="node-list"[\s\S]*<footer[\s\S]*Dictionary attribution[\s\S]*<\/turbo-frame>/);
  });

  test("serves sentence media with native controls and omits empty annotation sections", async () => {
    ready = true;
    const response = await fetch(origin + sentencePath(sentence));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("A translation");
    expect(html).toMatch(/<audio[^>]*controls=""[^>]*>[\s\S]*voice\.ogg/);
    expect(html).toContain('<a href="https://example.org/picture.png"');
    expect(html).toMatch(/<\/audio><a[^>]*href="https:\/\/example\.org\/voice\.ogg"[^>]*>Open recording<\/a>/);
    expect(html).toMatch(/<form[^>]*method="dialog"/);
    expect(html).not.toMatch(/<h2[^>]*>(Words|Grammar)<\/h2>/);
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
    expect(html.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1]).toBe(sample.headword);
    expect(html).toContain(`href="${path}"`);

    const character = await database.current()?.character("一");
    const grammar = await database.current()?.grammarPoint("です");
    const sentence = await database.current()?.sentence("wikibooks-jlpt", "4567610-1");
    if (!character || !grammar || !sentence) throw new Error("A reading page fixture record is missing");

    for (const [url, heading, labelled, missing] of [
      [characterPath(character.text), character.text, true, characterPath("\u{e000}")],
      [grammarPath(grammar.slug), grammar.pattern, false, grammarPath("missing")],
      [sentencePath(sentence), sentence.text, true, sentencePath({ sourceId: sentence.sourceId, ref: "missing" })],
    ] as const) {
      const response = await fetch(origin + url, { headers: { "Turbo-Frame": "node-list" } });
      expect(response.status).toBe(200);
      const body = await response.text();
      const mainHeading = labelled ? body.match(/<h1[^>]*aria-label="([^"]+)"/)?.[1] : body.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1];
      expect(mainHeading).toBe(heading);
      expect(body).toMatch(/<turbo-frame[^>]*id="node-list"[\s\S]*<footer[\s\S]*<\/turbo-frame>/);
      const missingResponse = await fetch(origin + missing);
      expect(missingResponse.status).toBe(404);
      expect(await missingResponse.text()).toMatch(/<h1[^>]*>No such [^<]+<\/h1>/);
    }

    const response = await fetch(origin + grammarPath(grammar.slug) + "?kind=sentence", {
      headers: { "Turbo-Frame": "node-list" },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toMatch(/<turbo-frame[^>]*id="node-list"[\s\S]*Related results[\s\S]*<footer[\s\S]*<\/turbo-frame>/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await database.close();
  }
}, 15_000);
