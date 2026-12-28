import type { Character, Dictionary, Entry, GrammarPoint, Home, ListRequest, ModelList, NodeListFilter, ProducerExample, SearchResponse, SentenceDetail, SourceList } from "@jargon/db";
import { boundCharacter, boundEntry, boundSentence } from "../src/bounds.ts";
import { modelName, modelTasks, taskName } from "../src/credits.ts";
import { levelQuery } from "../src/levels.ts";
import { characterPattern, entryPattern, grammarPattern, modelPattern, modelsPath, sentencePattern, sourcePattern, sourcesPath, taskPattern } from "../src/links.ts";
import type { SemanticSearch } from "./semantic-search.ts";

export type View =
  | { kind: "entry"; data: Entry; title: string; url: URL }
  | { kind: "character"; data: Character; title: string; url: URL }
  | { kind: "grammar"; data: GrammarPoint; title: string; url: URL }
  | { kind: "sentence"; data: SentenceDetail; title: string; url: URL }
  | { kind: "home"; data: Home; title: string; url: URL }
  | { kind: "search"; data: SearchResponse; title: string; url: URL }
  | { kind: "models"; data: ModelList; current?: string; examples?: ProducerExample[]; title: string; url: URL }
  | { kind: "sources"; data: SourceList; current?: string; title: string; url: URL }
  | { kind: "error"; title: string; url: URL };

export type PageDictionary = Pick<Dictionary, "home" | "search" | "word" | "name" | "sourceList" | "modelList" | "examples" | "character" | "grammarPoint" | "sentence">;

interface Page {
  paths: readonly string[];
  missing?: string;
  load(dictionary: PageDictionary, params: Record<string, string>, url: URL, semantic?: SemanticSearch): Promise<View | undefined>;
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
    async load(dictionary, _params, url, semantic) {
      const query = value(url, "q")?.trim();
      if (!query) {
        const home = await dictionary.home(homeLanguage, homeCharacterScheme);
        const data = semantic ? await semantic.homeWithThemes(home) : home;
        return { kind: "home", data, title: "Jargon", url };
      }
      const { page, kind, level, reading } = listRequest(url);
      const vector = await semantic?.queryVector(query);
      const data = await dictionary.search(query, page, undefined, vector, { kind, level, reading });
      return { kind: "search", data, title: query, url };
    },
  },
  {
    paths: [entryPattern],
    missing: "No such entry.",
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
    paths: [characterPattern],
    missing: "No such character.",
    async load(dictionary, { text }, url) {
      if (!text || [...text].length !== 1 || text === "\0") return;
      const character = await dictionary.character(text, listRequest(url));
      if (!character) return;
      const data = boundCharacter(character, value(url, "readings") === "all");
      return { kind: "character", data, title: data.text, url };
    },
  },
  {
    paths: [grammarPattern],
    missing: "No such grammar point.",
    async load(dictionary, { slug }, url) {
      if (!slug || slug.includes("\0")) return;
      const data = await dictionary.grammarPoint(slug, listRequest(url));
      if (data) return { kind: "grammar", data, title: data.pattern, url };
    },
  },
  {
    paths: [sentencePattern],
    missing: "No such sentence.",
    async load(dictionary, { source, ref }, url) {
      if (!source || !ref || source.includes("\0") || ref.includes("\0")) return;
      const sentence = await dictionary.sentence(source, ref, listRequest(url));
      if (!sentence) return;
      const data = boundSentence(sentence, value(url, "translations") === "all");
      return { kind: "sentence", data, title: data.text, url };
    },
  },
  {
    paths: [modelsPath],
    async load(dictionary, _params, url) {
      return { kind: "models", data: await dictionary.modelList(), title: "Models", url };
    },
  },
  {
    paths: [sourcesPath],
    async load(dictionary, _params, url) {
      return { kind: "sources", data: await dictionary.sourceList(), title: "Sources", url };
    },
  },
  {
    paths: [taskPattern],
    missing: "No such task.",
    async load(dictionary, { language, task }, url) {
      const data = await dictionary.modelList();
      const found = modelTasks(data.models).flatMap(({ items }) => items).find((item) => item.id === task && (item.language ?? "mul") === language);
      if (!found) return;
      const current = found.models[0]!.id;
      return { kind: "models", data, current, examples: await dictionary.examples(current), title: found.name, url };
    },
  },
  {
    // A record credits its source without knowing what made it, so a model's task answers at its source's path too.
    paths: [modelPattern, sourcePattern],
    missing: "No such source.",
    async load(dictionary, { id }, url) {
      const data = await dictionary.sourceList();
      const source = data.sources.find((item) => item.id === id);
      if (!source) return;
      if (source.kind === "model") {
        const models = data.sources.filter((item) => item.kind === "model");
        return { kind: "models", data: { models }, current: source.id, examples: await dictionary.examples(source.id), title: `${taskName(source)}, ${modelName(source)}`, url };
      }
      if (url.pathname.startsWith(`${modelsPath}/`)) return;
      return { kind: "sources", data, current: source.id, title: source.name, url };
    },
  },
];
