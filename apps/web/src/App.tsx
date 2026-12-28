import type { Source } from "@jargon/db";
import type { View } from "../server/routes.ts";
import { ListFrame, ResultList } from "./components/jargon/list.tsx";
import { Input } from "./components/ui/input.tsx";
import { Link } from "./components/ui/link.tsx";
import { cn } from "./lib/utils.ts";
import { CharacterPage } from "./pages/character.tsx";
import { GrammarPage } from "./pages/grammar.tsx";
import { SentencePage } from "./pages/sentence.tsx";
import { EntryPage } from "./pages/entry.tsx";
import { HomePage } from "./pages/home.tsx";

export function Header({ query = "", width }: { query?: string; width: string }) {
  return (
    <header aria-label="Jargon" className="border-b">
      <div className={cn("mx-auto flex h-14 items-center gap-4 px-4 sm:gap-6", width)}>
        <a href="/" className="flex shrink-0 items-center gap-2.5 text-xl font-medium">
          <img src="/favicon.png" alt="" width={24} height={24} className="size-6" />
          <span className="relative -top-[0.07em]">Jargon</span>
        </a>
        <form role="search" action="/search" method="get" className="ml-auto flex min-w-0 flex-1 gap-2 md:max-w-md">
          <label htmlFor="search-q" className="sr-only">Search by kanji, kana or English</label>
          <Input id="search-q" type="search" name="q" placeholder="Kanji, kana or English" autoComplete="off" defaultValue={query} />
          <button className="rounded-md border border-fill-border bg-fill px-3 text-sm font-medium text-fill-foreground hover:bg-fill-hover">Search</button>
        </form>
      </div>
    </header>
  );
}

function SourcesFooter({ sources, width }: { sources: Source[]; width: string }) {
  if (!sources.length) return null;
  return (
    <footer className={cn("mx-auto space-y-2 px-4 pb-8 text-xs text-muted-foreground", width)}>
      <h2 className="font-medium">Sources</h2>
      <ul className="flex flex-wrap gap-x-3 gap-y-2">
        {sources.map((source) => (
          <li key={source.id} title={source.attribution}>
            <Link href={source.url}>{source.name}</Link>{" "}<Link href={source.licenseUrl}>{source.license}</Link>
          </li>
        ))}
      </ul>
      {sources.some((source) => source.attribution) && (
        <details className="space-y-2">
          <summary className="w-fit">Attribution</summary>
          <ul className="space-y-1">
            {sources.filter((source) => source.attribution).map((source) => <li key={source.id}>{source.attribution}</li>)}
          </ul>
        </details>
      )}
    </footer>
  );
}

function Body({ view }: { view: View }) {
  switch (view.kind) {
    case "entry": return <EntryPage entry={view.data} url={view.url} />;
    case "character": return <CharacterPage character={view.data} url={view.url} />;
    case "grammar": return <GrammarPage point={view.data} url={view.url} />;
    case "sentence": return <SentencePage sentence={view.data} url={view.url} />;
    case "home": return <HomePage home={view.data} />;
    case "error": return <h1 className="text-2xl font-medium">{view.title}</h1>;
    case "search": return (
      <>
        <div className="space-y-1">
          <h1 className="text-2xl font-medium">{view.title}</h1>
          <p className="text-sm text-muted-foreground">{view.data.page.total.toLocaleString("en")} results</p>
        </div>
        <ResultList items={view.data.results} filter={view.data.filter} facets={view.data.facets}
          page={view.data.page} url={view.url} empty="No results." />
      </>
    );
  }
}

export function App({ view }: { view: View }) {
  const hasListFrame = view.kind === "entry" || view.kind === "character" || view.kind === "grammar" || view.kind === "sentence";
  const width = hasListFrame || view.kind === "home" ? "max-w-5xl" : "max-w-3xl";
  const content = (
    <>
      <main className={cn("mx-auto flex flex-col gap-8 px-4 py-8 sm:py-12", width)}>
        <Body view={view} />
      </main>
      {view.kind !== "error" && <SourcesFooter sources={view.data.sources} width={width} />}
    </>
  );
  return (
    <>
      <Header query={view.kind === "search" ? view.data.query : undefined} width={width} />
      {hasListFrame ? <ListFrame>{content}</ListFrame> : content}
    </>
  );
}
