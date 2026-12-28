// The character page: its meaning as the heading, then one list of everything around it: the words and
// names written with it, the characters built on it and on its other shapes, the grammar points written with it and
// its sentences, ranked. Its on and kun readings are among the facets that narrow it. A well beside it
// holds what identifies it: how common it is, the character drawn with its parts apart, when a source draws it and it
// has parts, its strokes and levels, and its other forms.
import { characterPath, type Character } from "../api.ts";
import { ExplodedGlyph, PartMap, type PartInfo } from "../components/jargon/anatomy.tsx";
import { FrequencyPanel } from "../components/jargon/frequency.tsx";
import { Glyph } from "../components/jargon/glyph.tsx";
import { VariantSet } from "../components/jargon/structure.tsx";
import { FactList, MeaningLead } from "../components/jargon/text.tsx";
import { NodeLayout, WellSection } from "../components/jargon/well.tsx";
import { ListBlock, listFacets, wallHref } from "../components/jargon/wall.tsx";
import { Pager, characterFact, languageNames, readingTypes, variantLabels, variantLang } from "../App.tsx";

const language = (c: Character) => c.readings[0]?.language ?? "ja";

/**
 * The reading facet's groups: on, then kun, each reading in the source's order. Names read no word in the list, so
 * they aren't among them.
 */
function readingGroups(character: Character): { label: string; readings: string[] }[] {
  return ["on", "kun"]
    .map((type) => ({ label: readingTypes[type] ?? type, readings: character.readings.filter((r) => r.type === type).map((r) => r.text) }))
    .filter((g) => g.readings.length > 0);
}

/** The character's on and kun readings, to split its words' furigana by. */
function characterReadings(character: Character): Record<string, string[]> {
  return { [character.text]: character.readings.filter((r) => r.type === "on" || r.type === "kun").map((r) => r.text) };
}

/** The parts with a page, by text: what each means and its link. */
function partInfo(character: Character): Record<string, PartInfo> {
  return Object.fromEntries(
    (character.strokes?.parts ?? []).map((p) => [p.text, { href: characterPath(p.page ?? p.text), ...(p.meaning === undefined ? {} : { meaning: p.meaning }) }]),
  );
}

export function CharacterPage({ character, url }: { character: Character; url: URL }) {
  const path = url.pathname + url.search;
  const lang = language(character);
  const meanings = character.meanings.filter((m) => m.glossLanguage === "en").map((m) => m.text);
  // Meanings glossed in other languages, one group per language, under the lead.
  const otherMeanings = [...new Set(character.meanings.map((m) => m.glossLanguage).filter((l) => l !== "en"))].map((l) => ({
    language: l,
    texts: character.meanings.filter((m) => m.glossLanguage === l).map((m) => m.text),
  }));
  const f = character.frequency;
  // The drawing is the parts' breakdown: a character KanjiVG doesn't draw, or one with no parts, has none, and the
  // header's glyph stands alone.
  const drawn = character.strokes && character.strokes.group.parts.length > 0 ? character.strokes.group : undefined;
  const variants = character.variants ?? [];
  return (
    <NodeLayout
      label={`About ${character.text}`}
      header={
        <div className="flex items-center gap-5">
          <Glyph text={character.text} lang={lang} size="lg" current plain />
          <h1 aria-label={character.text} className="flex flex-col gap-1">
            <span lang={lang} className="sr-only">
              {character.text}
            </span>
            <MeaningLead meanings={meanings} />
          </h1>
        </div>
      }
      lead={
        f && (
          <WellSection label="Frequency">
            <FrequencyPanel frequency={f} noun="kanji" />
          </WellSection>
        )
      }
      well={
        (drawn || character.facts.length > 0 || variants.length > 0) && (
          <>
            {drawn && (
              <WellSection>
                <ExplodedGlyph group={drawn} className="w-40 self-center" />
                <PartMap group={drawn} parts={partInfo(character)} lang={lang} className="self-center" />
              </WellSection>
            )}
            {character.facts.length > 0 && (
              <WellSection>
                <FactList
                  label="Strokes and level"
                  // The footer credits each fact's source.
                  facts={character.facts.map(characterFact)}
                />
              </WellSection>
            )}
            {variants.length > 0 && (
              <WellSection title={`Other forms: ${variants.length.toLocaleString("en")}`} label="Other forms">
                <VariantSet
                  text={character.text}
                  lang={lang}
                  variants={variants.map((v) => ({ text: v.text, labels: variantLabels(v.kinds), href: characterPath(v.text), lang: variantLang(v.kinds, lang) }))}
                />
              </WellSection>
            )}
          </>
        )
      }
    >
        {otherMeanings.length > 0 && (
          <dl aria-label="Meanings in other languages" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {otherMeanings.map((g) => (
              <div key={g.language} className="contents">
                <dt className="text-muted-foreground">{languageNames[g.language] ?? g.language}</dt>
                <dd lang={g.language}>{g.texts.join("; ")}</dd>
              </div>
            ))}
          </dl>
        )}

        {character.list && (
          <ListBlock
            list={character.list}
            path={path}
            facets={listFacets(character.list, lang, readingGroups(character))}
            context={{ lang, characterReadings: characterReadings(character) }}
            pager={<Pager label="List pages" page={character.list.page} path={wallHref(path, character.list.filter)} />}
          />
        )}
    </NodeLayout>
  );
}
