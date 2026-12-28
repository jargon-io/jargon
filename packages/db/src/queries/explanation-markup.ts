// Parse links and sentence marks in stored grammar explanations.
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
export interface Fault {
  /** The paragraph it's in, from 0, or -1 for the record. */
  block: number;
  message: string;
}

const kinds = new Set<NodeKind>(["word", "char", "grammar", "sentence", "topic", "explanation"]);
const sourced = /^[a-z0-9-]+\/[^\s/()]+$/;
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

/** Every link in some inlines, emphasis included. */
export function linksOf(inlines: Inline[]): Link[] {
  return inlines.flatMap((i) => (i.type === "link" ? [i] : i.type === "strong" ? linksOf(i.children) : []));
}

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
