import type { SentenceDetail } from "@jargon/db";
import { FactList } from "../components/jargon/facts.tsx";
import { Recording, SentenceImage } from "../components/jargon/media.tsx";
import { RelatedList } from "../components/jargon/related-list.tsx";
import { SentenceOutline, Translations } from "../components/jargon/sentence.tsx";
import { CharacterGrid } from "../components/jargon/summary.tsx";
import { NodeLayout, WellSection } from "../components/jargon/well.tsx";

export function SentencePage({ sentence, url }: { sentence: SentenceDetail; url: URL }) {
  const { speech = [], pictures = [], difficulty, characters, language, text } = sentence;
  const hasList = sentence.list && sentence.list.facets.kind.all > 0;
  const hasWell = difficulty || speech.length > 0 || characters.length > 0;
  return (
    <NodeLayout label="About the sentence" header={
      <SentenceOutline sentence={sentence}><Translations sentence={sentence} url={url} /></SentenceOutline>
    } lead={pictures.length > 0 && (
      <WellSection label="Pictures">
        {pictures.map((picture) => (
          <SentenceImage key={picture.mediaId} picture={picture} text={text} language={language} translation={sentence.translations[0]} />
        ))}
      </WellSection>
    )} well={hasWell && <>
      {difficulty && (
        <WellSection label="Difficulty">
          <FactList facts={[
            { label: "Level", value: difficulty.level },
            { label: "Rank", value: `${difficulty.rank.toLocaleString("en")} of ${difficulty.total.toLocaleString("en")}` },
          ]} />
        </WellSection>
      )}
      {speech.length > 0 && (
        <WellSection title="Recordings">
          {speech.map((item) => <Recording key={item.mediaId} speech={item} />)}
        </WellSection>
      )}
      {characters.length > 0 && (
        <WellSection label="Characters"><CharacterGrid characters={characters} language={language} /></WellSection>
      )}
    </>} tail={hasList ? <RelatedList list={sentence.list} url={url} /> : undefined}>
      {null}
    </NodeLayout>
  );
}
