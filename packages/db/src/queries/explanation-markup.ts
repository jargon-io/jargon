// Jargon's explanation markup: a body is a few short paragraphs of prose with every node inline. A link
// with no label sets its node as Jargon draws it, `[](sentence:tatoeba/189671 mark=grammar:grammar-tags/ga)`, and a
// link with a label is a plain link. Kanji in prose sit in a ruby, `{漢字|かんじ}`. This module parses a body and checks
// it against a resolver: the dataset in the build, a grammar point's resolved nodes on the server, fixtures in a story.
// It holds no dependency, so the web app's client imports it too.

export type NodeKind = "word" | "char" | "grammar" | "sentence" | "topic" | "explanation";
export type Target = { kind: NodeKind; ref: string } | { slot: string };
export type Address = { kind: NodeKind; ref: string };

export type Inline =
  | { type: "text"; text: string }
  | { type: "ruby"; base: string; reading: string }
  /**
   * `mark` sets a sentence's tokens of a word, grammar point or character in a mark. `outline` tags the tokens of up to
   * four words and grammar points, together or apart: they're marked, and the sentence's outline rows for them show
   * beneath it.
   */
  | { type: "link"; label: Inline[]; target: Target; mark?: Target; outline?: Target[] }
  | { type: "strong"; children: Inline[] };

export type Link = Extract<Inline, { type: "link" }>;
export type Paragraph = Inline[];

/** A place in the body another node can fill: its default, the asked node or one drawn from it, or any node that fits on reuse. */
export interface Slot {
  name: string;
  default: string;
  kind: "word" | "char" | "grammar" | "sentence";
  /** A node the filler must hold: a sentence that links the word or matches the grammar point, a word written with the character. */
  contains?: string;
}

/** What a body is checked as: the body, and for a reader's question the node it was asked on and its slots. */
export interface MarkupRecord {
  body: string;
  /** The node a reader asked on. A body with one puts it in a slot; a grammar point's own explanation has none. */
  asked?: string;
  slots?: Slot[];
}

/** What a check asks of the data: whether a node exists, and whether a node holds another. */
export interface MarkupResolver {
  /** Whether the node at an address exists: `word:jmdict/1171900`, `sentence:tatoeba/189671`, `char:雨`. */
  resolves(address: string): boolean;
  /** Whether a sentence uses a word, matches a grammar point or holds a character, or a word is written with one. */
  holds(node: string, inner: string): boolean;
}

export interface Fault {
  /** The paragraph it's in, from 0, or -1 for the record. */
  block: number;
  message: string;
}

const kinds = new Set<NodeKind>(["word", "char", "grammar", "sentence", "topic", "explanation"]);
const sourced = /^[a-z0-9-]+\/[^\s/()]+$/;
const han = /\p{Script=Han}/u;
const kana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
/** Prose words, not counting the sentences set inline or their outlines; sentences set inline; paragraphs; nodes an outline tags; sentences outlined. */
export const markupLimits = { words: 90, sentences: 4, paragraphs: 4, outlineNodes: 4, outlined: 2 };

export const addressOf = (t: Address) => `${t.kind}:${t.ref}`;

/** `word:jmdict/1171900`, `char:雨`, `$example`. */
export function parseTarget(text: string): Target | string {
  const slot = /^\$([a-z][a-z0-9-]*)$/.exec(text);
  if (slot) return { slot: slot[1]! };
  const m = /^([a-z]+):(.+)$/.exec(text);
  if (!m || !kinds.has(m[1] as NodeKind)) return `"${text}" is not a node or a slot`;
  const kind = m[1] as NodeKind;
  const ref = m[2]!;
  if (kind === "char" ? [...ref].length !== 1 : kind === "topic" || kind === "explanation" ? !/^[a-z0-9-]+$/.test(ref) : !sourced.test(ref))
    return `"${text}" is not a ${kind}'s address`;
  return { kind, ref };
}

/** A link's parenthesis: a target, and for a sentence a `mark=` target or an `outline=` list of targets after a space. */
function parseLinkTarget(text: string, faults: string[]): { target: Target; mark?: Target; outline?: Target[] } | undefined {
  const [first = "", ...rest] = text.trim().split(/\s+/);
  const target = parseTarget(first);
  if (typeof target === "string") return void faults.push(target);
  if (rest.length === 0) return { target };
  const m = rest.length === 1 ? /^(mark|outline)=(.+)$/.exec(rest[0]!) : null;
  if (!m) return void faults.push(`"${text}" is not a node with a mark or an outline`);
  const parsed = m[2]!.split(",").map(parseTarget);
  const bad = parsed.find((t) => typeof t === "string");
  if (bad) return void faults.push(bad as string);
  if (m[1] === "mark") {
    if (parsed.length > 1) return void faults.push(`"${text}" marks more than one node: an outline tags several`);
    return { target, mark: parsed[0] as Target };
  }
  return { target, outline: parsed as Target[] };
}

/** One paragraph into its inlines. Brackets, braces and stars that open nothing are faults, as is HTML. */
function parseInlines(text: string, faults: string[], inStrong = false, inLink = false): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ type: "text", text: buf });
    buf = "";
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === "<" || c === "`" || c === "]" || c === "}" || c === "|") {
      faults.push(`"${c}" is not markup here`);
      i++;
    } else if (c === "*" && text[i + 1] === "*") {
      if (inStrong || inLink) {
        faults.push("emphasis nests");
        i += 2;
        continue;
      }
      const end = text.indexOf("**", i + 2);
      if (end < 0) {
        faults.push("emphasis isn't closed");
        i += 2;
        continue;
      }
      flush();
      out.push({ type: "strong", children: parseInlines(text.slice(i + 2, end), faults, true, inLink) });
      i = end + 2;
    } else if (c === "[") {
      if (inLink) {
        faults.push("a link inside a link");
        i++;
        continue;
      }
      const close = text.indexOf("](", i);
      const end = close < 0 ? -1 : text.indexOf(")", close);
      if (close < 0 || end < 0) {
        faults.push(`a link isn't closed: "${text.slice(i, i + 20)}"`);
        i++;
        continue;
      }
      const parsed = parseLinkTarget(text.slice(close + 2, end), faults);
      if (parsed) {
        flush();
        out.push({ type: "link", label: parseInlines(text.slice(i + 1, close), faults, inStrong, true), ...parsed });
      }
      i = end + 1;
    } else if (c === "{") {
      const end = text.indexOf("}", i);
      const bar = text.indexOf("|", i);
      if (end < 0 || bar < 0 || bar > end) {
        faults.push(`a reading isn't closed: "${text.slice(i, i + 20)}"`);
        i++;
        continue;
      }
      flush();
      out.push({ type: "ruby", base: text.slice(i + 1, bar), reading: text.slice(bar + 1, end) });
      i = end + 1;
    } else {
      buf += c;
      i++;
    }
  }
  flush();
  return out;
}

/** A body into its paragraphs, split by blank lines. Prose only: a list, a heading, a table or a block directive is a fault. */
export function parseMarkup(body: string): { paragraphs: Paragraph[]; faults: Fault[] } {
  const paragraphs: Paragraph[] = [];
  const faults: Fault[] = [];
  for (const chunk of body.trim().split(/\n\s*\n/)) {
    if (chunk.trim() === "") continue;
    const lines = chunk.split("\n").map((l) => l.trim());
    const found: string[] = [];
    if (lines.some((l) => /^([-*+] |\d+\. |#|::|>|\|)/.test(l))) found.push("a list, a heading, a table or a block: a body is prose, with its nodes inline");
    paragraphs.push(parseInlines(lines.join(" "), found));
    for (const message of found) faults.push({ block: paragraphs.length - 1, message });
  }
  return { paragraphs, faults };
}

/** A target with its slot filled: the bound node, or the slot's default when nothing is bound. */
export function bindTarget(t: Target, slots: readonly Slot[] = [], bindings: Record<string, string> = {}): Address | undefined {
  if (!("slot" in t)) return t;
  const slot = slots.find((s) => s.name === t.slot);
  if (!slot) return undefined;
  const filled = parseTarget(bindings[t.slot] ?? slot.default);
  return typeof filled === "string" || "slot" in filled ? undefined : filled;
}

/** Whether a node can fill a slot: its kind, and the node the slot says it must hold. */
export function fitsSlot(slot: Slot, node: string, resolver: MarkupResolver): boolean {
  const t = parseTarget(node);
  if (typeof t === "string" || "slot" in t || t.kind !== slot.kind || !resolver.resolves(node)) return false;
  return !slot.contains || resolver.holds(node, slot.contains);
}

/** Every link in some inlines, emphasis included. */
export function linksOf(inlines: Inline[]): Link[] {
  return inlines.flatMap((i) => (i.type === "link" ? [i] : i.type === "strong" ? linksOf(i.children) : []));
}

/** The text a reader sees, joined: what a URL check reads across emphasis and links. */
const flat = (inlines: Inline[]): string =>
  inlines.map((i) => (i.type === "text" ? i.text : i.type === "ruby" ? i.base : i.type === "link" ? flat(i.label) : flat(i.children))).join("");

/** Prose words: a node set inline counts as none. */
const words = (inlines: Inline[]): string[] =>
  inlines.flatMap((i) => (i.type === "text" ? i.text.split(/\s+/).filter(Boolean) : i.type === "ruby" ? [i.base] : i.type === "link" ? words(i.label) : words(i.children)));

/** The prose words of a body. */
export const proseWords = (paragraphs: Paragraph[]) => paragraphs.flatMap(words).length;

/** Whether a link sets a sentence inline: a sentence target with no label of its own. */
export const setsSentence = (link: Link, slots: readonly Slot[] = [], bindings: Record<string, string> = {}) =>
  link.label.length === 0 && bindTarget(link.target, slots, bindings)?.kind === "sentence";

/**
 * Whether a paragraph is sentences set inline and nothing else: a block of examples, each on a line of its own with
 * room under it for its outline's rows.
 */
export const sentencesAlone = (paragraph: Paragraph, slots: readonly Slot[] = [], bindings: Record<string, string> = {}) =>
  paragraph.some((i) => i.type === "link") && paragraph.every((i) => (i.type === "text" ? i.text.trim() === "" : i.type === "link" && setsSentence(i, slots, bindings)));

/**
 * Whether a word lies inside a mark: one of its uses is spelled by marked tokens alone. The outline of a marked
 * sentence shows its row under the marked node's, and the word's page lists the explanation back.
 */
export const runWithin = (runs: readonly { position: number; length: number }[], marked: readonly number[]) =>
  runs.some((r) => Array.from({ length: r.length }, (_, k) => r.position + k).every((p) => marked.includes(p)));

/** Every node a body names, marks included, with its slots filled: what its page links, and each node's page lists back. */
export function citedNodes(paragraphs: Paragraph[], slots: readonly Slot[] = [], bindings: Record<string, string> = {}): string[] {
  const out = new Set<string>();
  for (const link of paragraphs.flatMap(linksOf))
    for (const t of [link.target, link.mark, ...(link.outline ?? [])]) {
      const bound = t && bindTarget(t, slots, bindings);
      if (bound) out.add(addressOf(bound));
    }
  return [...out];
}

/**
 * Every sentence a body sets inline, with the node it marks there and the nodes it outlines: what a page resolves to
 * draw it. `block` says it stands in a paragraph of sentences alone, where a marked sentence shows its mark's outline.
 */
export function setSentences(
  paragraphs: Paragraph[],
  slots: readonly Slot[] = [],
  bindings: Record<string, string> = {},
): { sentence: string; mark?: string; outline?: string[]; block: boolean }[] {
  return paragraphs.flatMap((p) => {
    const block = sentencesAlone(p, slots, bindings);
    return linksOf(p).flatMap((l) => {
      const t = bindTarget(l.target, slots, bindings);
      if (!t || t.kind !== "sentence" || l.label.length > 0) return [];
      const mark = l.mark && bindTarget(l.mark, slots, bindings);
      const outline = (l.outline ?? []).flatMap((o) => {
        const bound = bindTarget(o, slots, bindings);
        return bound ? [addressOf(bound)] : [];
      });
      return [{ sentence: addressOf(t), ...(mark ? { mark: addressOf(mark) } : {}), ...(l.outline ? { outline } : {}), block }];
    });
  });
}

/**
 * Every fault of a body with its slots filled: a node that doesn't resolve, a slot the record doesn't declare or a node
 * that doesn't fit it, a mark the sentence doesn't hold, a kanji with no reading, a body that doesn't lead with its
 * examples, a body past its limits. `offered` holds the nodes a prompt offered: a body names no other.
 */
export function checkMarkup(
  record: MarkupRecord,
  resolver: MarkupResolver,
  options: { bindings?: Record<string, string>; offered?: ReadonlySet<string> } = {},
): { paragraphs: Paragraph[]; faults: Fault[] } {
  const { bindings = {}, offered } = options;
  const slots = record.slots ?? [];
  const { paragraphs, faults } = parseMarkup(record.body);
  const fault = (block: number, message: string) => faults.push({ block, message });
  const bind = (t: Target) => bindTarget(t, slots, bindings);
  const all = paragraphs.flatMap(linksOf);
  if (record.asked !== undefined) {
    const asked = record.asked;
    // The asked node takes a slot, so the body can serve another node: the slot's default is the asked node, or a
    // character of the asked word.
    const drawn = (d: string) => d === asked || (d.startsWith("char:") && asked.startsWith("word:") && resolver.holds(asked, d));
    const used = new Set(all.flatMap((l) => [l.target, l.mark, ...(l.outline ?? [])]).flatMap((t) => (t && "slot" in t ? [t.slot] : [])));
    if (!slots.some((slot) => drawn(slot.default) && used.has(slot.name))) fault(-1, `no slot in the body takes the asked node ${asked}`);
    // A slot's default and `contains` are the model's too: they name only offered nodes, or the asked node.
    for (const slot of slots)
      for (const key of [slot.default, slot.contains ?? ""]) if (offered && key && !drawn(key) && !offered.has(key)) fault(-1, `${key} wasn't offered to link`);
    if (!resolver.resolves(asked)) fault(-1, `the asked node ${asked} doesn't resolve`);
  }
  for (const slot of slots) {
    const filler = bindings[slot.name] ?? slot.default;
    if (!fitsSlot(slot, filler, resolver)) fault(-1, `${filler} doesn't fit $${slot.name}`);
  }

  const concrete = (b: number, t: Target, want?: NodeKind[]) => {
    const bound = bind(t);
    if (!bound) {
      fault(b, `$${"slot" in t ? t.slot : ""} is not a slot of this explanation`);
      return undefined;
    }
    const key = addressOf(bound);
    if (offered && !("slot" in t) && !offered.has(key)) fault(b, `${key} wasn't offered to link`);
    if (want && !want.includes(bound.kind)) fault(b, `${key} is not a ${want.join(" or ")}`);
    else if (!resolver.resolves(key)) fault(b, `${key} doesn't resolve`);
    else return bound;
    return undefined;
  };

  const inlineFaults = (b: number, inlines: Inline[], label?: Address) => {
    for (const i of inlines) {
      // Kanji sit in a ruby. The one exception is a link to a character labelled with the character itself.
      if (i.type === "text" && han.test(i.text) && !(label?.kind === "char" && i.text === label.ref)) {
        fault(b, label?.kind === "word" ? `"${i.text}" in a word's label: give its reading in a ruby, or leave the label empty` : `"${i.text}" has a kanji with no reading`);
      }
      if (i.type === "text" && label?.kind === "char" && i.text !== label.ref) fault(b, `"${i.text}" isn't the character ${label.ref}`);
      if (i.type === "ruby") {
        if (!/^\p{Script=Han}+$/u.test(i.base)) fault(b, `"${i.base}" is not kanji alone`);
        if (!kana.test(i.reading)) fault(b, `"${i.reading}" is not a reading in kana`);
      }
      if (i.type === "strong") inlineFaults(b, i.children, label);
      if (i.type === "link") {
        const bound = concrete(b, i.target);
        if (bound) inlineFaults(b, i.label, bound);
        if (i.mark) {
          const mark = concrete(b, i.mark, ["word", "char", "grammar"]);
          if (bound && bound.kind !== "sentence") fault(b, `a mark on ${addressOf(bound)}: only a sentence takes one`);
          else if (i.label.length > 0) fault(b, `a mark on a labelled link to ${bound ? addressOf(bound) : "a sentence"}: only a sentence set inline shows one`);
          else if (bound && mark && !resolver.holds(addressOf(bound), addressOf(mark))) fault(b, `${addressOf(bound)} doesn't hold ${addressOf(mark)}`);
        }
        if (i.outline) {
          // An outline names its tokens by the words and grammar points that cover them, which the sentence must hold.
          if (bound && bound.kind !== "sentence") fault(b, `an outline on ${addressOf(bound)}: only a sentence takes one`);
          else if (i.label.length > 0) fault(b, `an outline on a labelled link to ${bound ? addressOf(bound) : "a sentence"}: only a sentence set inline shows one`);
          if (i.outline.length > markupLimits.outlineNodes) fault(b, `an outline of ${i.outline.length} nodes, past ${markupLimits.outlineNodes}`);
          for (const o of i.outline) {
            const node = concrete(b, o, ["word", "grammar"]);
            if (bound && bound.kind === "sentence" && node && !resolver.holds(addressOf(bound), addressOf(node))) fault(b, `${addressOf(bound)} doesn't hold ${addressOf(node)}`);
          }
        }
      }
    }
  };

  paragraphs.forEach((p, b) => {
    inlineFaults(b, p);
    // An outline draws rows beneath its sentence, so the sentence stands in a paragraph of sentences alone.
    if (!sentencesAlone(p, slots, bindings) && linksOf(p).some((l) => l.outline)) fault(b, "a sentence with an outline stands in a paragraph of sentences alone");
    if (/https?:|www\./i.test(flat(p))) fault(b, `"${flat(p)}" holds a URL`);
  });

  // The body leads with what it explains: its first paragraph shows an example (a sentence set inline, or a word shown
  // by its headword or a ruby), and a body that names a grammar point names one in its first two paragraphs.
  const shows = (l: Link) => {
    const t = bind(l.target);
    if (t?.kind === "sentence") return setsSentence(l, slots, bindings);
    if (t?.kind !== "word") return true;
    return l.label.length === 0 || l.label.some((i) => i.type === "ruby");
  };
  const kindsIn = (p: Paragraph | undefined) => new Set((p ? linksOf(p) : []).filter(shows).map((l) => bind(l.target)?.kind));
  const lead = kindsIn(paragraphs[0]);
  if (paragraphs.length > 0 && !lead.has("sentence") && !lead.has("word")) fault(0, "the first paragraph shows no example: a sentence set inline or a word");
  const named = (kind: NodeKind) => all.some((l) => bind(l.target)?.kind === kind);
  if (named("grammar") && !lead.has("grammar") && !kindsIn(paragraphs[1]).has("grammar")) fault(-1, "the grammar point comes after the second paragraph");

  const count = proseWords(paragraphs);
  const set = all.filter((l) => setsSentence(l, slots, bindings)).length;
  if (count === 0 && all.length === 0) fault(-1, "the body is empty");
  if (count > markupLimits.words) fault(-1, `the prose runs ${count} words, past ${markupLimits.words}`);
  if (set > markupLimits.sentences) fault(-1, `${set} sentences set inline, past ${markupLimits.sentences}`);
  if (paragraphs.length > markupLimits.paragraphs) fault(-1, `${paragraphs.length} paragraphs, past ${markupLimits.paragraphs}`);
  const outlined = all.filter((l) => l.outline).length;
  if (outlined > markupLimits.outlined) fault(-1, `${outlined} sentences outlined, past ${markupLimits.outlined}`);
  return { paragraphs, faults };
}
