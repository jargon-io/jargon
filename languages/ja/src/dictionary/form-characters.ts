import { insertSource, type CopyRows, type Db } from "@jargon/build";
import { license } from "./pins.ts";

const source = "form-chars";
const path = "languages/ja/src/dictionary/form-characters.ts";

/** Adds bare Han characters and links each word form to the characters it uses. */
export function formCharacters(rows: CopyRows, known: Set<number>) {
  let linked = false;
  return {
    add(id: number, text: string): void {
      const seen = new Set<number>();
      let position = 0;
      for (const char of text) {
        const codepoint = char.codePointAt(0)!;
        if (!known.has(codepoint) && /\p{Script=Han}/u.test(char)) {
          rows.add("character", ["codepoint", "source_id", "text"], codepoint, source, char);
          known.add(codepoint);
        }
        if (known.has(codepoint) && !seen.has(codepoint)) {
          rows.add("written_form_character", ["source_id", "written_form_id", "codepoint", "position"],
            source, id, codepoint, position);
          seen.add(codepoint);
          linked = true;
        }
        position++;
      }
    },
    async recordSource(db: Db): Promise<void> {
      if (!linked) return;
      await insertSource(db, [
        source, "Characters of written forms", "Jargon", "1", `https://github.com/jargon-io/jargon/blob/main/${path}`, path, "",
        license, "https://creativecommons.org/licenses/by-sa/4.0/",
        "Jargon lists the characters in each written form (https://github.com/jargon-io/jargon), under CC BY-SA 4.0.",
      ], { language: "ja", corpus: null }, {
        kind: "rule",
        task: "form-characters",
        method: path,
        methodVersion: "1",
        given: "JMdict written forms and KANJIDIC2 characters",
      });
    },
  };
}
