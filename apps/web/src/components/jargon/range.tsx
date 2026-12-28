// A range of a sentence and what it is: the tokens a few words or grammar points cover, marked where they fall,
// together or apart, and the sentence page's outline rows for those nodes directly under the sentence. The explanation markup's
// `outline=` tag names the nodes; this draws them.
import { useId } from "react";
import { sentencePath, type SentenceDetail } from "../../api.ts";
import { MachineMark } from "./rows.tsx";
import { SpanOutline } from "./outline.tsx";
import { AnnotatedSentence, listedSentenceLink, listedTranslation } from "./sentence.tsx";

/** The node addresses a sentence holds, `word:jmdict/1005460` or `grammar:しか-ない`, and the tokens each covers. */
export function coveredTokens(sentence: SentenceDetail, nodes: readonly string[]): number[] {
  // A word can have several records, one per sense it takes in the sentence: every one's tokens count.
  const at = (address: string) => [
    ...sentence.grammar.filter((g) => `grammar:${g.slug}` === address).flatMap((g) => g.positions),
    ...sentence.words.filter((w) => `word:${w.sourceId}/${w.ref}` === address).flatMap((w) => w.positions),
  ];
  return [...new Set(nodes.flatMap(at))].sort((a, b) => a - b);
}

/**
 * A sentence with the tokens its named nodes cover marked, one range or several, its translation, and under them the
 * outline's rows for those nodes, nested as the sentence page nests them, each a link to its node. A node the sentence
 * doesn't hold marks nothing and has no row. Static: it needs no script.
 */
export function RangeOutline({
  sentence,
  nodes,
  size = "md",
}: {
  sentence: SentenceDetail;
  nodes: readonly string[];
  size?: "md" | "lg";
}) {
  const scope = `range${useId().replace(/[^\w-]/g, "")}`;
  const marked = new Set(coveredTokens(sentence, nodes));
  const tokens = sentence.tokens.map((t, p) => ({ ...t, marked: marked.has(p) }));
  const named = new Set(nodes);
  const words = sentence.words.filter((w) => named.has(`word:${w.sourceId}/${w.ref}`));
  const grammar = sentence.grammar.filter((g) => named.has(`grammar:${g.slug}`));
  const translation = listedTranslation(sentence);
  return (
    <div className="flex flex-col gap-1">
      <a href={sentencePath(sentence)} className={listedSentenceLink}>
        <AnnotatedSentence text={sentence.text} tokens={tokens} words={sentence.words} grammar={sentence.grammar} lang={sentence.language} size={size} />
      </a>
      {translation && (
        <span lang={translation.language} className="text-sm text-muted-foreground">
          {translation.text}
          <MachineMark translation={translation} />
        </span>
      )}
      {words.length + grammar.length > 0 && (
        <div className="mt-1">
          <SpanOutline tokens={sentence.tokens} words={words} grammar={grammar} scope={scope} lang={sentence.language} />
        </div>
      )}
    </div>
  );
}
