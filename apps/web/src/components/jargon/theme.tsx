// A homepage's blocks: a theme, what search finds for a topic as a stack of its rows, and a figure.
import type { ReactNode } from "react";
import { Link } from "../ui/link.tsx";
import type { ListedNode, ResultMatch } from "../../api.ts";
import { cn } from "../../lib/utils.ts";
import { NodeRow, NodeStack, nodeKey, themeColumn } from "./rows.tsx";

/** The sense of a word search by meaning found for the topic, when it isn't the gloss the row leads with. */
function senseFound(node: ListedNode & { match?: ResultMatch }): string | undefined {
  const sense = node.match?.meaning?.sense;
  return node.kind === "word" && sense && sense !== node.word.gloss ? sense : undefined;
}

/**
 * One theme: what search finds for a topic, ranked as search ranks it, each node as its row: words, characters,
 * grammar points and sentences in one stack, a word with the sense that matched under it when that isn't its first
 * gloss. Two columns on a wide screen. Under the stack, a link to the whole search
 * with how many it found.
 */
export function ThemePanel({
  title,
  results,
  total,
  className,
}: {
  title: string;
  results: (ListedNode & { match?: ResultMatch })[];
  total: number;
  className?: string;
}) {
  if (results.length === 0) return null;
  const search = `/search?q=${encodeURIComponent(title)}`;
  return (
    <section aria-label={title} className={cn("flex flex-col gap-3 rounded-xl border bg-card p-5 text-card-foreground", className)}>
      <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
      <NodeStack label={`${title}: results`} column={themeColumn}>
        {results.map((node) => (
          <NodeRow key={nodeKey(node)} node={node}>
            {senseFound(node)}
          </NodeRow>
        ))}
      </NodeStack>
      {total > results.length && (
        <Link href={search} rel="nofollow" className="w-fit text-sm">
          {total.toLocaleString("en")} results →
        </Link>
      )}
    </section>
  );
}

/** A figure large with what it measures under it, and a chart or more under that when it has one. */
export function StatFigure({ value, label, children, className }: { value: ReactNode; label: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <figure className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-col gap-0.5">
        <span className="text-4xl font-semibold tracking-tight tabular-nums">{value}</span>
        <figcaption className="text-sm text-muted-foreground">{label}</figcaption>
      </div>
      {children}
    </figure>
  );
}
