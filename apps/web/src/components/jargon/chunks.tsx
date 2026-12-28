// A sentence set chunk by chunk in columns, so a block can put a line of its own under or over each chunk: a thread's
// number or a step's grammar point. The chunks are the ones a list's sentence sets, in the same colours and with
// the same furigana and marks (`SentenceChunk`).
import type { ReactNode } from "react";
import type { SentenceGrammarUse, SentenceToken, SentenceWordUse } from "../../api.ts";
import { cn } from "../../lib/utils.ts";
import { furiganaLines, sentenceRuns } from "./furigana.tsx";
import { roleClasses, type Role } from "./roles.tsx";
import { ChunkInSentence, sentenceChunks, tokenRole, type Chunk } from "./sentence.tsx";

/** A sentence's tokens and where its words and grammar points are: all a set of chunks needs. */
export interface ChunkedSentence {
  tokens: SentenceToken[];
  words: SentenceWordUse[];
  grammar: SentenceGrammarUse[];
  language: string;
}

export type SentenceChunkOf = Chunk<SentenceWordUse, SentenceGrammarUse>;

/** The role a chunk is set in: its first token's. */
export const chunkRole = (chunk: SentenceChunkOf, grammar: SentenceGrammarUse[], lang: string): Role => tokenRole(chunk.start, chunk, grammar, lang);

/** A role's text colour, for a line under a chunk that belongs to it. */
export const roleText = (role: Role) => roleClasses[role];

/**
 * A sentence as columns, each chunk set as a list sets it. `below` and `above` take inline content.
 * An empty slot reserves one line. Taller content above a chunk pushes that chunk down.
 * `marked` marks tokens by position, as a list marks the page's word.
 */
export function ChunkColumns({
  sentence,
  marked = [],
  below,
  above,
  size = "md",
  className,
}: {
  sentence: ChunkedSentence;
  marked?: number[];
  below?: (chunk: SentenceChunkOf, role: Role) => ReactNode;
  above?: (chunk: SentenceChunkOf, role: Role) => ReactNode;
  size?: "md" | "lg";
  className?: string;
}) {
  const { tokens, words, grammar, language: lang } = sentence;
  const runs = sentenceRuns(tokens, {});
  const marks = tokens.map((_, i) => marked.includes(i));
  return (
    <span lang={lang} className={cn("inline-flex flex-wrap items-start break-keep", size === "md" ? "text-lg" : "text-4xl", className)} style={furiganaLines()}>
      {sentenceChunks(tokens, words, grammar).map((chunk) => {
        const role = chunkRole(chunk, grammar, lang);
        return (
          <span key={chunk.start} className="inline-flex flex-col items-center">
            {above && <span className="flex min-h-5 items-end text-xs">{above(chunk, role)}</span>}
            <span>
              <ChunkInSentence chunk={chunk} grammar={grammar} runs={runs} lang={lang} size={size} marks={marks} />
            </span>
            {below && <span className="flex min-h-5 flex-col items-center text-xs">{below(chunk, role)}</span>}
          </span>
        );
      })}
    </span>
  );
}
