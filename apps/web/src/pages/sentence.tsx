// The sentence page: the sentence as print sets it, with furigana and its words and grammar in colour, its best
// translation with the others under a disclosure, then the words and grammar it's rated by, linked to the sentence
// both ways, and its list: the sentences like it, the words built from its words and its own parts
// after them. A well beside holds its picture, when its source gives one, how hard it is, a player for each recording
// and its kanji: on a phone, the picture comes above the sentence, and the rest of the well after the outline, above
// the list. Its labels, where, how and when it's used, follow it by name. The footer credits it, its translations, its
// recordings, its picture and its labels at their source.
import { characterPath, type SentenceDetail } from "../api.ts";
import { paramHref } from "../bounds.ts";
import { CharacterGrid } from "../components/jargon/structure.tsx";
import { SentenceOutline } from "../components/jargon/sentence-outline.tsx";
import { PictureDialog, PictureLink } from "../components/jargon/media.tsx";
import { MachineMark, UsageBadges } from "../components/jargon/rows.tsx";
import { RatingPanel, Translations, listedTranslation } from "../components/jargon/sentence.tsx";
import { SpeechPlayer } from "../components/jargon/speech.tsx";
import { FactList } from "../components/jargon/text.tsx";
import { ListBlock, listFacets, wallHref } from "../components/jargon/wall.tsx";
import { Pager } from "../App.tsx";
import { NodeLayout, WellSection } from "../components/jargon/well.tsx";

export function SentencePage({ sentence, url }: { sentence: SentenceDetail; url: URL }) {
  const path = url.pathname + url.search;
  const lang = sentence.language;
  const readings = Object.fromEntries(sentence.characters.map((c) => [c.text, c.readings]));
  const d = sentence.difficulty;
  const speech = sentence.speech ?? [];
  // The translation the page leads with, which the outline's header carries under its sentence.
  const lead = listedTranslation(sentence);
  // A picture shows at the top of the well, and opens large over the page with the sentence as its caption: set as
  // here, with its translation and outline. Its dialog comes after the article's sentence and outline, so the two
  // outlines' marks stay apart, and the page's own sentence keeps the `h1`.
  const pictures = sentence.pictures ?? [];
  const links = pictures.map((m) => <PictureLink key={m.mediaId} picture={m} alt={sentence.text} lang={lang} />);
  const dialogs = pictures.map((m) => (
    <PictureDialog
      key={m.mediaId}
      picture={m}
      alt={sentence.text}
      lang={lang}
      caption={
        <>
          <p lang={lang} className="text-xl">{sentence.text}</p>
          {lead && <p lang={lead.language}>{lead.text}</p>}
        </>
      }
    />
  ));
  return (
    <NodeLayout
      label="About the sentence"
      lead={links.length > 0 && <WellSection label="Picture">{links}</WellSection>}
      tail={
        sentence.list && (
          <ListBlock
            list={sentence.list}
            path={path}
            facets={listFacets(sentence.list, lang)}
            context={{ lang, characterReadings: readings }}
            pager={<Pager label="List pages" page={sentence.list.page} path={wallHref(path, sentence.list.filter)} />}
          />
        )
      }
      well={
        (d || speech.length > 0 || sentence.characters.length > 0) && (
          <>
            {d && (
              <WellSection label="Difficulty">
                <RatingPanel rating={d} />
                <FactList facts={[{ label: "Rank", value: `${d.rank.toLocaleString("en")} of ${d.total.toLocaleString("en")}` }]} />
              </WellSection>
            )}
            {speech.length > 0 && (
              <WellSection label="Recordings" className="gap-5">
                {speech.map((s) => (
                  <SpeechPlayer key={s.url} speech={s} />
                ))}
              </WellSection>
            )}
            {sentence.characters.length > 0 && (
              <WellSection>
                <CharacterGrid characters={sentence.characters.map((c) => ({ text: c.text, meaning: c.meaning, rating: c.rating, href: characterPath(c.text), lang }))} />
              </WellSection>
            )}
          </>
        )
      }
    >
      <SentenceOutline sentence={sentence}>
        {/* Where, how and when the sentence is used, by name, as its row shows them. */}
        {sentence.labels && (
          <p>
            <UsageBadges labels={sentence.labels} />
          </p>
        )}
        {/* A model's translation, on its own page: marked as on its sentence's. */}
        {sentence.machine && (
          <p className="-ml-1.5">
            <MachineMark translation={sentence} />
          </p>
        )}
        <Translations
          translations={sentence.translations}
          total={sentence.translationTotal}
          href={(all) => paramHref(path, "translations", all ? "all" : undefined)}
        />
      </SentenceOutline>
      {dialogs}
    </NodeLayout>
  );
}
