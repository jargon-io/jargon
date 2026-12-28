import type { GrammarExplanation, NodeList } from "@jargon/db";
import { listFrameId, ResultList } from "./list.tsx";

export function RelatedList({ list, url, explanations }: {
  list?: NodeList; url: URL; explanations?: readonly GrammarExplanation[];
}) {
  if (!list || list.facets.kind.all === 0) return null;
  return (
    <ResultList items={list.items} filter={list.filter} facets={list.facets}
      page={list.page} url={url} frame={listFrameId} explanations={explanations} empty="No items match these filters." />
  );
}
