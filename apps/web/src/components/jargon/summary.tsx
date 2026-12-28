import type { FrequencyRank } from "@jargon/db";
import { Fragment } from "react";
import { characterPath } from "../../links.ts";

export function CharacterGrid({ characters, language }: {
  characters: readonly { text: string; meaning?: string; language?: string }[];
  language: string;
}) {
  return (
    <ul className="flex flex-wrap gap-2">
      {characters.map((item) => (
        <li key={item.text} className="max-w-full basis-18">
          <a href={characterPath(item.text)} className="flex h-full flex-col rounded-md border px-2 py-2 text-center hover:bg-accent">
            <span className="text-2xl" lang={item.language ?? language}>{item.text}</span>
            {item.meaning && (
              <span className="overflow-x-auto text-xs text-muted-foreground">
                {item.meaning.trim().split(/\s+/u).map((word, index) => (
                  <Fragment key={index}>
                    {index > 0 ? " " : null}
                    <span className="inline-block whitespace-nowrap">{word}</span>
                  </Fragment>
                ))}
              </span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}

export function FrequencyPanel({ frequency, noun }: { frequency: FrequencyRank; noun: "words" | "kanji" }) {
  const { rank, total, moreCommonThan, perMillion } = frequency;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Frequency</p>
      {moreCommonThan !== undefined && (
        <meter className="block w-full" aria-label="Frequency percentile" min={0} max={1} value={moreCommonThan} />
      )}
      <p className="text-sm text-muted-foreground">Rank {rank.toLocaleString("en")} of {total.toLocaleString("en")} {noun}</p>
      {perMillion !== undefined && <p className="text-sm text-muted-foreground">{perMillion.toLocaleString("en")} per million {noun}</p>}
    </div>
  );
}
