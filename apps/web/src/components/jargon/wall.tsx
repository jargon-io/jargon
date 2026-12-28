// A node page's one list: every item around a word, a character or a grammar point, of every
// kind, in the order the server ranked it, with its facets above it as links and one pager under it, which Turbo swaps in place with its credits. Each item is its kind's row from `rows.tsx`; an
// item larger than a row, a specimen, spans both columns of the stack.
import { cloneElement, type ReactElement, type ReactNode } from "react";
import type { EntryParts, GrammarExplanation, NodeList, NodeListFilter, NodeListItem, NodeListKind } from "../../api.ts";
import { ExplanationBody } from "./explanation.tsx";
import { LevelFilter, levelFilterLabel } from "./level-filter.tsx";
import { CharacterRow, FormRow, GrammarRow, NodeStack, SentenceRow, WordRow, wideColumn } from "./rows.tsx";
import { MarkJapanese, ReadingGroup } from "./text.tsx";

/** What each kind is called in the kind facet. */
export const kindLabels: Record<NodeListKind, string> = {
  explanation: "Explanations",
  form: "Forms",
  grammar: "Grammar",
  word: "Words",
  name: "Names",
  character: "Kanji",
  sentence: "Sentences",
};

/**
 * A filter as its page's query: `?kind=`, `?level=`, `?reading=`, `?order=` and `?page=`, in that order, the defaults
 * left out. One `?page=` pages the whole list; a facet's link drops it, so a new filter starts at its first page.
 * `path` may hold a query of its own, which is kept.
 */
export function wallHref(path: string, filter: NodeListFilter, page = 1): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  for (const p of ["kind", "level", "reading", "order", "page"]) params.delete(p);
  if (filter.kind) params.set("kind", filter.kind);
  if (filter.level?.length) params.set("level", filter.level.join(","));
  if (filter.reading) params.set("reading", filter.reading);
  // An order other than rank belongs to one kind.
  if (filter.kind && filter.order && filter.order !== "ranked") params.set("order", filter.order);
  if (page > 1) params.set("page", String(page));
  const search = params.toString();
  return search ? `${base}?${search}` : base!;
}

/** One value of a facet as a chip: what it's called, the filter its link sets, how many items it leaves, and whether it's set. */
export interface FacetValue {
  label: string;
  filter: NodeListFilter;
  count: number;
  current: boolean;
}

/** A facet as a group of chips, "All" first. */
export interface Facet {
  label: string;
  /** The language of its values' text: a reading's, or English. */
  lang?: string;
  values: FacetValue[];
}

/**
 * A list's kind and reading chips. Each value counts the items it would leave with the other facets as they are.
 * The current value stays visible at zero items. `readingGroups` splits the reading facet by type,
 * as a kanji's on and kun readings: each group its own row of chips, with the readings it names.
 */
export function listFacets(list: Pick<NodeList, "filter" | "facets">, lang = "ja", readingGroups?: { label: string; readings: string[] }[]): Facet[] {
  const { filter, facets } = list;
  const set = (key: "kind" | "reading", value: string | undefined): NodeListFilter => {
    const next: NodeListFilter = { ...filter };
    if (value === undefined) delete next[key];
    else Object.assign(next, { [key]: value });
    // A kind chosen or cleared starts in rank order: the other orders belong to one kind.
    if (key === "kind") delete next.order;
    return next;
  };
  const facet = (key: "kind" | "reading", name: (value: string) => string): FacetValue[] => {
    const { all, values } = facets[key];
    const listed = values.map(({ value, count }) => ({ label: name(value), filter: set(key, value), count, current: filter[key] === value }));
    const current = filter[key];
    if (current !== undefined && !values.some((v) => v.value === current)) listed.push({ label: name(current), filter: set(key, current), count: 0, current: true });
    return [{ label: "All", filter: set(key, undefined), count: all, current: current === undefined }, ...listed];
  };
  // The kinds show while there's one: choosing it is the way to its orders.
  const kinds: Facet = { label: "Kind", lang: "en", values: facet("kind", (k) => kindLabels[k as NodeListKind]) };
  const [all, ...values] = facet("reading", String);
  // The node's readings show while any names an item, one alone too: on a kanji's page they're where its readings are.
  // Split into groups, a value no group names (a reading the page's bound cut) goes in a last group of its own, and
  // "All" heads the first group that shows: the groups are one facet.
  const grouped = readingGroups
    ? [
        ...readingGroups.map((g) => ({ label: g.label, values: values.filter((v) => g.readings.includes(v.label)) })),
        { label: "Reading", values: values.filter((v) => !readingGroups.some((g) => g.readings.includes(v.label))) },
      ].filter((g) => g.values.length > 0)
    : values.length > 0
      ? [{ label: "Reading", values }]
      : [];
  const readings: Facet[] = grouped.map((g, i) => ({ label: g.label, lang, values: i === 0 ? [all!, ...g.values] : g.values }));
  return [...(kinds.values.length > 1 ? [kinds] : []), ...readings];
}

/** The orders a list of one kind takes, and what each chip says. */
export function orderChoices(): { label: string; order: NonNullable<NodeListFilter["order"]> }[] {
  return [
    { label: "Best match", order: "ranked" },
    { label: "Easiest first", order: "easy" },
    { label: "Source order", order: "source" },
  ];
}

/**
 * The facets as chips and a level dropdown, each choice a link with its count. With one kind
 * chosen, the orders it can take follow, unless `orders` is false: its rank, easiest first, and its own list's order.
 * On a phone they fold, closed, behind what's set and the count, so the list starts on the first screen.
 */
export function WallFacets({ facets, list, path, orders = true }: {
  facets: Facet[];
  list: Pick<NodeList, "filter" | "facets" | "page">;
  path: string;
  orders?: boolean;
}) {
  const { filter, facets: { level }, page: { total } } = list;
  const selected = filter.level ?? [];
  const showLevel = level.values.length > 1 || selected.length > 0;
  const kindFacet = facets.find((f) => f.label === "Kind");
  const readings = facets.filter((f) => f !== kindFacet);
  const chips = (f: Facet) => (
    <ReadingGroup
      key={f.label}
      label={f.label}
      readings={f.values.map((v) => ({ text: v.label, href: wallHref(path, v.filter), current: v.current, count: v.count }))}
      lang={f.lang ?? "en"}
      noun="items"
      frame
    />
  );
  const kind = orders ? filter.kind : undefined;
  const groups = (
    <>
      {kindFacet && chips(kindFacet)}
      {showLevel && <LevelFilter values={level.values} selected={selected} href={(level) => wallHref(path, { ...filter, level })} />}
      {readings.map(chips)}
      {kind && kind !== "explanation" && (
        <ReadingGroup
          label="Order"
          frame
          lang="en"
          readings={orderChoices().map((o) => ({ text: o.label, href: wallHref(path, { ...filter, order: o.order }), current: (filter.order ?? "ranked") === o.order }))}
        />
      )}
    </>
  );
  if (facets.length === 0 && !showLevel && !kind) return null;
  const current = (f: Facet) => f.values.filter((v) => v.label !== "All" && v.current).map((v) => v.label);
  const set = [
    ...(kindFacet ? current(kindFacet) : []),
    ...(selected.length ? [levelFilterLabel(selected)] : []),
    ...readings.flatMap(current),
  ];
  return (
    <>
      <details data-list-filters="phone" className="rounded-md border md:hidden">
        <summary className="px-3 py-2 text-sm">{`Filters: ${set.length > 0 ? set.join(", ") : "all"} · ${total.toLocaleString("en")} items`}</summary>
        <nav aria-label="Filters" className="flex flex-wrap gap-x-8 gap-y-3 border-t px-3 py-3">
          {groups}
        </nav>
      </details>
      <nav data-list-filters="desktop" aria-label="Filters" className="hidden flex-wrap gap-x-8 gap-y-3 md:flex">
        {groups}
      </nav>
    </>
  );
}

/** A grammar point's explanation at full width: Jargon's markup, or paragraphs. */
export function ExplanationItem({ explanation: e, here }: { explanation: GrammarExplanation; here?: string }) {
  return (
    <section aria-label={e.heading} className="flex flex-col gap-3 py-3">
      {e.format === "jargon" ? (
        e.nodes && <ExplanationBody body={e.text} nodes={e.nodes} lang={e.language} {...(here && { here })} />
      ) : (
        <div lang={e.language} className="flex flex-col gap-3 leading-relaxed">
          {e.text.split("\n\n").map((paragraph, i) => (
            <p key={i} className="whitespace-pre-line">
              <MarkJapanese text={paragraph} />
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

/** What a list's rows need from the page beyond the items: the readings for furigana, a word's forms as the analyzer splits them, a point's explanations. */
export interface WallContext {
  lang?: string;
  characterReadings?: Record<string, string[]>;
  tokenized?: EntryParts[];
  explanations?: GrammarExplanation[];
  /** The page's own path, which an explanation's links to the page leave out. */
  here?: string;
}

/** The key a list gives an item's row. */
export function itemKey(item: NodeListItem): string {
  switch (item.kind) {
    case "word":
    case "name":
      return `${item.kind}/${item.word.sourceId}/${item.word.ref}`;
    case "character":
      return `character/${item.character.text}`;
    case "grammar":
      return `grammar/${item.grammar.slug}`;
    case "sentence":
      return `sentence/${item.sentence.sourceId}/${item.sentence.ref}`;
    case "form":
      return `form/${item.form.text}`;
    case "explanation":
      return `explanation/${item.explanation.sourceId}/${item.explanation.ref}`;
  }
}

/** One item as its kind draws it, or nothing for an explanation the page doesn't hold. */
export function WallEntry({ item, context }: { item: NodeListItem; context?: WallContext }): ReactNode {
  return entryRow(item, context);
}

/** An item's row itself, which a stack measures to decide whether it spans (`rowLines`). */
function entryRow(item: NodeListItem, context: WallContext = {}): ReactElement | null {
  const { lang = "ja", characterReadings, tokenized, explanations, here } = context;
  switch (item.kind) {
    case "word":
    case "name":
      return <WordRow word={item.word} rating={item.rating} {...(characterReadings && { characters: characterReadings })} />;
    case "character":
      return <CharacterRow character={item.character} rating={item.rating} />;
    case "grammar":
      return <GrammarRow point={item.grammar} rating={item.rating} />;
    case "sentence":
      return <SentenceRow sentence={{ ...item.sentence, ...(item.rating !== undefined && { rating: item.rating }) }} />;
    case "form": {
      const split = tokenized?.find((t) => t.text === item.form.text);
      return <FormRow form={item.form} lang={lang} {...(characterReadings && { characterReadings })} {...(split && { tokenized: split })} />;
    }
    case "explanation": {
      const e = explanations?.find((x) => x.sourceId === item.explanation.sourceId && x.ref === item.explanation.ref);
      return e ? <ExplanationItem explanation={e} {...(here && { here })} /> : null;
    }
  }
}

/**
 * The list: one stack filled row by row, so place 2 sits beside place 1 on a wide screen. A specimen spans both columns,
 * and so does a row too long for one (`NodeStack`). A phone reads the same order in one column.
 */
export function NodeWall({ items, label = "Around it", column = wideColumn, context }: { items: NodeListItem[]; label?: string; column?: number; context?: WallContext }) {
  const drawn = items.flatMap((item) => {
    const row = entryRow(item, context);
    return row ? [{ item, row: cloneElement(row, { key: itemKey(item) }) }] : [];
  });
  if (drawn.length === 0) return null;
  return (
    <NodeStack label={label} fill="rows" column={column} span={drawn.map(({ item }) => item.kind === "explanation")}>
      {drawn.map(({ row }) => row)}
    </NodeStack>
  );
}

/**
 * What makes an element the root of the list's island, which swaps what's in it in place of a facet's or the pager's
 * full load, and focuses it after: the list, and anything beside it that says what the list holds.
 */
export const listFocus = { "data-list-target": "results", tabIndex: -1 } as const;

/**
 * A node's list where its page sets it: the facets, the list and, under it, the pager the page passes. The one place
 * a page's list is laid out, so a new layout for the well changes it here. Search passes its own rows as
 * `children`, each with why it matched under it, and no orders. Its root is the list's island (`nodeListIsland`),
 * unless `island` is false: then an element around it is, as search's section, whose heading counts the list.
 */
export function ListBlock({
  list,
  path,
  facets,
  column,
  context,
  pager,
  orders,
  focus = true,
  children,
}: {
  list: Pick<NodeList, "filter" | "facets" | "page"> & { items?: NodeListItem[] };
  /** The page's path, with any query the list's links keep. */
  path: string;
  facets: Facet[];
  column?: number;
  context?: WallContext;
  pager?: ReactNode;
  orders?: boolean;
  focus?: boolean;
  children?: ReactNode;
}) {
  // A node with nothing around it has no list, and no facets over one.
  if (list.page.total === 0 && !list.filter.kind && !list.filter.reading && !list.filter.level?.length) return null;
  const rows = children ?? (list.items && list.items.length > 0 && <NodeWall items={list.items} {...(column !== undefined && { column })} {...(context && { context })} />);
  return (
    <section {...(focus && listFocus)} className={focus ? "flex flex-col gap-6 outline-none" : "flex flex-col gap-6"}>
      <WallFacets facets={facets} list={list} path={path} {...(orders !== undefined && { orders })} />
      {list.page.total > 0 && rows ? (
        rows
      ) : (
        <p className="text-sm text-muted-foreground">Nothing matches these filters.</p>
      )}
      {pager}
    </section>
  );
}
