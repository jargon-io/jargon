import type { Source } from "@jargon/db";
import type { View } from "../server/routes.ts";
import { ListFrame, ResultList } from "./components/jargon/list.tsx";
import { Header } from "./components/jargon/header.tsx";
import { Link } from "./components/ui/link.tsx";
import { cn } from "./lib/utils.ts";
import { CharacterPage } from "./pages/character.tsx";
import { GrammarPage } from "./pages/grammar.tsx";
import { SentencePage } from "./pages/sentence.tsx";
import { EntryPage } from "./pages/entry.tsx";
import { HomePage } from "./pages/home.tsx";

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
