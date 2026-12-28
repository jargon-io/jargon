// The homepage: the tagline, then a random draw of themes, each what search finds for its topic as a stack of rows across the page, a
// spotlight character and facts the dataset tells about written Japanese. Tiles of different shapes and
// kinds in one grid; each visit draws other themes and another character. No counts and no lists that stay the same.
import { characterPath, type Home, type NodeList, type NodeListKind } from "../api.ts";
import { CoverageCurve, FrequencyPanel, ShareBar } from "../components/jargon/frequency.tsx";
import { Glyph } from "../components/jargon/glyph.tsx";
import { CharacterGrid } from "../components/jargon/structure.tsx";
import { MeaningLead } from "../components/jargon/text.tsx";
import { StatFigure, ThemePanel } from "../components/jargon/theme.tsx";
import { characterSchemes, factValue } from "../App.tsx";

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** How many items of a kind a node's list holds, by its kind facet. */
const listed = (list: NodeList | undefined, kind: NodeListKind) => list?.facets.kind.values.find((v) => v.value === kind)?.count ?? 0;

export function HomePage({ home }: { home: Home }) {
  const [first, second] = home.themes ?? [];
  const spot = home.spotlight;
  const at500 = home.coverage?.find((p) => p.rank === 500);
  const kanjiShare = home.scripts?.find((s) => s.script === "Kanji");
  const level = home.characterLevel;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-6">
      <h1 className="text-xl text-muted-foreground md:col-span-6">An open language graph that models your fluency as you learn.</h1>
      {first && <ThemePanel title={first.title} results={first.search.results} total={first.search.page.total} className="md:col-span-6" />}

      {spot && (
        <a
          href={characterPath(spot.text)}
          aria-label={`Spotlight: ${spot.text}`}
          className="flex flex-col items-center gap-4 rounded-xl border bg-card p-5 text-center text-card-foreground transition-colors hover:bg-accent md:col-span-2"
        >
          <Glyph text={spot.text} lang={spot.readings[0]?.language ?? "ja"} size="lg" />
          <MeaningLead meanings={spot.meanings.filter((m) => m.glossLanguage === "en").map((m) => m.text).slice(0, 3)} size="md" className="items-center" />
          {spot.frequency && (
            <FrequencyPanel frequency={spot.frequency} noun="kanji" className="w-full text-left" />
          )}
          <span className="text-sm text-muted-foreground tabular-nums">In {(spot.wordPage?.total ?? listed(spot.list, "word") + listed(spot.list, "name")).toLocaleString("en")} words</span>
        </a>
      )}

      {home.coverage && home.coverage.length > 0 && (
        <div className="rounded-xl border bg-card p-5 text-card-foreground md:col-span-2">
          <StatFigure value={at500 ? percent(at500.share) : ""} label={at500 ? "of the kanji in text are the 500 most common" : "Share of kanji in text, by rank"}>
            <CoverageCurve points={home.coverage} />
          </StatFigure>
        </div>
      )}

      {home.scripts && kanjiShare && (
        <div className="flex flex-col gap-6 rounded-xl border bg-card p-5 text-card-foreground md:col-span-2">
          <StatFigure value={percent(kanjiShare.share)} label="of the kana and kanji in text are kanji">
            <ShareBar label="Kana and kanji in text by script" parts={home.scripts.map((s) => ({ label: s.script, share: s.share }))} />
          </StatFigure>
          {home.productive && home.productive.length > 0 && (
            <CharacterGrid
              label="Kanji in the most common words"
              characters={home.productive.slice(0, 8).map((p) => ({ text: p.text, meaning: `${p.words} words`, rating: p.rating, href: characterPath(p.text), lang: "ja" }))}
            />
          )}
        </div>
      )}

      {second ? (
        <ThemePanel title={second.title} results={second.search.results} total={second.search.page.total} className="md:col-span-6" />
      ) : (
        level &&
        home.characters.length > 0 && (
          <section aria-label="Characters" className="flex flex-col gap-3 rounded-xl border bg-card p-5 text-card-foreground md:col-span-6">
            <h2 className="text-xs font-medium text-muted-foreground">
              {level.scheme === "grade" ? factValue(level.scheme, level.level) : `${characterSchemes[level.scheme] ?? level.scheme} ${level.level}`}
            </h2>
            <CharacterGrid characters={home.characters.map((c) => ({ text: c.text, meaning: c.meaning, rating: c.rating, href: characterPath(c.text), lang: c.language }))} />
          </section>
        )
      )}
    </div>
  );
}
