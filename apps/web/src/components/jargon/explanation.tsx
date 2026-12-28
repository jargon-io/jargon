// An explanation in Jargon's markup, drawn as prose with every node inline, set as Jargon sets it
// elsewhere: a word with its furigana, a grammar point in the grammar colour, a character with its readings, and a
// sentence annotated in the colours of its words and grammar, with its translation after it. A paragraph of sentences
// alone stacks them, one a line, and each that marks a node or tags an outline shows the outline's rows for that range
// under its line. The server resolves the nodes a body names (`ExplanationNodes`); a body with a fault,
// or a node the server didn't resolve, draws nothing. It's all HTML, with no script.
import type { ReactNode } from "react";
import { explanationMarkup } from "@jargon/db";
import { characterPath, entryPath, grammarPath, sentencePath, type ExplanationNodes, type ListedNode } from "@/api.ts";
import { Link } from "@/components/ui/link.tsx";
import { Furigana } from "./furigana.tsx";
import { roleClasses } from "./roles.tsx";
import { MachineMark } from "./rows.tsx";
import { SentenceOutline } from "./outline.tsx";
import { AnnotatedSentence, listedSentenceLink, listedTranslation } from "./sentence.tsx";

const { addressOf, bindTarget, checkMarkup, linksOf, sentencesAlone, setsSentence } = explanationMarkup;
type Address = explanationMarkup.Address;
type Inline = explanationMarkup.Inline;
type MarkupLink = explanationMarkup.Link;
type MarkupResolver = explanationMarkup.MarkupResolver;
type Paragraph = explanationMarkup.Paragraph;
type Slot = explanationMarkup.Slot;

const japanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * Where a node's page is. A grammar point is named by a source point of it, and its page is the grammar point's, by the
 * slug its resolved node carries.
 */
function pathOf(t: Address, nodes: ExplanationNodes): string {
  const [sourceId = "", ref = ""] = t.ref.split("/");
  if (t.kind === "word") return entryPath({ sourceId, ref });
  if (t.kind === "grammar") {
    const node = nodes.nodes[addressOf(t)];
    return node?.kind === "grammar" ? grammarPath(node.grammar) : "#";
  }
  if (t.kind === "sentence") return sentencePath({ sourceId, ref });
  if (t.kind === "char") return characterPath(t.ref);
  return `/${t.kind}/${t.ref}`;
}

/**
 * The resolved nodes as the markup's resolver: a node exists when the server sent it, a mark holds when it sent the
 * mark's tokens, and a word holds a character its headword is written with.
 */
export function nodesResolver(nodes: ExplanationNodes): MarkupResolver {
  return {
    resolves: (address) => Object.hasOwn(nodes.nodes, address),
    holds(node, inner) {
      const word = nodes.nodes[node];
      if (word?.kind === "word" && inner.startsWith("char:")) return word.word.headword.includes(inner.slice("char:".length));
      return Object.hasOwn(nodes.marks, `${node} ${inner}`);
    },
  };
}

interface Context {
  nodes: ExplanationNodes;
  slots: readonly Slot[];
  bindings: Record<string, string>;
  /** The page the explanation is on, as its path: a mark of that page's node shows no row for it, and an `outline=`'s row for it links nothing. */
  here?: string;
}

/**
 * A sentence set inline: annotated, its marked tokens in a mark, linked to its page, its translation after it in the
 * muted colour. A sentence set as a block (`stacked`) is the sentence page's sentence and outline, close-set
 * (`SentenceOutline`): its translation under it, linked to its page, then the outline, which starts at the tokens its
 * `mark=` or `outline=` marks and follows a selection in the sentence. On the marked node's own page (`here`), a
 * mark's outline leaves that node's row out.
 */
function InlineSentence({ link, ctx, stacked }: { link: MarkupLink; ctx: Context; stacked: boolean }) {
  const t = bindTarget(link.target, ctx.slots, ctx.bindings)!;
  const node = ctx.nodes.nodes[addressOf(t)];
  if (node?.kind !== "sentence") return null;
  const tagged = [link.mark, ...(link.outline ?? [])].flatMap((m) => {
    const bound = m && bindTarget(m, ctx.slots, ctx.bindings);
    return bound ? (ctx.nodes.marks[`${addressOf(t)} ${addressOf(bound)}`] ?? []) : [];
  });
  const marked = new Set(tagged);
  const s = node.sentence;
  const tokens = s.tokens.map((tk, p) => (marked.has(p) ? { ...tk, marked: true } : { ...tk, marked: false }));
  const translation = listedTranslation(s);
  // A sentence set as a block is the sentence page's sentence and outline, close-set: the tokens its tags mark are the
  // part its outline starts at, and a selection in it narrows the outline as it does on the sentence's page.
  const outline = stacked ? ctx.nodes.outlines?.[addressOf(t)] : undefined;
  if (outline) {
    // On the marked node's own page, a mark's outline leaves that node out: its row would repeat under every sentence.
    const own = !link.outline && ctx.here !== undefined;
    return (
      <SentenceOutline
        compact
        heading="div"
        includeUnmatched
        text={s.text}
        tokens={outline.tokens}
        words={outline.words}
        grammar={outline.grammar}
        lang={s.language}
        {...(tagged.length > 0 && { visiblePositions: [...marked].sort((x, y) => x - y) })}
        {...(ctx.here !== undefined && (own ? { without: ctx.here } : { here: ctx.here }))}
      >
        {translation && (
          <span lang={translation.language} className="block text-sm text-muted-foreground">
            <a href={pathOf(t, ctx.nodes)} className="hover:text-foreground">
              {translation.text}
            </a>
            <MachineMark translation={translation} />
          </span>
        )}
      </SentenceOutline>
    );
  }
  return (
    <>
      <a href={pathOf(t, ctx.nodes)} className={listedSentenceLink}>
        <AnnotatedSentence text={s.text} tokens={tokens} words={s.words ?? []} grammar={s.grammar ?? []} lang={s.language} size="md" />
      </a>
      {translation && (
        <span lang={translation.language} className={stacked ? "block text-sm text-muted-foreground" : "text-muted-foreground"}>
          {stacked ? translation.text : ` (“${translation.text}”)`}
          {/* A translation a model made carries its mark, as a sentence's row has it. */}
          <MachineMark translation={translation} />
        </span>
      )}
    </>
  );
}

function NodeLabel({ node, t }: { node: ListedNode | undefined; t: Address }): ReactNode {
  if (node?.kind === "word") return <Furigana text={node.word.headword} reading={node.word.reading} size="inherit" />;
  if (node?.kind === "grammar") return node.grammar.pattern;
  if (node?.kind === "character") return node.character.text;
  return t.ref;
}

function Inlines({ inlines, ctx }: { inlines: Inline[]; ctx: Context }): ReactNode {
  return inlines.map((i, n) => {
    if (i.type === "text") return i.text;
    if (i.type === "ruby") return <Furigana key={n} text={i.base} reading={i.reading} size="inherit" />;
    if (i.type === "strong")
      return (
        <strong key={n} className="font-semibold">
          <Inlines inlines={i.children} ctx={ctx} />
        </strong>
      );
    if (setsSentence(i, ctx.slots, ctx.bindings)) return <InlineSentence key={n} link={i} ctx={ctx} stacked={false} />;
    const t = bindTarget(i.target, ctx.slots, ctx.bindings)!;
    const node = ctx.nodes.nodes[addressOf(t)];
    const shown = i.label.length === 0 ? undefined : i.label.map((l) => (l.type === "text" ? l.text : l.type === "ruby" ? l.base : "")).join("");
    const lang = japanese.test(shown ?? (node?.kind === "word" ? node.word.headword : node?.kind === "grammar" ? node.grammar.pattern : t.ref)) ? "ja" : undefined;
    return (
      <span key={n}>
        <Link href={pathOf(t, ctx.nodes)} lang={lang} className={t.kind === "grammar" ? roleClasses.grammar : undefined}>
          {i.label.length === 0 ? <NodeLabel node={node} t={t} /> : <Inlines inlines={i.label} ctx={ctx} />}
        </Link>
        {/* A character named alone brings its readings, on first, as its row lists them. */}
        {i.label.length === 0 && node?.kind === "character" && (
          <span lang="ja" className="text-muted-foreground">
            {" "}
            ({node.character.readings.join("、")})
          </span>
        )}
      </span>
    );
  });
}

function ParagraphView({ paragraph, ctx }: { paragraph: Paragraph; ctx: Context }) {
  // A paragraph of sentences alone, the examples a body leads with, sets them one a line, each over its translation.
  const sentences = linksOf(paragraph);
  if (sentencesAlone(paragraph, ctx.slots, ctx.bindings))
    return (
      <div className="flex flex-col gap-2">
        {sentences.map((link, n) => (
          <div key={n}>
            <InlineSentence link={link} ctx={ctx} stacked />
          </div>
        ))}
      </div>
    );
  return (
    <p className="leading-loose">
      <Inlines inlines={paragraph} ctx={ctx} />
    </p>
  );
}

/** The body checked against the nodes the server sent: its paragraphs, or its faults. */
export function checkBody(body: string, nodes: ExplanationNodes, slots: readonly Slot[] = [], bindings: Record<string, string> = {}, asked?: string) {
  return checkMarkup({ body, slots: [...slots], ...(asked ? { asked } : {}) }, nodesResolver(nodes), { bindings });
}

/**
 * An explanation's body: its paragraphs with every node inline. `slots` and `bindings` fill a reader's explanation's
 * slots with another node, as on a page it fits. `here` is the path of the page that shows it, as a grammar point's
 * own: a mark of that page's node outlines the words inside it and not the node, and an `outline=`'s row for it links nothing. A body with a fault draws nothing.
 */
export function ExplanationBody({
  body,
  nodes,
  slots = [],
  bindings = {},
  lang = "en",
  here,
}: {
  body: string;
  nodes: ExplanationNodes;
  slots?: readonly Slot[];
  bindings?: Record<string, string>;
  lang?: string;
  here?: string;
}) {
  const { paragraphs, faults } = checkBody(body, nodes, slots, bindings);
  if (faults.length > 0) return null;
  const ctx = { nodes, slots, bindings, ...(here ? { here } : {}) };
  return (
    <div lang={lang} className="flex max-w-2xl flex-col gap-3">
      {paragraphs.map((p, n) => (
        <ParagraphView key={n} paragraph={p} ctx={ctx} />
      ))}
    </div>
  );
}
