import type { ListedNode, NodeListItem, SearchHit, SentenceSpeech } from "@jargon/db";
import type { ReactNode } from "react";
import { characterPath, entryPath, grammarPath, sentencePath } from "../../links.ts";
import { Link } from "../ui/link.tsx";
import { Furigana, alignFurigana } from "./furigana.tsx";
import { standingClass, wordRole } from "./roles.tsx";

export function WordResult({ word }: { word: SearchHit }) {
  return (
    <Result href={entryPath(word)} detail={word.gloss}>
      <Furigana
        segments={alignFurigana(word.headword, word.reading)}
        text={word.headword}
        lang={word.language}
        size="md"
        className={standingClass(wordRole(word.pos ?? [], word.language))}
      />
    </Result>
  );
}

function Result({ href, children, detail, extra }: { href?: string; children: ReactNode; detail?: string; extra?: ReactNode }) {
  const content = <>{children}{detail && <span className="block text-sm text-muted-foreground">{detail}</span>}</>;
  const className = "block min-w-0 px-4 py-3 break-words";
  return (
    <li className="overflow-hidden rounded-md border">
      {href ? <a href={href} className={`${className} hover:bg-accent`}>{content}</a> : <div className={className}>{content}</div>}
      {extra}
    </li>
  );
}

function Recording({ speech }: { speech: SentenceSpeech }) {
  const speaker = speech.voice ?? speech.author;
  return (
    <div className="px-4 pb-3">
      <audio controls preload="none" className="h-9 w-full max-w-64" aria-label={speaker ? `Sentence spoken by ${speaker}` : "Sentence recording"}
        data-controller="audio" data-action="play->audio#pauseOtherPlayers">
        <source src={speech.url} type={speech.mime} />
        <a href={speech.url}>Open recording</a>
      </audio>
      <p className="mt-1 text-xs text-muted-foreground">
        <Link href={speech.page}>{speaker ?? speech.title ?? "Recording"}</Link>{" "}
        {speech.machine && <span>Machine voice by {speech.machine} · </span>}
        <Link href={speech.licenseUrl}>{speech.license}</Link>
      </p>
    </div>
  );
}

export function nodeKey(node: ListedNode | NodeListItem): string {
  switch (node.kind) {
    case "word":
    case "name": return entryPath(node.word);
    case "character": return characterPath(node.character.text);
    case "grammar": return grammarPath(node.grammar.slug);
    case "sentence": return sentencePath(node.sentence);
    case "form": return `form/${node.form.text}`;
    case "explanation": return `explanation/${node.explanation.sourceId}/${node.explanation.ref}`;
  }
}

export function NodeResult({ node }: { node: ListedNode | NodeListItem }) {
  switch (node.kind) {
    case "word":
    case "name": return <WordResult word={node.word} />;
    case "character": return (
      <Result href={characterPath(node.character.text)} detail={node.character.meanings[0]}>
        <span className="text-2xl" lang={node.character.language}>{node.character.text}</span>
      </Result>
    );
    case "grammar": return (
      <Result href={grammarPath(node.grammar.slug)} detail={node.grammar.summary}>
        <span className="text-xl" lang={node.grammar.language}>{node.grammar.pattern}</span>
      </Result>
    );
    case "sentence": {
      const { sentence } = node;
      const speech = sentence.speech?.[0];
      return (
        <Result href={sentencePath(sentence)} detail={sentence.translations[0]?.text}
          extra={speech && <Recording speech={speech} />}>
          <span className="text-xl" lang={sentence.language}>{sentence.text}</span>
        </Result>
      );
    }
    case "form": return (
      <Result detail={node.form.tags.map((tag) => tag.description).join(", ")}>
        <Furigana
          text={node.form.text}
          segments={alignFurigana(node.form.text, node.form.reading?.text)}
          lang="ja"
          size="md"
        />
      </Result>
    );
    case "explanation": return <Result>{node.explanation.heading}</Result>;
  }
}
