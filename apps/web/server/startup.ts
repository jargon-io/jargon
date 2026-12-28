import { Dictionary } from "@jargon/db";
import { warmDictionary } from "./routes.ts";
import { createSemanticSearch, type SemanticSearch } from "./semantic-search.ts";
import { openRouter } from "./semantic.ts";

export function openDictionary(url: string, dataset?: string, apiKey?: string) {
  let ready: Dictionary | undefined;
  let semantic: SemanticSearch | undefined;
  let stopping = false;
  const startup = (async () => {
    const dictionary = await Dictionary.open(url, { dataset });
    try {
      if (!stopping) await warmDictionary(dictionary);
    } catch (error) {
      await dictionary.close();
      throw error;
    }
    if (stopping) await dictionary.close();
    else {
      semantic = createSemanticSearch(dictionary, apiKey ? openRouter(apiKey) : undefined);
      ready = dictionary;
    }
  })();
  return {
    current: () => ready,
    semantic: () => semantic,
    startup,
    async close() {
      stopping = true;
      const dictionary = ready;
      ready = undefined;
      semantic = undefined;
      if (dictionary) await dictionary.close();
      else await startup.catch(() => undefined);
    },
  };
}
