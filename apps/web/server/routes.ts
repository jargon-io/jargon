import type { Dictionary, Entry, Home, ListRequest, NodeListFilter, SearchResponse, SourceList } from "@jargon/db";
import { boundEntry } from "../src/bounds.ts";
import { levelQuery } from "../src/levels.ts";
import { entryPattern, sourcesPath } from "../src/links.ts";

export type View =
  | { kind: "entry"; data: Entry; title: string; url: URL }
  | { kind: "home"; data: Home; title: string; url: URL }
  | { kind: "search"; data: SearchResponse; title: string; url: URL }
  | { kind: "sources"; data: SourceList; title: string; url: URL }
  | { kind: "error"; title: string; url: URL };

export type PageDictionary = Pick<Dictionary, "home" | "search" | "word" | "name" | "sourceList">;

interface Page {
  paths: readonly string[];
  missing?: string;
  load(dictionary: PageDictionary, params: Record<string, string>, url: URL): Promise<View | undefined>;
}

const homeLanguage = "ja";
const homeCharacterScheme = "grade";
const value = (url: URL, name: string) => url.searchParams.get(name)?.replaceAll("\0", "") || undefined;

function listRequest(url: URL): ListRequest {
  const kind = value(url, "kind") as NodeListFilter["kind"];
  const order = value(url, "order") as NodeListFilter["order"];
  const reading = value(url, "reading");
  const level = levelQuery(url.searchParams);
  return { kind, level, reading, order, page: Number(value(url, "page") ?? 1) };
}

export function warmDictionary(dictionary: PageDictionary) {
  return Promise.allSettled([
    dictionary.home(homeLanguage, homeCharacterScheme),
    // A nonempty query runs the search and ranking paths. It needn't match a record.
    dictionary.search(homeLanguage, 1, 1),
  ]).then((results) => {
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }
  });
}

export const pages: Page[] = [
  {
    paths: ["/", "/search"],
    async load(dictionary, _params, url) {
      const query = value(url, "q")?.trim();
      if (!query) {
        return { kind: "home", data: await dictionary.home(homeLanguage, homeCharacterScheme), title: "Jargon", url };
      }
      const { page, kind, level, reading } = listRequest(url);
      const data = await dictionary.search(query, page, undefined, undefined, { kind, level, reading });
      return { kind: "search", data, title: query, url };
    },
  },
  {
    paths: [entryPattern],
    missing: "No such entry",
    async load(dictionary, { source, ref }, url) {
      if (!source || !ref || source.includes("\0") || ref.includes("\0")) return;
      const request = listRequest(url);
      const entry = await dictionary.word(source, ref, request) ?? await dictionary.name(source, ref, request);
      if (!entry) return;
      const data = boundEntry(entry, {
        senses: value(url, "senses") === "all",
        forms: value(url, "forms") === "all",
        readings: value(url, "readings") === "all",
      });
      return { kind: "entry", data, title: data.headword, url };
    },
  },
  {
    paths: [sourcesPath],
    async load(dictionary, _params, url) {
      return { kind: "sources", data: await dictionary.sourceList(), title: "Sources", url };
    },
  },
];
