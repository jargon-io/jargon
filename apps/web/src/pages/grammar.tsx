import type { GrammarPoint } from "@jargon/db";
import { FactList } from "../components/jargon/facts.tsx";
import { RelatedList } from "../components/jargon/related-list.tsx";
import { NodeLayout, WellSection } from "../components/jargon/well.tsx";

export function GrammarPage({ point, url }: { point: GrammarPoint; url: URL }) {
  const { pattern, summary, language, members, difficulty, list } = point;
  const schemes = new Map<string, Set<string>>();
  const levels = members.flatMap((member) => member.levels).toSorted((a, b) => a.rank - b.rank);
  for (const { scheme, level } of levels) {
    const values = schemes.get(scheme) ?? new Set<string>();
    values.add(level);
    schemes.set(scheme, values);
  }
  return (
    <NodeLayout label={`About ${pattern}`} header={
      <div className="space-y-3">
        <h1 lang={language} className="text-4xl font-medium wrap-anywhere sm:text-5xl">{pattern}</h1>
        {summary && <p className="text-xl">{summary}</p>}
      </div>
    } lead={
      <WellSection label="Difficulty">
        <FactList facts={[
          { label: "Difficulty", value: difficulty ? `Level ${difficulty.level}` : "Not rated" },
          ...[...schemes].map(([scheme, values]) => ({ label: scheme.toUpperCase(), value: [...values].join(", ") })),
        ]} />
      </WellSection>
    }>
      <RelatedList list={list} url={url} explanations={point.explanations} />
    </NodeLayout>
  );
}
