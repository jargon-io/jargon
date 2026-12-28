import { CopyRows, insertSource, type Db } from "@jargon/build";

export const kanjivg = {
  id: "kanjivg",
  name: "KanjiVG",
  publisher: "Ulrich Apel",
  project: "https://kanjivg.tagaini.net",
  release: "r20260714",
  commit: "d95a97627fd9fe5b2c8d06ca81e38149609c0c1e",
  filename: "kanjivg-20260714.xml.gz",
  url: "https://github.com/KanjiVG/kanjivg/releases/download/r20260714/kanjivg-20260714.xml.gz",
  sha256: "d4a8e5e11533fe6a5d81a158b2c153964322641d2982c90a919461f3c06dca6b",
  license: "CC-BY-SA-3.0",
  licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  // CC BY-SA 3.0 asks for the changes to be marked.
  attribution:
    "Stroke data from KanjiVG, copyright Ulrich Apel (https://kanjivg.tagaini.net), under CC BY-SA 3.0. " +
    "Changed: stroke groups and paths are stored without the SVG IDs or stroke-type annotations. The site draws the parts moved apart and joins parts split across groups.",
} as const;

/** A group of a character's strokes, as KanjiVG nests them: the part it is, where it sits, and the groups inside it. */
export interface KanjivgGroup {
  element?: string;
  position?: string;
  /** Which piece of a part split around another, from 1: 衡's 行 is pieces 1 and 2. */
  part?: number;
  /** The character a variant form writes: 水 for 氵. */
  original?: string;
  /** The radical system that names this group the character's radical: `general`, `tradit`, `nelson` or `jis`. */
  radical?: string;
  /** The group's own strokes, by their number in the character's stroke order. A child's strokes can come between them. */
  strokes: { number: number; path: string }[];
  groups: KanjivgGroup[];
}

/** One character of the file: its codepoint and its root group. */
export interface KanjivgCharacter {
  codepoint: number;
  root: KanjivgGroup;
}

/** The KanjiVG XML's characters, in file order. Throws on a character whose groups don't nest. */
export function* parseKanjivg(xml: string): Generator<KanjivgCharacter> {
  for (const [, code, body] of xml.matchAll(/<kanji id="kvg:kanji_([0-9a-f]+)">(.*?)<\/kanji>/gs)) {
    const codepoint = parseInt(code!, 16);
    const stack: KanjivgGroup[] = [];
    let root: KanjivgGroup | undefined;
    for (const [tag] of body!.matchAll(/<\/?g\b[^>]*>|<path\b[^>]*\/>/g)) {
      // An attribute name starts after whitespace, so `d` doesn't match the end of `id`.
      const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
      if (tag.startsWith("</g")) {
        if (!stack.pop()) throw new Error(`KanjiVG ${code}: </g> without <g>`);
      } else if (tag.startsWith("<path")) {
        const d = attr("d");
        const number = Number(/-s(\d+)$/.exec(attr("id") ?? "")?.[1]);
        const group = stack.at(-1);
        if (!d || !group || !number) throw new Error(`KanjiVG ${code}: a path outside a group, or with no data or stroke number`);
        group.strokes.push({ number, path: d });
      } else {
        const part = attr("kvg:part");
        const group: KanjivgGroup = {
          ...optional("element", attr("kvg:element")),
          ...optional("position", attr("kvg:position")),
          ...optional("part", part === undefined ? undefined : Number(part)),
          ...optional("original", attr("kvg:original")),
          ...optional("radical", attr("kvg:radical")),
          strokes: [],
          groups: [],
        };
        const parent = stack.at(-1);
        if (parent) parent.groups.push(group);
        else if (root) throw new Error(`KanjiVG ${code}: more than one root group`);
        else root = group;
        stack.push(group);
      }
    }
    if (!root || stack.length > 0) throw new Error(`KanjiVG ${code}: groups don't close`);
    yield { codepoint, root };
  }
}

function optional<K extends string, V>(key: K, value: V | undefined): { [k in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [k in K]?: V };
}

const groupColumns = ["source_id", "codepoint", "language", "number", "parent", "element", "position", "part", "original", "radical"] as const;
const strokeColumns = ["source_id", "codepoint", "language", "number", "group_number", "path"] as const;

/** Writes KanjiVG's Han glyphs, adding character rows only for codepoints absent from the dictionary. */
export async function ingestKanjivg(db: Db, xml: string, known: ReadonlySet<number>): Promise<void> {
  const source = kanjivg.id;
  await insertSource(db, [
    source, kanjivg.name, kanjivg.publisher, kanjivg.release, kanjivg.project,
    `${kanjivg.filename}, commit ${kanjivg.commit}`, kanjivg.sha256, kanjivg.license, kanjivg.licenseUrl, kanjivg.attribution,
  ], { language: "ja", corpus: null });
  const rows = new CopyRows();
  for (const { codepoint, root } of parseKanjivg(xml)) {
    const text = String.fromCodePoint(codepoint);
    if (!/^\p{Script=Han}$/u.test(text)) continue;
    if (!known.has(codepoint)) rows.add("character", ["codepoint", "source_id", "text"], codepoint, source, text);

    let groups = 0;
    const strokes = new Set<number>();
    // Number groups in tree order. Stroke numbers come from the path IDs, which can be out of file order.
    function addGroup(group: KanjivgGroup, parent: number | null): void {
      const number = groups++;
      rows.add("character_stroke_group", groupColumns, source, codepoint, "ja", number, parent,
        group.element ?? null, group.position ?? null, group.part ?? null, group.original ?? null, group.radical ?? null);
      for (const stroke of group.strokes) {
        if (strokes.has(stroke.number)) throw new Error(`KanjiVG ${text}: duplicate stroke ${stroke.number}`);
        strokes.add(stroke.number);
        rows.add("character_stroke", strokeColumns, source, codepoint, "ja", stroke.number, number, stroke.path);
      }
      for (const child of group.groups) addGroup(child, number);
    }
    addGroup(root, null);
    if (strokes.size > 0 && Math.max(...strokes) !== strokes.size) {
      throw new Error(`KanjiVG ${text}: strokes not numbered 1 to ${strokes.size}`);
    }
  }
  await rows.flush(db);
}
