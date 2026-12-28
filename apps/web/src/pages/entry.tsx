import type { Entry, EntryParts } from "@jargon/db";
import { Furigana, Interlinear, alignFurigana } from "../components/jargon/furigana.tsx";
import { standingClass, wordRole } from "../components/jargon/roles.tsx";
import { NodeLayout, WellSection } from "../components/jargon/well.tsx";
import { listFrameId, listHref, ResultList } from "../components/jargon/list.tsx";
import { CharacterGrid, FrequencyPanel } from "../components/jargon/summary.tsx";
import { Link } from "../components/ui/link.tsx";
import { isCut, isWhole } from "../bounds.ts";
import { characterPath, entryPath } from "../links.ts";

function WordOutline({ parts, language }: { parts: EntryParts; language: string }) {
  if (!parts.words.length && !parts.grammar.length) return null;
  return (
    <div className="space-y-3" data-controller="outline"
      data-action="mouseover->outline#point mouseout->outline#clear focusin->outline#point focusout->outline#clear">
      <p lang={language} className="text-2xl">
        {parts.tokens.map((token, index) => (
          <span key={index} data-outline-target="token" data-position={index}>
            <Furigana text={token.text} lang={language} segments={alignFurigana(token.text, token.reading)} size="inherit" />
          </span>
        ))}
      </p>
      {parts.words.length > 0 && (
        <ul aria-label="Words in the spelling" className="flex flex-wrap gap-2">
          {parts.words.map((word) => (
            <li key={word.positions.join(",")}>
              <Link href={entryPath(word)} lang={language} data-positions={word.positions.join(",")}>
                {word.headword}
              </Link>
              {word.gloss && <span className="ml-1 text-sm text-muted-foreground">{word.gloss}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function EntryPage({ entry, url }: { entry: Entry; url: URL }) {
  const { headword, language, levels, frequency, characters = [], senses = [] } = entry;
  const readings = Object.fromEntries(characters.map((character) => [character.text, character.readings]));
  const segments = alignFurigana(headword, entry.reading, readings);
  const glosses = Object.fromEntries(characters.map((character) => [
    character.text, { meaning: character.meaning, href: characterPath(character.text) },
  ]));
  const tone = standingClass(wordRole(entry.leadPartsOfSpeech ?? [], language));
  const meanings = entry.leadGlosses ?? senses[0]?.glosses ?? [];
  const parts = entry.tokenized?.find((item) => item.text === headword) ?? entry.headwordParts;
  const cut = isCut(senses.length, entry.senseTotal);
  const whole = isWhole(senses.length, entry.senseTotal);
  const hasWell = frequency !== undefined || levels.length > 0 || characters.length > 0;
  return (
    <NodeLayout label={`About ${headword}`} header={
      <div className="flex flex-col gap-6">
        <h1 aria-label={headword} lang={language}>
          {characters.length && segments.some((part) => part.ruby)
            ? <Interlinear segments={segments} characters={glosses} lang={language} tone={tone} />
            : <Furigana text={headword} segments={segments} lang={language} size="xl" wrap className={tone} />}
        </h1>
        {meanings.length > 0 && <p className="text-2xl">{meanings.map((gloss) => gloss.text).join("; ")}</p>}
        {parts && <WordOutline parts={parts} language={language} />}
        {senses.length > 0 && (
          <section aria-labelledby="senses" className="space-y-3">
            <h2 id="senses" className="text-sm font-medium">Senses <span className="text-muted-foreground">{entry.senseTotal ?? senses.length}</span></h2>
            <ol className="space-y-2">
              {senses.map((sense, index) => (
                <li key={sense.number ?? index} className="rounded-md border px-4 py-3">
                  <span className="mr-3 text-xs tabular-nums text-muted-foreground">{sense.number ?? index + 1}</span>
                  {sense.glosses.map((gloss, i) => <span lang={gloss.language} key={i}>{i > 0 && "; "}{gloss.text}</span>)}
                  {sense.partsOfSpeech.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{sense.partsOfSpeech.map((tag) => tag.description).join(", ")}</p>}
                  {sense.tags.filter((tag) => !tag.labelled).length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">{sense.tags.filter((tag) => !tag.labelled).map((tag) => tag.description).join(", ")}</p>
                  )}
                </li>
              ))}
            </ol>
            {(cut || whole) && <Link href={listHref(url, { senses: cut ? "all" : undefined })}>{cut ? "Show all senses" : "Show fewer senses"}</Link>}
          </section>
        )}
      </div>
    } wellBeforeArticle={
      hasWell && <>
        {(frequency || levels.length > 0) && (
          <WellSection label="Level and frequency">
            {frequency && <FrequencyPanel frequency={frequency} noun="words" />}
            {levels.length > 0 && <dl className="space-y-2 text-sm">{levels.map((level) => (
              <div key={`${level.scheme}/${level.sourceId}/${level.level}`} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{level.scheme.toUpperCase()}</dt><dd>{level.level}</dd>
              </div>
            ))}</dl>}
          </WellSection>
        )}
        {characters.length > 0 && <WellSection><CharacterGrid characters={characters} language={language} /></WellSection>}
      </>
    }>
      {entry.list && entry.list.facets.kind.all > 0 && (
        <ResultList items={entry.list.items} filter={entry.list.filter} facets={entry.list.facets}
          page={entry.list.page} url={url} frame={listFrameId} empty="No items match these filters." />
      )}
    </NodeLayout>
  );
}
