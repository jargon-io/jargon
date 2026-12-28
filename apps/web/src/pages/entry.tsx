// The word page: the word read character by character, with furigana over each kanji and each kanji's meaning on
// hover, and its meaning, or as a sentence page reads a sentence when it's made of other words, its outline under its
// meaning; under that its senses, the leading sense first. One ranked list holds its other forms, the
// grammar points built on it and those whose explanations link it, its kanji, the words it's a part of, the words
// read as it is and its sentences. Its readings are among the facets. One well holds how common the
// word is, its levels and its kanji. On a phone the well sits above the ranked list.
import { characterPath, type Entry } from "../api.ts";
import { paramHref } from "../bounds.ts";
import { FrequencyPanel } from "../components/jargon/frequency.tsx";
import { Furigana, Interlinear, alignFurigana } from "../components/jargon/furigana.tsx";
import { Block, BoundLink, FactList, MeaningLead } from "../components/jargon/text.tsx";
import { SenseList } from "../components/jargon/rows.tsx";
import { SentenceOutline } from "../components/jargon/outline.tsx";
import { standingClass, wordRole } from "../components/jargon/roles.tsx";
import { CharacterGrid } from "../components/jargon/structure.tsx";
import { cn } from "../lib/utils.ts";
import { NodeLayout, WellSection } from "../components/jargon/well.tsx";
import { ListBlock, listFacets, wallHref } from "../components/jargon/wall.tsx";
import { Pager, levelSchemes, schemeTitles } from "../App.tsx";

export function EntryPage({ entry, url }: { entry: Entry; url: URL }) {
  const path = url.pathname + url.search;
  const lang = entry.language;
  const characters = entry.characters ?? [];
  const segments = alignFurigana(entry.headword, entry.reading, Object.fromEntries(characters.map((c) => [c.text, c.readings])));
  const readingsByCharacter = Object.fromEntries(characters.map((c) => [c.text, c.readings]));
  const glosses = Object.fromEntries(characters.map((c) => [c.text, { meaning: c.meaning, href: characterPath(c.text) }]));
  // Read character by character when a kanji has a page to name it.
  const kanji = characters.length > 0 && segments.some((s) => s.ruby !== undefined);
  const zipf = entry.frequencies.find((f) => f.scheme === "zipf");
  const headline = entry.tokenized?.find((t) => t.text === entry.headword) ?? entry.headwordParts;
  // A headword set whole takes its part of speech's colour, its first sense's, as a sentence colours the word.
  const tone = standingClass(wordRole(entry.leadPartsOfSpeech ?? [], lang));
  const meanings = (entry.leadGlosses ?? entry.senses?.[0]?.glosses ?? []).map((g) => g.text);
  const f = entry.frequency;
  const hasLevel = Boolean(f) || entry.levels.length > 0;
  const hasCharacters = characters.length > 0;
  const senses = entry.senses ?? [];
  return (
    <NodeLayout
      label={`About ${entry.headword}`}
      header={
        <div className="flex flex-col gap-8">
          {headline ? (
              // Split by the analyzer into the words it's made of, the headword reads as a sentence page reads its sentence:
              // the headline, its meaning where a sentence has its translation, then the key and a row for each word and
              // grammar point, marking each other.
              <SentenceOutline
                text={entry.headword}
                tokens={headline.tokens}
                words={headline.words}
                grammar={headline.grammar}
                characters={readingsByCharacter}
                lang={lang}
                keepWordRows
                className="text-5xl sm:text-7xl"
              >
                <MeaningLead meanings={meanings} />
              </SentenceOutline>
            ) : (
              <div className="flex flex-col gap-6">
                {/* The heading is named by the word, so its readings and glosses don't break it up for a screen reader. A long
                    word wraps within the header's column. */}
                <h1 aria-label={entry.headword} lang={lang}>
                  {kanji ? (
                    <Interlinear segments={segments} characters={glosses} lang={lang} tone={tone} />
                  ) : (
                    <Furigana text={entry.headword} segments={segments} lang={lang} size="xl" className={cn("whitespace-normal", tone)} />
                  )}
                </h1>
                <MeaningLead meanings={meanings} />
              </div>
            )}
          {/* Every sense under the headline, outside the list, in the order the list ranked them (`senseScore`), each with its number in the
              source's order and its level. */}
          {senses.length > 0 && (
            <Block title={`Senses: ${(entry.senseTotal ?? senses.length).toLocaleString("en")}`}>
              <SenseList senses={senses} label="Senses" lang={lang} levels spanTrailingSingleton={false} />
              {/* The link keeps the list's filter and page, which the page's URL holds beside it. */}
              <BoundLink
                list="senses"
                shown={senses.length}
                total={entry.senseTotal}
                href={(all) => paramHref(entry.list ? wallHref(path, entry.list.filter, entry.list.page.page) : path, "senses", all ? "all" : undefined)}
              />
            </Block>
          )}
        </div>
      }
      wellBeforeArticle={
        (hasLevel || hasCharacters) && (
          <>
            {hasLevel && (
              <WellSection label="Level and frequency">
                {/* A word with no Zipf value is placed by its rating. */}
                {f &&
                  (zipf ? (
                    <div title={`Zipf ${zipf.value.toFixed(2)}${zipf.form ? ` as ${zipf.form}` : ""}, ${entry.sources.find((s) => s.id === zipf.sourceId)?.name ?? zipf.sourceId}`}>
                      <FrequencyPanel frequency={f} noun="words" />
                    </div>
                  ) : (
                    <FrequencyPanel frequency={f} noun="words" />
                  ))}
                <FactList
                  facts={[
                    // The footer credits each level's source. JMdict's priority flag shows no row: the pills say how common
                    // the word is.
                    ...entry.levels.map((l) => ({ label: levelSchemes[l.scheme] ?? l.scheme, value: l.level, title: schemeTitles[l.scheme] })),
                  ]}
                />
              </WellSection>
            )}
            {/* Every word with kanji lists them here, whether its headline is set whole or by its tokens. */}
            {hasCharacters && (
              <WellSection>
                <CharacterGrid characters={characters.map((c) => ({ text: c.text, meaning: c.meaning, rating: c.rating, href: characterPath(c.text), lang }))} />
              </WellSection>
            )}
          </>
        )
      }
    >
      {entry.list && (
        <ListBlock
          list={entry.list}
          path={path}
          facets={listFacets(entry.list, lang)}
          context={{ lang, characterReadings: readingsByCharacter, ...(entry.tokenized && { tokenized: entry.tokenized }) }}
          pager={<Pager label="List pages" page={entry.list.page} path={wallHref(path, entry.list.filter)} />}
        />
      )}
    </NodeLayout>
  );
}
