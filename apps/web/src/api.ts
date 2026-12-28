export type * from "@jargon/db";
export { lastPage } from "@jargon/db";
export { characterPath, entryPath, grammarPath, modelAnchor, modelPath, sentencePath, sourcePath } from "./links.ts";

/** The page of a sentence at its source, when the source has one. */
export function sentenceUrl(sentence: { sourceId: string; ref: string }): string | undefined {
  if (sentence.sourceId === "tatoeba") return `https://tatoeba.org/en/sentences/show/${encodeURIComponent(sentence.ref)}`;
  // A Wikibooks example's ID is `<revision>-<n>`, its translation's `<revision>-<n>-en`: the page in that revision.
  if (sentence.sourceId === "wikibooks-jlpt") return `https://en.wikibooks.org/w/index.php?oldid=${encodeURIComponent(sentence.ref.split("-")[0]!)}`;
  // A JGram example's ID is `<entry>-<example>`, its translation's `<entry>-<example>-en`: the entry's page.
  if (sentence.sourceId === "jgram") return `https://takoboto.jp/bunpo/${encodeURIComponent(sentence.ref.split("-")[0]!)}/`;
  // A Wiktionary example's ID is `<page>#<hash>`, its translation's `<page>#<hash>-en`: the page, whose history lists the authors.
  if (sentence.sourceId === "wiktionary") return `https://en.wiktionary.org/wiki/${encodeURIComponent(sentence.ref.slice(0, sentence.ref.lastIndexOf("#")))}`;
  // A Commons caption's ID is its file's, `M<page ID>`, and a part's `M<page ID>/<n>`: the file's page.
  if (sentence.sourceId === "commons") return `https://commons.wikimedia.org/w/index.php?curid=${encodeURIComponent(sentence.ref.split("/")[0]!.slice(1))}`;
  return undefined;
}

/** Where an explanation is at its source, when the source has pages: a Wikibooks section in the revision it came from. */
export function explanationUrl(explanation: { sourceId: string; ref: string }): string | undefined {
  if (explanation.sourceId !== "wikibooks-jlpt") return undefined;
  const [revision, heading = ""] = explanation.ref.split("#");
  return `https://en.wikibooks.org/w/index.php?oldid=${revision}#${encodeURIComponent(heading.replaceAll(" ", "_"))}`;
}

/** A license's name and the URL of its text, by SPDX identifier, or by the dataset's `LicenseRef-` name for a grant with none. */
export const licenses: Record<string, { name: string; url: string }> = {
  "CC-BY-2.0": { name: "CC BY 2.0", url: "https://creativecommons.org/licenses/by/2.0/" },
  "CC-BY-2.0-FR": { name: "CC BY 2.0 FR", url: "https://creativecommons.org/licenses/by/2.0/fr/" },
  "CC-BY-SA-2.0": { name: "CC BY-SA 2.0", url: "https://creativecommons.org/licenses/by-sa/2.0/" },
  "CC-BY-SA-3.0": { name: "CC BY-SA 3.0", url: "https://creativecommons.org/licenses/by-sa/3.0/" },
  "CC-BY-SA-4.0": { name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
  "CC-BY-4.0": { name: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
  "CC0-1.0": { name: "CC0 1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
  "LicenseRef-public-domain": { name: "Public domain", url: "https://creativecommons.org/publicdomain/mark/1.0/" },
  "LicenseRef-commons-attribution": { name: "Attribution", url: "https://commons.wikimedia.org/wiki/Template:Attribution" },
  "LicenseRef-no-known-restrictions": { name: "No known copyright restrictions", url: "https://www.flickr.com/commons/usage/" },
  "LicenseRef-tanos-CC-BY": { name: "CC BY (no version stated)", url: "http://www.tanos.co.uk/jlpt/sharing/" },
  "LicenseRef-jp-official-notice": {
    name: "Not copyrightable (Copyright Act of Japan, Art. 13)",
    url: "https://www.japaneselawtranslation.go.jp/en/laws/view/4207/en",
  },
};

/** A license's name: as `licenses` has it, a Creative Commons identifier as its deed names it (`CC-BY-SA-2.1-JP` is "CC BY-SA 2.1 JP"), or the identifier. */
export function licenseName(license: string): string {
  const known = licenses[license]?.name;
  if (known) return known;
  const cc = /^CC-(BY(?:-SA)?)-(\d\.\d)(?:-([A-Z]{2,3}))?$/.exec(license);
  return cc ? `CC ${cc[1]} ${cc[2]}${cc[3] ? ` ${cc[3]}` : ""}` : license;
}
