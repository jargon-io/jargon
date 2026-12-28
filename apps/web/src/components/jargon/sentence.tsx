import type { Sentence, SentenceDetail, Source } from "@jargon/db";
import type { ReactNode } from "react";
import { Furigana, alignFurigana } from "./furigana.tsx";
import { standingClass, tagRole } from "./roles.tsx";
import { Link } from "../ui/link.tsx";
import { isCut, isWhole } from "../../bounds.ts";
import { entryPath, grammarPath, listHref, sentenceCreditHref } from "../../links.ts";

function SentenceCredit({ sentence, sources }: { sentence: Sentence; sources: Source[] }) {
  const source = sources.find(({ id }) => id === sentence.sourceId);
  const licenseUrl = source?.license === sentence.license ? source.licenseUrl : undefined;
  return (
    <span className="block text-xs text-muted-foreground wrap-anywhere">
      {sentence.author && <>{sentence.author} · </>}
      {source && <><Link href={sentenceCreditHref(source, sentence.ref)}>{source.name}</Link> · </>}
      {licenseUrl ? <Link href={licenseUrl}>{sentence.license}</Link> : sentence.license}
    </span>
  );
}

export function SentenceOutline({ sentence, children }: { sentence: SentenceDetail; children: ReactNode }) {
  const { text, tokens, words, grammar, language } = sentence;
  const readings = Object.fromEntries(sentence.characters.map((item) => [item.text, item.readings]));
  const positionsByToken = new Map(words.flatMap((word) => {
    const path = entryPath(word);
    return word.positions.map((position) => [`${position}:${path}`, word.positions.join(",")] as const);
  }));
  return (
    <div className="space-y-6" data-controller="outline"
      data-action="mouseover->outline#point mouseout->outline#clear focusin->outline#point focusout->outline#clear">
      <div className="space-y-2">
        <h1 aria-label={text} lang={language} className="text-4xl wrap-anywhere sm:text-5xl">
          {tokens.length ? tokens.map((token, index) => {
            const label = <Furigana text={token.text} lang={language} size="inherit" segments={alignFurigana(token.text, token.reading, readings)}
              className={standingClass(tagRole(token.pos, undefined, language))} />;
            const path = token.entry ? entryPath(token.entry) : undefined;
            return (
              <span key={index} data-outline-target="token" data-position={index}>
                {path ? <Link href={path} lang={language} data-positions={positionsByToken.get(`${index}:${path}`) ?? index}>{label}</Link> : label}
              </span>
            );
          }) : text}
        </h1>
        <SentenceCredit sentence={sentence} sources={sentence.sources} />
      </div>
      {children}
      {words.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Words</h2>
          <ul className="flex flex-wrap gap-2">
            {words.map((word) => (
              <li key={`${entryPath(word)}:${word.positions.join(",")}`} className="rounded-md border px-3 py-2">
                <Link href={entryPath(word)} lang={language} data-positions={word.positions.join(",")}>{word.headword}</Link>
                {word.gloss && <span className="ml-2 text-sm text-muted-foreground">{word.gloss}</span>}
                {word.sense && <span className="ml-2 text-xs text-muted-foreground">Sense {word.sense.index + 1}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {grammar.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Grammar</h2>
          <ul className="space-y-2">
            {grammar.map((point) => (
              <li key={point.slug} className="rounded-md border px-3 py-2">
                <Link href={grammarPath(point.slug)} lang={language} data-positions={point.positions.join(",")}>{point.pattern}</Link>
                {point.summary && <span className="ml-2 text-sm text-muted-foreground">{point.summary}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function Translations({ sentence, url }: { sentence: SentenceDetail; url: URL }) {
  const { translations, translationTotal } = sentence;
  if (!translations.length) return null;
  const cut = isCut(translations.length, translationTotal);
  const whole = isWhole(translations.length, translationTotal);
  return (
    <section aria-label="Translations" className="space-y-2">
      <ul className="space-y-2 text-xl">
        {translations.map((item) => (
          <li key={`${item.sourceId}/${item.ref}`} lang={item.language}>
            {item.text}
            {item.machine && <span className="ml-2 text-xs text-muted-foreground">Translated by {item.machine}</span>}
            <SentenceCredit sentence={item} sources={sentence.sources} />
          </li>
        ))}
      </ul>
      {(cut || whole) && <Link href={listHref(url, { translations: cut ? "all" : undefined })}>{cut ? "Show all translations" : "Show fewer translations"}</Link>}
    </section>
  );
}
