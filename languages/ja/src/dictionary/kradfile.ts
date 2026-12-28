import { CopyRows, insertSource, type Db } from "@jargon/build";

export const kradfile = {
  id: "kradfile",
  name: "KRADFILE",
  publisher: "Electronic Dictionary Research and Development Group",
  project: "https://www.edrdg.org/krad/kradinf.html",
  release: "3.6.2+20261201004531",
  filename: "kradfile-3.6.2+20261201004531.json.tgz",
  member: "kradfile-3.6.2.json",
  url: "https://github.com/scriptin/jmdict-simplified/releases/download/3.6.2%2B20261201004531/kradfile-3.6.2%2B20261201004531.json.tgz",
  sha256: "56850ca85fbaafcbc73fd05fa5038929b3801e46bddecea663ee5e2296f44c4d",
  license: "CC-BY-SA-4.0",
  licenseUrl: "https://www.edrdg.org/edrdg/licence.html",
  attribution:
    "This dataset uses the KRADFILE kanji decomposition file, copyright Michael Raine, James Breen and the Electronic Dictionary Research and Development Group, used in conformance with the Group's licence (https://www.edrdg.org/edrdg/licence.html). JSON conversion by jmdict-simplified (https://github.com/scriptin/jmdict-simplified).",
} as const;

/** The jmdict-simplified KRADFILE format: each kanji with its elements, in the file's order. */
export interface KradfileFile {
  version: string;
  kanji: Record<string, string[]>;
}

// The kanji of JIS X 0208, rows 16 to 84, which KRADFILE has a line for each of: every two-byte EUC-JP code there
// that decodes to a Han character.
function jisX0208Kanji(): Set<string> {
  const decoder = new TextDecoder("euc-jp", { fatal: true });
  const kanji = new Set<string>();
  for (let row = 0xb0; row <= 0xf4; row++) {
    for (let cell = 0xa1; cell <= 0xfe; cell++) {
      let text: string;
      try {
        text = decoder.decode(new Uint8Array([row, cell]));
      } catch {
        continue;
      }
      if (/^\p{Script=Han}$/u.test(text)) kanji.add(text);
    }
  }
  return kanji;
}

/** Imports only the original KRADFILE's kanji. Their character rows come from KANJIDIC2. */
export async function ingestKradfile(db: Db, file: KradfileFile, known: ReadonlySet<number>): Promise<void> {
  const source = kradfile.id;
  await insertSource(db, [
    source, kradfile.name, kradfile.publisher, kradfile.release, kradfile.project,
    `jmdict-simplified ${kradfile.release}`, kradfile.sha256, kradfile.license, kradfile.licenseUrl, kradfile.attribution,
  ], { language: "ja", corpus: null });
  const base = jisX0208Kanji();
  const rows = new CopyRows();
  for (const [text, components] of Object.entries(file.kanji)) {
    if (!base.has(text)) continue;
    const codepoint = text.codePointAt(0)!;
    if (!known.has(codepoint)) throw new Error(`KRADFILE ${text}: missing dictionary character`);
    [...new Set(components)].forEach((component, position) => {
      rows.add("character_component", ["source_id", "codepoint", "language", "position", "component"],
        source, codepoint, "ja", position, component);
    });
  }
  await rows.flush(db);
}
