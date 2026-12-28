import { Dictionary } from "@jargon/db";
import { warmDictionary } from "./routes.ts";

export function openDictionary(url: string, dataset?: string) {
  let ready: Dictionary | undefined;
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
    else ready = dictionary;
  })();
  return {
    current: () => ready,
    startup,
    async close() {
      stopping = true;
      const dictionary = ready;
      ready = undefined;
      if (dictionary) await dictionary.close();
      else await startup.catch(() => undefined);
    },
  };
}
