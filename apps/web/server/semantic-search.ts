import type { Dictionary, Home, SearchList } from "@jargon/db";
import { EmbeddingLimitError, QueryEmbedder, type EmbedApi } from "./semantic.ts";

const waitMs = 1500;
const themeResults = 10;
const themes = [
  "rain",
  "cooking in the kitchen",
  "trains and stations",
  "the sea",
  "sleep and dreams",
  "money",
  "music",
  "the seasons",
  "school",
  "anger",
  "family",
  "the body",
  "weather",
  "animals",
  "the city at night",
  "illness and medicine",
];

async function waitFor<T>(result: Promise<T>): Promise<T | undefined> {
  let cancel: (() => void) | undefined;
  const late = new Promise<undefined>((done) => {
    const timeout = setTimeout(done, waitMs);
    cancel = () => clearTimeout(timeout);
  });
  try {
    return await Promise.race([result, late]);
  } finally {
    cancel?.();
  }
}

export interface SemanticSearch {
  queryVector(query: string): Promise<Int8Array | undefined>;
  homeWithThemes(home: Home): Promise<Home>;
}

type SearchDictionary = Pick<Dictionary, "semanticIndex" | "search" | "sources">;

/** The caches belong to one loaded dataset and are shared by its search and home pages. */
export function createSemanticSearch(dictionary: SearchDictionary, api: EmbedApi | undefined): SemanticSearch | undefined {
  if (!api || !dictionary.semanticIndex) {
    const reason = api ? "the dataset has no semantic index" : "OPENROUTER_API_KEY is not set";
    console.log(`Search matches text only and home shows school-year kanji: ${reason}.`);
    return undefined;
  }
  const embedder = new QueryEmbedder(dictionary.semanticIndex, api);
  const themeSearches = new Map<string, Promise<SearchList | undefined>>();
  let nextErrorLog = 0;

  function queryVector(query: string) {
    return waitFor(embedder.embed(query.slice(0, 500)).catch((error: unknown) => {
      const now = performance.now();
      if (!(error instanceof EmbeddingLimitError) && now >= nextErrorLog) {
        nextErrorLog = now + 60_000;
        console.error("Search embedding failed", error instanceof Error ? error.message : "unknown error");
      }
      return undefined;
    }));
  }

  function themeSearch(title: string): Promise<SearchList | undefined> {
    const known = themeSearches.get(title);
    if (known) return known;
    const lookup = queryVector(title)
      .then(async (vector) => {
        if (!vector) return undefined;
        const { query, results, page, sources } = await dictionary.search(title, 1, themeResults, vector, {}, false);
        return results.length > 0 ? { query, results, page, sources } : undefined;
      })
      .catch((error: unknown) => {
        console.error(`Home topic search failed for ${title}`, error);
        return undefined;
      })
      .then((found) => {
        if (!found) themeSearches.delete(title);
        return found;
      });
    themeSearches.set(title, lookup);
    return lookup;
  }

  async function homeWithThemes(home: Home): Promise<Home> {
    const pool = [...themes];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    const drawn = pool.slice(0, 2);
    const found = await Promise.all(drawn.map(async (title) => {
      const search = await waitFor(themeSearch(title));
      return search ? { title, search } : undefined;
    }));
    const shown = found.filter((theme) => theme !== undefined);
    if (!shown.length) return home;
    const sourceIds = new Set([...home.sources.map((s) => s.id), ...shown.flatMap((t) => t.search.sources.map((s) => s.id))]);
    return { ...home, themes: shown, sources: dictionary.sources([...sourceIds]) };
  }

  return { queryVector, homeWithThemes };
}
