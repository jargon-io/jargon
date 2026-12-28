import type { Character } from "@jargon/db";
import { ExplodedGlyph, PartMap, StrokeOrder } from "../components/jargon/anatomy.tsx";
import { FactList } from "../components/jargon/facts.tsx";
import { RelatedList } from "../components/jargon/related-list.tsx";
import { CharacterGrid, FrequencyPanel } from "../components/jargon/summary.tsx";
import { NodeLayout, WellSection } from "../components/jargon/well.tsx";
import { Link } from "../components/ui/link.tsx";
import { characterPath, listHref } from "../links.ts";
import { listOver } from "../bounds.ts";

const readingNames: Record<string, string> = { on: "On", kun: "Kun", nanori: "Names" };
const factNames: Record<string, string> = { strokes: "Strokes", grade: "School year", joyo: "General use", "jlpt-pre2010": "JLPT (before 2010)" };
const languageNames: Record<string, string> = {
  de: "German", es: "Spanish", fr: "French", ja: "Japanese", ko: "Korean", nl: "Dutch", pt: "Portuguese", zh: "Chinese",
};

export function CharacterPage({ character, url }: { character: Character; url: URL }) {
  const { text, meanings, readings, readingTotals, facts, frequency, strokes, variants = [] } = character;
  const language = readings[0]?.language ?? meanings[0]?.language ?? "ja";
  const englishMeanings = meanings.filter((item) => item.glossLanguage === "en").map((item) => item.text);
  const others = [...new Set(meanings.map((item) => item.glossLanguage).filter((item) => item !== "en"))];
  const readingGroups = [...new Set(readings.map((item) => item.type))];
  const totalReadings = Object.values(readingTotals ?? {}).reduce((total, count) => total + count, 0);
  const cut = readings.length < totalReadings;
  const parts = Object.fromEntries((strokes?.parts ?? []).map((part) => [part.text, {
    href: characterPath(part.page ?? part.text), meaning: part.meaning,
  }]));
  const byScheme = new Map<string, Set<string>>();
  for (const fact of facts) {
    const values = byScheme.get(fact.scheme) ?? new Set<string>();
    values.add(fact.value);
    byScheme.set(fact.scheme, values);
  }
  return (
    <NodeLayout label={`About ${text}`} header={
      <h1 aria-label={text} className="flex items-center gap-5">
        <span lang={language} className="text-5xl">{text}</span>
        {englishMeanings.length > 0 && <span className="text-2xl">{englishMeanings.join("; ")}</span>}
      </h1>
    } lead={frequency && <WellSection><FrequencyPanel frequency={frequency} noun="kanji" /></WellSection>}
      well={(readings.length > 0 || facts.length > 0 || variants.length > 0 || strokes) && <>
        {strokes && (
          <WellSection label="Strokes and parts">
            <ExplodedGlyph group={strokes.group} className="w-40 self-center" />
            <PartMap group={strokes.group} parts={parts} lang={language} className="self-center" />
            {strokes.paths.length > 0 && <StrokeOrder paths={strokes.paths} />}
          </WellSection>
        )}
        {readings.length > 0 && (
          <WellSection title="Readings">
            <FactList facts={readingGroups.map((type) => ({
              label: readingNames[type] ?? type,
              value: <span lang={language}>{readings.filter((item) => item.type === type).map((item) => item.text).join("、")}</span>,
            }))} />
            {totalReadings > listOver && <Link href={listHref(url, { readings: cut ? "all" : undefined })}>
              {cut ? "Show all readings" : "Show fewer readings"}
            </Link>}
          </WellSection>
        )}
        {facts.length > 0 && (
          <WellSection title="Strokes and levels">
            <FactList facts={[...byScheme].map(([scheme, values]) => ({ label: factNames[scheme] ?? scheme, value: [...values].join(", ") }))} />
          </WellSection>
        )}
        {variants.length > 0 && <WellSection title="Other forms"><CharacterGrid characters={variants} language={language} /></WellSection>}
      </>} tail={character.list && character.list.facets.kind.all > 0 ? <RelatedList list={character.list} url={url} /> : undefined}>
      {others.length > 0 && (
        <dl aria-label="Meanings in other languages" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {others.map((code) => (
            <div key={code} className="contents">
              <dt className="text-muted-foreground">{languageNames[code] ?? code}</dt>
              <dd lang={code}>{meanings.filter((item) => item.glossLanguage === code).map((item) => item.text).join("; ")}</dd>
            </div>
          ))}
        </dl>
      )}
    </NodeLayout>
  );
}
