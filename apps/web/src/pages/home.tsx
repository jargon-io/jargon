import type { Home } from "@jargon/db";
import type { ReactNode } from "react";
import { CharacterGrid, FrequencyPanel } from "../components/jargon/summary.tsx";
import { WordResult } from "../components/jargon/results.tsx";
import { characterPath, entryPath } from "../links.ts";

function Tile({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

export function HomePage({ home }: { home: Home }) {
  const spot = home.spotlight;
  const at500 = home.coverage?.find((point) => point.rank === 500);
  const kanji = home.scripts?.find((part) => part.script === "Kanji");
  return (
    <>
      <h1 className="text-xl text-muted-foreground">An open language graph that models your fluency as you learn.</h1>
      {(spot || at500 || kanji) && <div className="grid gap-4 md:grid-cols-3">
        {spot && <Tile title="Spotlight">
          <a href={characterPath(spot.text)} className="block rounded-md bg-accent p-3 text-center hover:underline">
            <span className="block text-5xl" lang={spot.readings[0]?.language ?? "ja"}>{spot.text}</span>
            <span>{spot.meanings.filter((meaning) => meaning.glossLanguage === "en").slice(0, 3).map((meaning) => meaning.text).join(", ")}</span>
          </a>
          {spot.frequency && <FrequencyPanel frequency={spot.frequency} noun="kanji" />}
        </Tile>}
        {at500 && <Tile title="Common kanji">
          <p className="text-3xl tabular-nums">{percent(at500.share)}</p>
          <p className="text-sm text-muted-foreground">of the kanji in text are the 500 most common</p>
        </Tile>}
        {kanji && <Tile title="Kanji in text">
          <p className="text-3xl tabular-nums">{percent(kanji.share)}</p>
          <p className="text-sm text-muted-foreground">of the kana and kanji in text are kanji</p>
          {home.productive && <CharacterGrid characters={home.productive.slice(0, 8)} language="ja" />}
        </Tile>}
      </div>}
      {home.words.length > 0 && <Tile title="Common words">
        <ul className="grid gap-2 sm:grid-cols-2">
          {home.words.map((word) => <WordResult key={entryPath(word)} word={word} />)}
        </ul>
      </Tile>}
      {home.characters.length > 0 && <Tile title={home.characterLevel?.scheme === "grade" ? `Grade ${home.characterLevel.level} kanji` : "Characters"}>
        <CharacterGrid characters={home.characters} language="ja" />
      </Tile>}
    </>
  );
}
