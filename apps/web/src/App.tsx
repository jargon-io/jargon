import { Alert, AlertTitle } from "./components/ui/alert.tsx";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { Link } from "./components/ui/link.tsx";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "./components/ui/pagination.tsx";
import { Separator } from "./components/ui/separator.tsx";
import { Table, TableBody, TableCell, TableRow } from "./components/ui/table.tsx";
import { cn } from "./lib/utils.ts";
import { type ReactNode } from "react";
import {
  explanationUrl,
  lastPage,
  sentenceUrl,
  licenseName,
  licenses,
  sourcePath,
  type GrammarPoint,
  type Page,
  type SearchResponse,
  type SearchResult,
  type Sentence,
  type SentencePicture,
  type Source,
  modelPath,
  type VariantKind,
} from "./api.ts";
import type { View } from "../server/routes.ts";
import { ListFrame, listLink } from "./components/jargon/list-frame.tsx";
import { CharacterPage } from "./pages/character.tsx";
import { EntryPage } from "./pages/entry.tsx";
import { HomePage } from "./pages/home.tsx";
import { SentencePage } from "./pages/sentence.tsx";
import { RatingPanel, listedTranslation } from "./components/jargon/sentence.tsx";
import { NodeRow, NodeStack, nodeKey, readingColumn } from "./components/jargon/rows.tsx";
import { FactList, MeaningLead, type Fact } from "./components/jargon/text.tsx";
import { NodeLayout, WellSection } from "./components/jargon/well.tsx";
import { ListBlock, listFacets, listFocus, wallHref } from "./components/jargon/wall.tsx";

export { CharacterPage, EntryPage, HomePage, SentencePage };

/** A page and its credits. Filter links update both through the same frame. */
export function App({ view }: { view: View }) {
  const query = view.kind === "search" ? view.data.query : "";
  const width = ["home", "entry", "character", "grammar", "sentence"].includes(view.kind) ? "max-w-5xl" : "max-w-3xl";
  const hasList = ["search", "entry", "character", "grammar", "sentence"].includes(view.kind);
  const content = (
    <>
      <main className={cn("mx-auto flex flex-col gap-10 px-4 py-8 sm:py-12", width)}>
        <Body view={view} />
      </main>
      <Footer view={view} className={width} />
    </>
  );
  return (
    <>
      <Header query={query} className={width} />
      {hasList ? <ListFrame>{content}</ListFrame> : content}
    </>
  );
}

/**
 * The top bar of every page: the wordmark (the favicon and "Jargon" in Geist Medium), linked home,
 * the search box at the right and the account links after it. `wordmark` replaces the link's text and style
 * for the wordmark galleries' stories; a page always draws the default.
 */
export function Header({
  query = "",
  className,
  wordmark,
}: {
  query?: string;
  className?: string;
  wordmark?: { className: string; children: ReactNode };
}) {
  return (
    <header aria-label="Jargon" className="border-b">
      <div className={cn("mx-auto flex h-14 items-center gap-4 px-4 sm:gap-6", className)}>
        <a href="/" className={wordmark?.className ?? "flex shrink-0 items-center gap-2.5 text-xl font-medium"}>
          {wordmark?.children ?? (
            <>
              <img src="/favicon.png" alt="" width={24} height={24} className="size-6" />
              {/* Raised so its letters, the descender of "g" with them, centre on the bar's line, as the favicon does. */}
              <span className="relative -top-[0.07em]">Jargon</span>
            </>
          )}
        </a>
        <SearchForm key={query} query={query} />
      </div>
    </header>
  );
}

/**
 * The foot of every page: the sources of the data on screen by name, each linked to its credit, the models that made or
 * decided some of it, each linked to its section on the models page, and links to both pages and the GitHub repository.
 * Each record that its source asks to be credited one by one links to its page there with its author and license.
 * EDRDG's licence asks a site to acknowledge its files on each screen that shows their words, at the foot of the page.
 * A page's body credits no source: the footer does it, on a node's own page too.
 */
function Footer({ view, className }: { view: View; className?: string }) {
  const listing = view.kind === "sources" || view.kind === "models";
  const sources = view.kind === "sources" || view.kind === "models" || view.kind === "error" ? [] : view.data.sources;
  return <SourcesFooter sources={sources} records={pageRecords(view)} current={listing ? view.kind : undefined} className={cn("mx-auto px-4 pb-8", className)} />;
}

/** A record the footer credits on its own: what it is on the page ("Sentence", "Explanation") and its credit. */
export interface CreditedRecord {
  key: string;
  label: string;
  credit: ReactNode;
}

const sentenceRecord = (label: string, record: Sentence, sources: Source[]): CreditedRecord => ({
  key: `${record.sourceId}/${record.ref}`,
  label,
  credit: <RecordCredit record={record} sources={sources} />,
});

/**
 * The records on a page that the footer credits one by one: a sentence's page, the sentence, its translations and its
 * recordings; a
 * grammar point's page, each source point it's made of, with its level there. A list of sentences, a homepage theme's included, credits
 * none one by one.
 */
function pageRecords(view: View): CreditedRecord[] {
  if (view.kind === "sentence") {
    const { sources } = view.data;
    return [
      sentenceRecord("Sentence", view.data, sources),
      ...view.data.translations.map((t) => sentenceRecord("Translation", t, sources)),
      // Each recording by its source, a model's by the model's name, under its own license.
      ...(view.data.speech ?? []).map((m) => {
        const source = sources.find((s) => s.id === m.sourceId);
        return {
          key: `media/${m.mediaId}`,
          label: "Speech",
          credit: (
            <span>
              {m.author && (m.authorUrl ? <Link href={m.authorUrl}>{m.author}</Link> : m.author)}
              {m.author && ", "}
              {m.title && `${m.title}, `}
              <Link href={m.page}>{source?.producer?.modelName ?? source?.name ?? m.sourceId}</Link>,{" "}
              <Link href={m.licenseUrl}>{licenseName(m.license)}</Link>
              {m.changed && `, ${m.changed.replace("levelled", "loudness levelled")}`}
            </span>
          ),
        };
      }),
      ...(view.data.pictures ?? []).map((m) => ({ key: `media/${m.mediaId}`, label: "Photo", credit: <PictureCredit picture={m} /> })),
    ];
  }
  if (view.kind === "grammar") {
    const { sources, language } = view.data;
    // A model's explanation is credited by the model's name with the other sources, not as a section of a work, and
    // each sentence it sets, with the translation it shows, one by one.
    // Only the explanations the list's page shows: a page narrowed to words or sentences may have none.
    const list = view.data.list;
    const shown = list
      ? view.data.explanations.filter((e) => list.items.some((i) => i.kind === "explanation" && i.explanation.sourceId === e.sourceId && i.explanation.ref === e.ref))
      : view.data.explanations;
    // The nodes map is the point's, for every explanation: each credits the sentences its own text names.
    const quoted = shown.flatMap((e) => {
      const named = new Set(e.text.match(/sentence:[^\s)\]]+/g) ?? []);
      return Object.entries(e.nodes?.nodes ?? {}).flatMap(([address, n]) => {
        if (n.kind !== "sentence" || !named.has(address)) return [];
        const translation = listedTranslation(n.sentence);
        return [sentenceRecord("Sentence", n.sentence, sources), ...(translation ? [sentenceRecord("Translation", translation, sources)] : [])];
      });
    });
    // Each source point the grammar point is made of, with its levels there: a rule's, or a source's, whose text no page shows.
    const sections = view.data.members.map((m) => {
      const url = explanationUrl(m);
      const name = sources.find((s) => s.id === m.sourceId)?.name ?? m.sourceId;
      const levels = m.levels.map((l) => `${l.scheme === "jlpt" ? "JLPT" : l.scheme === "ninjal" ? "NINJAL" : l.scheme} ${l.level}`).join(", ");
      return {
        key: `${m.sourceId}/${m.ref}`,
        label: "Grammar point",
        credit: (
          <span>
            {name},{" "}
            {url ? (
              <Link href={url} lang={language}>
                {m.pattern}
              </Link>
            ) : (
              <span lang={language}>{m.pattern}</span>
            )}
            {levels && ` (${levels})`}
          </span>
        ),
      };
    });
    // A sentence quoted twice is credited once.
    return [...sections, ...quoted.filter((r, i) => quoted.findIndex((o) => o.key === r.key) === i)];
  }
  return [];
}

/** A record at its source: the source and its ID, linked to its page there, its author and its license. */
function RecordCredit({ record, sources }: { record: Sentence; sources: Source[] }) {
  const source = sources.find((s) => s.id === record.sourceId);
  const url = sentenceUrl(record);
  const name = `${source?.name ?? record.sourceId} #${record.ref}`;
  // A license the list names, or the source's own when the record carries it.
  const license = licenses[record.license] ?? (source?.license === record.license ? { name: source.license, url: source.licenseUrl } : undefined);
  return (
    <span>
      {url ? <Link href={url}>{name}</Link> : name}
      {record.author && ` by ${record.author}`}, {license ? <Link href={license.url}>{license.name}</Link> : record.license}
    </span>
  );
}

/** A picture at its source: its author, linked to their page there, its title, linked to its page, its license and what was changed. */
function PictureCredit({ picture }: { picture: SentencePicture }) {
  const license = { name: licenseName(picture.license), url: licenses[picture.license]?.url ?? picture.licenseUrl };
  const parts: ReactNode[] = [
    ...(picture.author ? [picture.authorUrl ? <Link href={picture.authorUrl}>{picture.author}</Link> : picture.author] : []),
    <Link href={picture.page}>{picture.title ?? picture.page}</Link>,
    <Link href={license.url}>{license.name}</Link>,
    ...(picture.changed ? [picture.changed] : []),
  ];
  return (
    <span>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && ", "}
          {part}
        </span>
      ))}
    </span>
  );
}

/** Names joined as a sentence reads them: "A", "A and B", "A, B and C". */
function Names({ items }: { items: ReactNode[] }) {
  return items.map((item, i) => (
    <span key={i}>
      {i > 0 && (i === items.length - 1 ? " and " : ", ")}
      {item}
    </span>
  ));
}

/**
 * `sources` by name, each linked to its credit, the models among them by their short names, each linked to its section
 * on the models page, and links to the sources and models pages and the GitHub repository. The page on screen is marked
 * as current. `records` are credited one by one under them, each with its author and license.
 * `credits` are sources the sources page doesn't list, such as a story's fixtures: each shows its credit in full.
 */
export function SourcesFooter({
  sources,
  records = [],
  credits = [],
  current,
  className,
}: {
  sources: Source[];
  records?: CreditedRecord[];
  credits?: Source[];
  current?: "sources" | "models";
  className?: string;
}) {
  const stated = sources.filter((s) => s.kind !== "model");
  // A model that made two kinds of rows, such as links and senses, is two sources: the footer names it once, linked to the first.
  const models = sources
    .filter((s) => s.kind === "model")
    .filter((s, i, all) => all.findIndex((o) => (o.producer?.modelName ?? o.name) === (s.producer?.modelName ?? s.name)) === i);
  return (
    <footer aria-label="Sources" className={cn("flex flex-col gap-3 text-xs text-muted-foreground", className)}>
      <Separator className="mb-3" />
      <p>
        {stated.length > 0 && (
          <>
            Data from <Names items={stated.map((source) => <SourceName key={source.id} id={source.id} sources={stated} />)} />.{" "}
          </>
        )}
        {models.length > 0 && (
          <>
            Made with <Names items={models.map((source) => <ModelName key={source.id} source={source} />)} />.{" "}
          </>
        )}
        <Link href="/sources" aria-current={current === "sources" ? "page" : undefined}>
          Sources and licenses
        </Link>
        {" · "}
        <Link href="/models" aria-current={current === "models" ? "page" : undefined}>
          Models
        </Link>
        {" · "}
        <Link href="https://github.com/jargon-io/jargon">GitHub</Link>
      </p>
      {records.length > 0 && (
        <ul aria-label="Credits" className="flex flex-col gap-1">
          {records.map(({ key, label, credit }) => (
            <li key={key}>
              {label}: {credit}
            </li>
          ))}
        </ul>
      )}
      {credits.map((source) => (
        <p key={source.id}>
          <Link href={source.url}>{source.name}</Link> {source.version}.{" "}
          {source.licenseUrl ? <Link href={source.licenseUrl}>{licenses[source.license]?.name ?? source.license}</Link> : source.license}. {source.attribution}
        </p>
      ))}
    </footer>
  );
}

function Body({ view }: { view: View }) {
  if (view.kind === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle className="line-clamp-none"><h1>{view.title}</h1></AlertTitle>
      </Alert>
    );
  }
  if (view.kind === "character") return <CharacterPage character={view.data} url={view.url} />;
  if (view.kind === "grammar") return <GrammarPointPage point={view.data} url={view.url} />;
  if (view.kind === "home") return <HomePage home={view.data} />;
  if (view.kind === "sentence") return <SentencePage sentence={view.data} url={view.url} />;
  if (view.kind === "sources") return <SourcesPage sources={view.data.sources} />;
  if (view.kind === "models") return <ModelsPage models={view.data.models} />;
  return view.kind === "search" ? <SearchPage data={view.data} /> : <EntryPage entry={view.data} url={view.url} />;
}

/**
 * The search box in the top bar, on every page: as wide as the bar allows, up to 28rem on a wide screen, and
 * at the right, one gap before the account links. The wordmark stays alone at the left.
 */
function SearchForm({ query }: { query: string }) {
  return (
    <form role="search" action="/search" method="get" className="ml-auto flex min-w-0 flex-1 gap-2 md:max-w-md">
      <Label htmlFor="search-q" className="sr-only">
        Search by kanji, kana or English
      </Label>
      <Input
        id="search-q"
        type="search"
        name="q"
        placeholder="Kanji, kana or English"
        defaultValue={query}
        autoComplete="off"
        lang={/[^\x00-\x7f]/.test(query) ? "ja" : undefined}
      />
      <Button type="submit">Search</Button>
    </form>
  );
}

/** What made a source's rows, as its section says. */
const kindNames = { source: "Stated by the source", rule: "Derived by a rule", model: "Made by a model" } as const;

/** A table's name as a reader says it: `sense_vector` is "sense vector". */
const tableName = (table: string) => table.replaceAll("_", " ");

/** The rows a source made, the most first: "487,000 sense vector, 2,100 grammar point vector". */
const rowCounts = (rows: { table: string; rows: number }[]) => rows.map((r) => `${r.rows.toLocaleString("en")} ${tableName(r.table)}`).join(", ");

/**
 * Every source in the dataset, one section each under its name, with the acknowledgement and license it asks for, what
 * made its rows and how many it made per table. A rule's section says how it ran; a model's links its section on the
 * models page, which says how it ran. A section's ID is its source's, so a page links to it with `sourcePath`.
 */
// What a page's plain label leaves out about a source's rows, by its ID: the fine print the label sends the reader here for.
const sourceNotes: Record<string, string> = {
  kanjidic2: "Its JLPT levels are the test's four levels before 2010, 4 the easiest, not the N5 to N1 of today.",
};

export function SourcesPage({ sources }: { sources: (Source & { rows?: { table: string; rows: number }[] })[] }) {
  return (
    <article className="flex flex-col gap-10">
      <h1 className="sr-only">Sources</h1>
      {sources.map((source) => (
        <Section key={source.id} id={source.id} title={source.name}>
          <List label={source.name}>
            <TableRow>
              <TableCell>Made by</TableCell>
              <TableCell className="whitespace-normal">{kindNames[source.kind ?? "source"]}</TableCell>
            </TableRow>
            {source.kind === "model" ? (
              <TableRow>
                <TableCell>Model</TableCell>
                <TableCell className="whitespace-normal">
                  <Link href={modelPath(source.id)}>{source.producer?.modelName ?? source.name}</Link>
                </TableCell>
              </TableRow>
            ) : (
              source.producer && <ProducerRows producer={source.producer} />
            )}
            {source.rows && source.rows.length > 0 && (
              <TableRow>
                <TableCell>Rows</TableCell>
                <TableCell className="whitespace-normal">{rowCounts(source.rows)}</TableCell>
              </TableRow>
            )}
            {sourceNotes[source.id] && (
              <TableRow>
                <TableCell>Note</TableCell>
                <TableCell className="whitespace-normal">{sourceNotes[source.id]}</TableCell>
              </TableRow>
            )}
            <TableRow>
              <TableCell>Version</TableCell>
              <TableCell className="whitespace-normal">{source.version}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Website</TableCell>
              <TableCell className="whitespace-normal break-all">
                <Link href={source.url}>{source.url}</Link>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>License</TableCell>
              <TableCell>
                {source.licenseUrl ? <Link href={source.licenseUrl}>{licenses[source.license]?.name ?? source.license}</Link> : source.license}
              </TableCell>
            </TableRow>
          </List>
          {source.attribution && <p className="text-sm leading-relaxed text-muted-foreground">{source.attribution}</p>}
        </Section>
      ))}
    </article>
  );
}

/** How a rule or a model made a source's rows: the model and what ran it, the method, when it ran and what it was given. */
function ProducerRows({ producer }: { producer: NonNullable<Source["producer"]> }) {
  const rows: [string, string][] = [
    ...(producer.model ? [["Model", producer.modelVersion ? `${producer.model} ${producer.modelVersion}` : producer.model] as [string, string]] : []),
    ...(producer.provider ? [["Run by", producer.provider] as [string, string]] : []),
    ["Method", `${producer.method}, version ${producer.methodVersion}`],
    ...(producer.ranAt ? [["Ran", producer.ranAt] as [string, string]] : []),
    ["Made from", producer.given],
  ];
  return rows.map(([label, value]) => (
    <TableRow key={label}>
      <TableCell>{label}</TableCell>
      <TableCell className="whitespace-normal">{value}</TableCell>
    </TableRow>
  ));
}

/** A JSON Schema, as indented JSON. */
const json = (value: unknown) => JSON.stringify(value, null, 2);

/**
 * Every model in the dataset, one section each under its short name: what it made and how many rows, the model's full
 * ID and what ran it, the method and its version, when it ran and what each row was made from. A language model's
 * section also shows what makes a run auditable: the prompt as sent, and the JSON Schema its answer was held to. A
 * run's other parameters stay in the dataset and the API: a tokenizer's settings say nothing of how a model reasons.
 * A section's ID is its source's, so the footer links to it with `modelPath`, and it links the source's credit.
 */
export function ModelsPage({ models }: { models: (Source & { rows?: { table: string; rows: number }[] })[] }) {
  if (models.length === 0) return <p className="text-sm text-muted-foreground">No model made any of this dataset.</p>;
  return (
    <article className="flex flex-col gap-10">
      {models.map((source) => {
        const p = source.producer;
        const name = p?.modelName ?? source.name;
        const rows: [string, ReactNode][] = [
          ["Made", <Link href={sourcePath(source.id)}>{source.name}</Link>],
          ...(source.rows && source.rows.length > 0 ? [["Rows", rowCounts(source.rows)] as [string, ReactNode]] : []),
          ...(p?.model ? [["Model", p.modelVersion ? `${p.model} ${p.modelVersion}` : p.model] as [string, ReactNode]] : []),
          ...(p?.provider ? [["Run by", p.provider] as [string, ReactNode]] : []),
          ...(p ? [["Method", `${p.method}, version ${p.methodVersion}`] as [string, ReactNode]] : []),
          ...(p?.ranAt ? [["Ran", p.ranAt] as [string, ReactNode]] : []),
          ...(p ? [["Made from", p.given] as [string, ReactNode]] : []),
        ];
        const request: [string, string][] = [
          ...(p?.prompt ? [["Prompt", p.prompt] as [string, string]] : []),
          ...(p?.outputSchema ? [["Output schema", json(p.outputSchema)] as [string, string]] : []),
        ];
        return (
          <Section key={source.id} id={source.id} title={name}>
            <List label={name}>
              {rows.map(([label, value]) => (
                <TableRow key={label}>
                  <TableCell>{label}</TableCell>
                  <TableCell className="whitespace-normal">{value}</TableCell>
                </TableRow>
              ))}
            </List>
            {request.map(([label, text]) => (
              <figure key={label} aria-label={`${name}: ${label}`} className="flex flex-col gap-1">
                <figcaption className="text-xs text-muted-foreground">{label}</figcaption>
                <pre className="overflow-x-auto rounded-md border p-3 text-xs leading-relaxed whitespace-pre-wrap break-words">{text}</pre>
              </figure>
            ))}
          </Section>
        );
      })}
    </article>
  );
}

/** A model by its short name, linked to its section on the models page. The link reads as plain text until hovered. */
function ModelName({ source }: { source: Source }) {
  return (
    <Link href={modelPath(source.id)} className="whitespace-nowrap no-underline hover:underline">
      {source.producer?.modelName ?? source.name}
    </Link>
  );
}

/** A source's name, linked to its credit on the sources page. The link reads as plain text until hovered. */
function SourceName({ id, sources }: { id: string; sources: Source[] }) {
  return (
    <Link href={sourcePath(id)} className="no-underline hover:underline">
      {sources.find((s) => s.id === id)?.name ?? id}
    </Link>
  );
}

/** A titled part of a page, with a note beside the title: what made the part, say. */
function Section({ id, title, aside, island, children }: { id?: string; title: ReactNode; aside?: ReactNode; island?: boolean; children: ReactNode }) {
  return (
    // With `island`, the section is its list's island: a swap of the list takes the title with it.
    <section id={id} {...(island && listFocus)} className={island ? "flex flex-col gap-3 outline-none" : "flex flex-col gap-3"}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A table of rows, each led by its label, set flush with the text around it. */
function List({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Table aria-label={label} className="[&_td:first-child]:pl-0 [&_td:last-child]:pr-0">
      <TableBody>{children}</TableBody>
    </Table>
  );
}

/** A page's URL with `?page=`, or the `param` given, set, or left out for the first page. Its other parameters stay. */
export function pageHref(path: string, page: number, param = "page"): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  if (page > 1) params.set(param, String(page));
  else params.delete(param);
  const search = params.toString();
  return search ? `${base}?${search}` : base!;
}

/**
 * The page numbers a pager links, in a row of `2 * siblings + 5` slots: the first, the last, and the current page with
 * `siblings` pages either side. Near either end the run of pages reaches further in, so the row keeps its width as the
 * page changes. A run of left-out pages is a gap; a list that fits in the row shows every page.
 */
export function pageNumbers(page: number, last: number, siblings = 2): (number | "gap")[] {
  const slots = 2 * siblings + 5;
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (last <= slots) return range(1, last);
  if (page <= siblings + 3) return [...range(1, slots - 2), "gap", last];
  if (page >= last - siblings - 2) return [1, "gap", ...range(last - slots + 3, last)];
  return [1, "gap", ...range(page - siblings, page + siblings), "gap", last];
}

/** A pager's item, and in which of its three rows it shows: the narrowest phone's, a phone's and the wide row. */
export type PagerItem = { page: number | "gap"; shown: [boolean, boolean, boolean] };

/**
 * Each row's least width in px, and its items' (`components/ui/pagination.tsx`): Previous and Next together, a page
 * number at its least, and the space between items. A page number grows by about 8.6px a digit past two, plus 8px of
 * padding.
 */
const pagerRows = [
  { width: 288, edges: 64, number: 32, space: 2 },
  { width: 320, edges: 64, number: 32, space: 2 },
  { width: 544, edges: 177, number: 36, space: 4 },
];

/**
 * How many siblings each row takes: none, one and two, or fewer where the last page's number is long enough that the
 * row's widest case, near the end, would wrap at the row's least width.
 */
export function pagerSiblings(last: number): [number, number, number] {
  const digits = String(last).length;
  const siblings = pagerRows.map(({ width, edges, number, space }, most) => {
    const long = Math.max(number, 8 + 8.6 * digits);
    let s = most;
    while (s > 0 && edges + 2 * number + (2 * s + 3) * long + (2 * s + 6) * space > width) s--;
    return s;
  });
  return [siblings[0]!, Math.max(siblings[0]!, siblings[1]!), Math.max(siblings[0]!, siblings[1]!, siblings[2]!)];
}

/**
 * A pager's items for every width in one list: `pageNumbers` with each row's siblings. Each narrower row's pages are
 * among the next row's; a gap a narrower row needs where a wider one shows pages is its own item.
 */
export function pagerItems(page: number, last: number): PagerItem[] {
  const [none, one, two] = pagerSiblings(last);
  const rows = [none, one].map((siblings) => new Set(pageNumbers(page, last, siblings)));
  const items: PagerItem[] = pageNumbers(page, last, two).map((p) => ({
    page: p,
    shown: p === "gap" ? [false, false, true] : [rows[0]!.has(p), rows[1]!.has(p), true],
  }));
  // Each run of pages a narrower row leaves out shows one gap in that row: the wide row's gap there, or a new one.
  for (const row of [1, 0]) {
    for (let i = 1; i < items.length; i++) {
      const start = i;
      while (!items[i]!.shown[row]) i++;
      if (i === start) continue;
      const gap = items.slice(start, i).find((item) => item.page === "gap");
      if (gap) gap.shown[row] = true;
      else {
        items.splice(start, 0, { page: "gap", shown: [false, false, false] });
        items[start]!.shown[row] = true;
        i++;
      }
    }
  }
  return items;
}

/** The pager's rows switch at the width of its nav: the second at 20rem, the third at 34rem, where Previous and Next show their names. */
const pagerItemClass = ([none, one, two]: PagerItem["shown"]) =>
  cn(
    !none && "hidden",
    one !== none && (one ? "@min-[20rem]:block" : "@min-[20rem]:hidden"),
    two !== one && (two ? "@min-[34rem]:block" : "@min-[34rem]:hidden"),
  ) || undefined;

/**
 * Links to the other pages of a list, under it. Each is a real URL, which names the page in `param`: `?page=` unless a
 * page has more than one list. Nothing when the list fits on one page.
 */
export function Pager({ label, page, path, param }: { label: string; page: Page; path: string; param?: string }) {
  const last = lastPage(page);
  if (last <= 1) return null;
  const edge = (target: number, enabled: boolean, rel: "prev" | "next") =>
    enabled ? listLink(pageHref(path, target, param), rel) : { "aria-disabled": true, rel };
  return (
    <Pagination aria-label={label}>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious {...edge(page.page - 1, page.page > 1, "prev")} />
        </PaginationItem>
        {pagerItems(page.page, last).map(({ page: p, shown }, i) => (
          <PaginationItem key={p === "gap" ? `gap${i}` : p} className={pagerItemClass(shown)}>
            {p === "gap" ? (
              <PaginationEllipsis />
            ) : (
              <PaginationLink isActive={p === page.page} {...listLink(pageHref(path, p, param))}>
                {p}
              </PaginationLink>
            )}
          </PaginationItem>
        ))}
        <PaginationItem>
          <PaginationNext {...edge(page.page + 1, page.page < last, "next")} />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

/**
 * Why a result matched, when the row doesn't show it: a gloss, meaning or reading other than the one the row leads with,
 * a kanji of the query, a translation other than the one the row shows, or the sense search by meaning found. Nothing
 * for a match the row makes plain.
 */
export function matchReason(result: SearchResult): string | undefined {
  const { text, meaning } = result.match;
  if (text) {
    if (text.how === "part") return "A kanji in the query";
    if (text.route === "gloss" && text.text !== (result.kind === "word" ? result.word.gloss : undefined)) return text.text;
    if (text.route === "meaning" && result.kind === "character" && text.text !== result.character.meanings[0]) return text.text;
    if (text.route === "character-reading") return text.text;
    if (text.route === "translation" && result.kind === "sentence" && text.text !== listedTranslation(result.sentence)?.text) return text.text;
    return undefined;
  }
  if (!meaning) return undefined;
  return meaning.sense ? `By meaning: ${meaning.sense}` : "By meaning";
}

/**
 * A search's results as a node's list (`ListBlock`): its kind, level and reading filters over the stack, then
 * the results, ranked, each node as its row (`NodeRow`) with why it matched under the row when the row doesn't show it,
 * read down the left column first as a node's list is, then one pager. The kind facet counts every name the query matches;
 * the list of every kind keeps the first few. The heading counts what the filters leave, so the list's island is the
 * section with the heading in it: a chip's swap changes the count with the list.
 */
export function SearchPage({ data }: { data: SearchResponse }) {
  const total = data.page.total;
  const all = `/search?q=${encodeURIComponent(data.query)}`;
  return (
    <div className="flex flex-col gap-10">
      {data.query && (
        <Section
          // A search that found nothing has no list to swap, and its page no script.
          island={total > 0 || Boolean(data.filter.kind || data.filter.reading || data.filter.level?.length)}
          title={
            <>
              {total.toLocaleString("en")} {total === 1 ? "result" : "results"} for “
              <span lang={/[^\x00-\x7f]/.test(data.query) ? "ja" : undefined}>{data.query}</span>”
            </>
          }
        >
          <ListBlock
            list={data}
            path={all}
            facets={listFacets(data)}
            orders={false}
            focus={false}
            pager={<Pager label="Result pages" page={data.page} path={wallHref(all, data.filter)} />}
          >
            {data.results.length > 0 && (
              <NodeStack label="Results" column={readingColumn} spanTrailingSingleton={false}>
                {data.results.map((result) => (
                  <NodeRow key={nodeKey(result)} node={result}>
                    {matchReason(result)}
                  </NodeRow>
                ))}
              </NodeStack>
            )}
          </ListBlock>
        </Section>
      )}
    </div>
  );
}

/** `text` with each of `characters` linked to its page. */
export const levelSchemes: Record<string, string> = { jlpt: "JLPT level", ninjal: "NINJAL level" };
// The fine print of a scheme, as a fact's hover title. JLPT levels since 2010 are estimates: the JLPT publishes no
// word or grammar lists.
export const schemeTitles: Record<string, string> = {
  jlpt: "JLPT level, N5 to N1, from unofficial lists: the JLPT publishes none",
  "jlpt-pre2010": "JLPT level on the test's four levels before 2010, 4 the easiest",
  joyo: "In the jōyō kanji table of 2010, the 2,136 kanji the government lists for general use",
  ninjal: "Difficulty in NINJAL's Nihongo Bunkei Database, 5 the easiest to 1 the hardest",
};

// Labels for the character data the dataset has.
export const readingTypes: Record<string, string> = { on: "On", kun: "Kun", nanori: "Nanori (names)" };
export const characterSchemes: Record<string, string> = {
  strokes: "Strokes",
  grade: "Grade",
  "jlpt-pre2010": "JLPT level",
  joyo: "Official list",
};
// The one level of the jōyō table's scheme: a kanji that has it is in the set.
const listLevels: Record<string, string> = { jōyō: "Jōyō" };
// KANJIDIC2's grade codes: school years 1 to 6, then the rest of the jōyō and the jinmeiyō kanji. A value fits a
// well's fact row on one line; `gradeTitles` holds the longer form.
const gradeLevels: Record<string, string> = {
  "8": "Jōyō, secondary school",
  "9": "Jinmeiyō",
  "10": "Jinmeiyō variant",
};
const gradeTitles: Record<string, string> = { "10": "Jinmeiyō variant of a jōyō kanji" };
export const languageNames: Record<string, string> = { en: "English", ja: "Japanese" };
// Each source's variant types, as a page names what a form is to the character: Unihan's fields, KANJIDIC2's one type.
export const variantKinds: Record<string, string> = {
  kJapaneseOldVariant: "Japanese old form",
  kJapaneseNewVariant: "Japanese new form",
  kTraditionalVariant: "Traditional",
  kSimplifiedVariant: "Simplified",
  kZVariant: "Same character",
  kSemanticVariant: "Same meaning",
  kSpecializedSemanticVariant: "Same meaning in part",
  variant: "Variant",
};

// The kinds that say only that two characters share a meaning, or are loosely variants: a caption leaves them out when a
// stronger kind names the form.
const looseVariants = new Set(["kSemanticVariant", "kSpecializedSemanticVariant", "variant"]);

/**
 * A variant's kinds as labels, each once: Unihan and KANJIDIC2 can call one form two things, or the same. A form that
 * is the same character in another shape is named by those kinds alone: 會 is 会's "Japanese old form · Traditional".
 */
export function variantLabels(kinds: VariantKind[]): string[] {
  const strong = kinds.filter((k) => !looseVariants.has(k.type));
  return [...new Set((strong.length > 0 ? strong : kinds).map((k) => variantKinds[k.type] ?? k.type))];
}

/**
 * The language tag a form is drawn in, so the browser picks its glyph: a form that is only a Chinese one is marked as
 * Chinese, and any other keeps the page's.
 */
export function variantLang(kinds: VariantKind[], lang: string): string {
  const types = new Set(kinds.map((k) => k.type));
  if (types.has("kJapaneseOldVariant") || types.has("kJapaneseNewVariant")) return lang;
  if (types.has("kSimplifiedVariant")) return "zh-Hans";
  if (types.has("kTraditionalVariant")) return "zh-Hant";
  return lang;
}

export function factValue(scheme: string, value: string): string {
  if (scheme === "grade") return gradeLevels[value] ?? `School year ${value}`;
  if (scheme === "joyo") return listLevels[value] ?? value;
  return value;
}

/** A character's stroke count or level as a well's fact: its plain label, its value, and the fine print on hover. */
export function characterFact({ scheme, value }: { scheme: string; value: string }): Fact {
  return {
    label: characterSchemes[scheme] ?? scheme,
    value: factValue(scheme, value),
    title: (scheme === "grade" ? gradeTitles[value] : undefined) ?? schemeTitles[scheme],
  };
}

/**
 * One grammar point: its difficulty, then one list of its explanations, the words it's built on and those that spell it,
 * the characters it's written with, the grammar points whose explanations link it, and the sentences that use it,
 * whichever source each has, the pattern marked.
 */
export function GrammarPointPage({ point, url }: { point: GrammarPoint; url: URL }) {
  const lang = point.language;
  const path = url.pathname + url.search;
  const d = point.difficulty;
  // Its source points' levels, each scheme's once, as a word page's levels show: a fact under the graph. The footer
  // credits each source's level.
  const schemes = [...new Set(point.members.flatMap((m) => m.levels.map((l) => l.scheme)))];
  const levelFacts = schemes.map((scheme) => {
    const held = point.members.flatMap((m) => m.levels.filter((l) => l.scheme === scheme)).toSorted((a, b) => a.rank - b.rank);
    return { label: levelSchemes[scheme] ?? scheme, value: [...new Set(held.map((l) => l.level))].join(", "), title: schemeTitles[scheme] };
  });
  // Every point has the well: its level, or that it has none.
  return (
    <NodeLayout
      label={`About ${point.pattern}`}
      header={
        <>
          <h1 lang={lang} className="pt-2 text-5xl font-medium">
            {point.pattern}
          </h1>
          {point.summary && <MeaningLead meanings={[point.summary]} size="md" className="pt-3" />}
        </>
      }
      lead={
        <WellSection label="Difficulty">
          {/* Its own rating, from its source points' easiest level, among its language's grammar points. Many share a
              rating, so it sits in the middle of those that do, and no rank shows. */}
          {d ? (
            <RatingPanel rating={d} level={d.level} share={(d.rank - 1 + d.tied / 2) / d.total} noun="grammar points" />
          ) : (
            <FactList facts={[{ label: "Difficulty", value: "Not rated" }]} />
          )}
          <FactList facts={levelFacts} />
        </WellSection>
      }
    >
      {/* One list of everything around it: its explanations, each across both columns, the words it's
          built on and those that spell it, its characters, the points whose explanations link it, and its sentences.
          The footer credits the model or rule that wrote each explanation. */}
      {point.list && (
        <ListBlock
          list={point.list}
          path={path}
          facets={listFacets(point.list, lang)}
          context={{ lang, explanations: point.explanations, here: url.pathname }}
          pager={<Pager label="List pages" page={point.list.page} path={wallHref(path, point.list.filter)} />}
        />
      )}
    </NodeLayout>
  );
}
