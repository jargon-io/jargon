// A character's parts as the components it's built from. KanjiVG groups strokes by where they sit as much as by
// what they write: 準's top group holds 氵 and the first piece of 隼, its bottom group the second piece, so 隼 is split
// across two groups and 氵 sits in a group with no name. `joinParts` puts each split component back together. The
// server and the pages both read it: the server to name and link the parts, the pages to draw them, and
// `server/part-faults.ts` to check every character.
import type { CharacterPart, StrokeGroup } from "@jargon/db";

/** Every stroke of a group and the groups inside it, once each: a copied piece sits in two of them. */
export function strokesOf(group: StrokeGroup): string[] {
  return [...new Set([...group.strokes, ...group.parts.flatMap(strokesOf)])];
}

/** The parts a character shows, one per component: `components`' top groups. */
export function partsOf(group: StrokeGroup): StrokeGroup[] {
  return components(group).parts;
}

/**
 * The group as the components it's built from: split components joined (`joinParts`), then every group with no name
 * and no strokes of its own replaced by the parts inside it, which take its position when they have none. 学's
 * nameless top is ⺍ and 冖, both on top. A name that's no character, such as KanjiVG's `CDP-8BC4`, counts as none.
 */
export function components(group: StrokeGroup): StrokeGroup {
  return unwrap(joinParts(group));
}

/** True when an element names a character: one code point. */
export function isCharacter(element: string | undefined): element is string {
  return element !== undefined && [...element].length === 1;
}

function unwrap(group: StrokeGroup): StrokeGroup {
  const parts = group.parts.flatMap((part): StrokeGroup[] => {
    const inner = unwrap(part);
    if (isCharacter(inner.element)) return [inner];
    const nameless = { ...inner };
    delete nameless.element;
    if (inner.strokes.length > 0 || inner.parts.length === 0) return [nameless];
    return inner.parts.map((p) => (p.position !== undefined || inner.position === undefined ? p : { ...p, position: inner.position }));
  });
  return { ...group, parts };
}

// A piece of a split component, found under the group being joined: the groups between, outermost first.
interface Piece {
  group: StrokeGroup;
  path: StrokeGroup[];
}

/**
 * The pieces of split components under `group`, in KanjiVG's order, with the pieces inside them: 亙's second 互 holds
 * the second piece of its 彑.
 */
function piecesUnder(group: StrokeGroup, path: StrokeGroup[] = []): Piece[] {
  return group.parts.flatMap((part) => [
    ...(part.part !== undefined && part.element !== undefined ? [{ group: part, path }] : []),
    ...piecesUnder(part, [...path, part]),
  ]);
}

/**
 * The pieces grouped into components: by element, a new one when a piece's number repeats. A piece inside a piece of
 * the same element is another component: 巨's outer 匚 holds the pieces of an inner one.
 */
function componentsOf(pieces: Piece[]): Piece[][] {
  const open = new Map<string, Piece[]>();
  const all: Piece[][] = [];
  for (const piece of pieces) {
    const depth = piece.path.filter((g) => g.part !== undefined && g.element === piece.group.element).length;
    const element = `${depth} ${piece.group.element!}`;
    let component = open.get(element);
    if (!component || component.some((p) => p.group.part === piece.group.part)) {
      component = [];
      open.set(element, component);
      all.push(component);
    }
    component.push(piece);
  }
  return all;
}

/**
 * The group with each component KanjiVG numbers with `part` joined into one, wherever its pieces sit, at every depth.
 * The component takes the place of its first piece, after what's left of the group that held it, and holds every
 * piece's strokes and parts: 準 is 氵 and 隼, and 隼 is 隹 and 十. A piece moves out of groups with no name, and a
 * nameless group a piece left is replaced by what's left in it. A piece inside a named group is copied out and stays
 * there too, since the named group writes it: 主's 亠 is the dot and the top stroke of its 王. Where the join moved
 * parts, a part with no position gets the side it's drawn on, when the others sit on sides too.
 */
export function joinParts(group: StrokeGroup): StrokeGroup {
  // A component whose pieces all sit inside one part is joined when that part is.
  const joined = componentsOf(piecesUnder(group)).filter(
    (pieces) => pieces.some((p) => p.path.length === 0) || new Set(pieces.map((p) => p.path[0])).size > 1,
  );
  if (joined.length === 0) return { ...group, parts: group.parts.map(joinParts) };

  const moved = new Set<StrokeGroup>();
  const emptied = new Set<StrokeGroup>();
  const after = new Map<StrokeGroup, StrokeGroup[]>();
  for (const pieces of joined) {
    for (const { group: piece, path } of pieces) {
      if (path.some((g) => g.element !== undefined)) continue;
      moved.add(piece);
      for (const g of path) emptied.add(g);
    }
    const [first] = pieces;
    const anchor = first!.path[0] ?? first!.group;
    const positions = new Set(pieces.map((p) => p.group.position));
    const { element, original, radical } = first!.group;
    const whole: StrokeGroup = {
      ...(element !== undefined && { element }),
      ...(original !== undefined && { original }),
      ...(positions.size === 1 && first!.group.position !== undefined && { position: first!.group.position }),
      ...((radical || pieces.some((p) => p.group.radical)) && { radical: true }),
      strokes: pieces.flatMap((p) => p.group.strokes),
      parts: pieces.flatMap((p) => p.group.parts),
    };
    after.set(anchor, [...(after.get(anchor) ?? []), whole]);
  }

  // What a part becomes once the moved pieces are out of it.
  const rest = (part: StrokeGroup): StrokeGroup[] => {
    if (moved.has(part)) return [];
    if (!emptied.has(part)) return [part];
    const parts = part.parts.flatMap(rest);
    return part.strokes.length === 0 ? parts : [{ ...part, parts }];
  };
  const parts = group.parts.flatMap((part) => [...rest(part), ...(after.get(part) ?? [])]).map(joinParts);
  // A side is a guess only beside parts that sit on sides: 衡's 𩵋 sits inside 行, which encloses it.
  const sided = parts.length > 1 && parts.every((p) => p.position === undefined || p.position in sides);
  const all = strokesOf(group);
  return { ...group, parts: sided ? parts.map((part) => (part.position !== undefined ? part : { ...part, position: sideOf(part, all) })) : parts };
}

const sides = { left: true, right: true, top: true, bottom: true };

/** The side of the character a part is drawn on: from the middle of its strokes to the middle of the others'. */
function sideOf(part: StrokeGroup, all: string[]): string {
  const own = new Set(strokesOf(part));
  const [px, py] = centre(all.filter((d) => own.has(d)));
  const [ox, oy] = centre(all.filter((d) => !own.has(d)));
  const dx = px - ox;
  const dy = py - oy;
  return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "top" : "bottom";
}

/** The mean of the paths' points: the start of each and the end of each curve. */
function centre(paths: string[]): [number, number] {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const d of paths) {
    for (const [px, py] of points(d)) {
      x += px;
      y += py;
      n++;
    }
  }
  return n === 0 ? [54.5, 54.5] : [x / n, y / n];
}

/** A path's points: each move and each curve's end. KanjiVG writes `M`, `C` and `S`, each also relative. */
export function points(d: string): [number, number][] {
  const out: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (const [, command, args] of d.matchAll(/([MmCcSs])([^MmCcSs]*)/g)) {
    const n = (args!.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? []).map(Number);
    // Arguments per segment: the segment's end is its last pair.
    const size = { m: 2, c: 6, s: 4 }[command!.toLowerCase() as "m" | "c" | "s"];
    const relative = command === command!.toLowerCase();
    for (let i = 0; i + size <= n.length; i += size) {
      const ex = n[i + size - 2]!;
      const ey = n[i + size - 1]!;
      x = relative ? x + ex : ex;
      y = relative ? y + ey : ey;
      out.push([x, y]);
    }
  }
  return out;
}

/** What the dataset holds for a part's text: its first English meaning, and whether any word is written with it. */
export interface PartFacts {
  meaning?: string;
  written: boolean;
}

/** The named parts a character shows, other than the character itself. */
export function namedParts(group: StrokeGroup): (StrokeGroup & { element: string })[] {
  return partsOf(group).filter((p): p is StrokeGroup & { element: string } => isCharacter(p.element) && p.element !== group.element);
}

/** The texts whose facts `linkParts` reads: each named part and the character it's a form of. */
export function partTexts(group: StrokeGroup): string[] {
  return [...new Set(namedParts(group).flatMap((p) => [p.element, ...(p.original === undefined ? [] : [p.original])]))];
}

/**
 * The parts that have a page, once each, with the page and meaning each leads to. A part leads to its own page when a
 * word is written with it and it has a meaning. Otherwise, when KanjiVG names the character it's a form of and that
 * has a page, it leads there and takes that meaning: 氵's page has KANJIDIC2's radical glosses and no words, and 水 has
 * its words. `facts` holds the texts that have a page.
 */
export function linkParts(group: StrokeGroup, facts: Map<string, PartFacts>): CharacterPart[] {
  const seen = new Set<string>();
  return namedParts(group).flatMap((part): CharacterPart[] => {
    if (seen.has(part.element)) return [];
    seen.add(part.element);
    const own = facts.get(part.element);
    // 老's 耂 is a form of 老 itself: no link back to the page it's on.
    const original = part.original === undefined || part.original === group.element ? undefined : facts.get(part.original);
    const page = (own?.meaning === undefined || !own.written) && original ? part.original : undefined;
    const meaning = (page === undefined ? own : original)?.meaning;
    if (!own && page === undefined) return [];
    return [{ text: part.element, ...(page === undefined ? {} : { page }), ...(meaning === undefined ? {} : { meaning }) }];
  });
}

/** The ways a character's shown parts can misstate what it's built from. `server/part-faults.ts` lists them. */
export const faultKinds = {
  split: "a component KanjiVG numbers with `part` that no shown part holds whole",
  repeated: "a component with pieces in two shown parts that share no stroke",
  shared: "a stroke two shown parts both draw, as 主's 亠 and 王 share 王's top",
  nameless: "a shown part with no name",
  nameless_empty: "a shown part with no name and no strokes of its own, which could show its parts instead",
  private: "a shown part named by a name that's no character, such as `CDP-8BC4`",
  unlinked: "a named shown part with no page",
  variant: "a variant form no word uses, or with no meaning, that doesn't lead to its base character's page and meaning",
  meaningless: "a linked shown part with no meaning",
} as const;
export type FaultKind = keyof typeof faultKinds;

/** The kinds a rule fixes: a check fails when one turns up. The others stay, and are counted. */
export const fixedKinds: FaultKind[] = ["split", "repeated", "nameless_empty", "private", "variant"];

/** One fault of a character's shown parts, with the part's text when it has one. */
export interface PartFault {
  kind: FaultKind;
  part?: string;
}

/**
 * The faults of `shown`, the parts a character's page shows, and `links`, the pages they lead to, against `group`,
 * the strokes as KanjiVG groups them. `facts` holds the texts that have a page.
 */
export function partFaults(group: StrokeGroup, shown: StrokeGroup[], links: CharacterPart[], facts: Map<string, PartFacts>): PartFault[] {
  const faults: PartFault[] = [];
  const strokes = shown.map((p) => new Set(strokesOf(p)));
  for (const pieces of componentsOf(piecesUnder(group))) {
    const element = pieces[0]!.group.element;
    // A component with a name that's no character, as 武's `CDP-8CB8`, is shown as the parts inside it.
    if (!isCharacter(element)) continue;
    const whole = pieces.flatMap((p) => strokesOf(p.group));
    if (!strokes.some((s) => whole.every((d) => s.has(d)))) faults.push({ kind: "split", part: element });
    const holders = strokes.flatMap((s, i) => (pieces.some((p) => strokesOf(p.group).some((d) => s.has(d))) ? [i] : []));
    const overlap = holders.some((i) => holders.some((j) => j > i && [...strokes[i]!].some((d) => strokes[j]!.has(d))));
    if (holders.length > 1 && !overlap) faults.push({ kind: "repeated", part: element });
  }
  for (const [i, a] of strokes.entries()) {
    if (strokes.some((b, j) => j > i && [...a].some((d) => b.has(d)))) faults.push({ kind: "shared", ...(shown[i]!.element && { part: shown[i]!.element }) });
  }
  for (const part of shown) {
    if (part.element === undefined) {
      faults.push({ kind: part.strokes.length === 0 && part.parts.length > 0 ? "nameless_empty" : "nameless" });
      continue;
    }
    if (!isCharacter(part.element)) {
      faults.push({ kind: "private", part: part.element });
      continue;
    }
    if (part.element === group.element) continue;
    const link = links.find((l) => l.text === part.element);
    if (!link) faults.push({ kind: "unlinked", part: part.element });
    else if (link.meaning === undefined) faults.push({ kind: "meaningless", part: part.element });
    // The page a variant form leads to, by `linkParts`' rule: the base's, unless words are written with the form and it
    // has a meaning. It shows the meaning that page has.
    const own = facts.get(part.element);
    const base = part.original === undefined || part.original === group.element ? undefined : facts.get(part.original);
    if (base && (own?.meaning === undefined || !own.written)) {
      if (link?.page !== part.original || link?.meaning !== base.meaning) faults.push({ kind: "variant", part: part.element });
    }
  }
  return faults;
}
