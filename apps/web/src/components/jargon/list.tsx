import { lastPage, type GrammarExplanation, type ListedNode, type NodeListFilter, type NodeListItem, type NodeListFacets, type Page } from "@jargon/db";
import { createElement, type ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu.tsx";
import { selectedLevels, toggleLevel } from "../../levels.ts";
import { NodeResult, nodeKey } from "./results.tsx";

const kinds = {
  word: "Words", name: "Names", character: "Characters", grammar: "Grammar",
  sentence: "Sentences", form: "Forms", explanation: "Explanations",
} as const;

export const listFrameId = "node-list";

export function ListFrame({ children }: { children: ReactNode }) {
  // The same response supplies the list and its attribution. Ordinary links open full documents.
  return createElement("turbo-frame", {
    id: listFrameId,
    target: "_top",
    className: "block",
    "data-turbo": "false",
    "data-controller": "list",
    "data-action": "turbo:frame-load->list#focus",
  }, children);
}

export function listHref(url: URL, changes: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams(url.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) params.delete(key);
    else params.set(key, String(value));
  }
  const query = params.toString();
  return url.pathname + (query ? `?${query}` : "");
}

function Facet({
  label, options, url, frame,
}: {
  label: string;
  options: { text: string; count: number; active: boolean; change: Record<string, string | undefined> }[];
  url: URL;
  frame?: string;
}) {
  if (options.length < 2 && options.every((option) => option.active)) return null;
  return (
    <div aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(({ text, count, active, change }) => (
        <a key={text} href={listHref(url, { ...change, page: undefined })}
          aria-current={active || undefined}
          data-turbo={frame ? "true" : undefined} data-turbo-frame={frame} data-turbo-action={frame ? "advance" : undefined}
          className={`rounded-full border px-2.5 py-1 text-xs ${active ? "border-chip-border bg-chip" : "hover:bg-accent"}`}>
          {text} <span className="text-muted-foreground tabular-nums">{count.toLocaleString("en")}</span>
        </a>
      ))}
    </div>
  );
}

function ListFacets({
  facets, filter, url, frame,
}: {
  facets: NodeListFacets;
  filter: NodeListFilter;
  url: URL;
  frame?: string;
}) {
  const levels = selectedLevels(filter.level);
  return (
    <nav aria-label="Filters" className="space-y-2">
      <Facet label="Kind" url={url} frame={frame} options={[
        { text: "All kinds", count: facets.kind.all, active: !filter.kind, change: { kind: undefined, order: undefined } },
        ...facets.kind.values.map(({ value, count }) => ({
          text: kinds[value], count, active: filter.kind === value, change: { kind: value, order: undefined },
        })),
      ]} />
      <Facet label="Level" url={url} frame={frame} options={[
        { text: "All levels", count: facets.level.all, active: levels.length === 0, change: { level: undefined } },
        ...facets.level.values.map(({ value, count }) => ({
          text: `Level ${value}`, count, active: levels.includes(value),
          change: { level: toggleLevel(levels, value).join(",") || undefined },
        })),
      ]} />
      <Facet label="Reading" url={url} frame={frame} options={[
        { text: "All readings", count: facets.reading.all, active: !filter.reading, change: { reading: undefined } },
        ...facets.reading.values.map(({ value, count }) => ({
          text: value, count, active: filter.reading === value, change: { reading: value },
        })),
      ]} />
    </nav>
  );
}

const orders = [{ value: "ranked", label: "Relevance" }, { value: "easy", label: "Difficulty" }, { value: "source", label: "Source order" }] as const;

function Sort({ url, frame, order }: { url: URL; frame: string; order: NodeListFilter["order"] }) {
  const current = orders.find((item) => item.value === order) ?? orders[0];
  return (
    <DropdownMenu className="self-start">
      <DropdownMenuTrigger className="rounded-md border px-3 py-1 text-sm hover:bg-accent">Sort by {current.label.toLowerCase()}</DropdownMenuTrigger>
      <DropdownMenuContent>
        {orders.map(({ value, label }) => (
          <DropdownMenuItem key={value} asChild>
            <a href={listHref(url, { order: value === "ranked" ? undefined : value, page: undefined })}
              data-turbo="true" data-turbo-frame={frame} data-turbo-action="advance" aria-current={value === current.value || undefined}>{label}</a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Pager({ page, url, frame }: { page: Page; url: URL; frame?: string }) {
  const last = lastPage(page);
  if (last <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-center gap-4 text-sm">
      {page.page > 1 && <a rel="prev" href={listHref(url, { page: page.page === 2 ? undefined : page.page - 1 })}
        data-turbo={frame ? "true" : undefined} data-turbo-frame={frame} data-turbo-action={frame ? "advance" : undefined}>Previous</a>}
      <span aria-current="page">Page {page.page} of {last}</span>
      {page.page < last && <a rel="next" href={listHref(url, { page: page.page + 1 })}
        data-turbo={frame ? "true" : undefined} data-turbo-frame={frame} data-turbo-action={frame ? "advance" : undefined}>Next</a>}
    </nav>
  );
}

export function ResultList({ items, filter, facets, page, url, frame, empty, explanations }: {
  items: readonly (ListedNode | NodeListItem)[];
  explanations?: readonly GrammarExplanation[];
  filter: NodeListFilter;
  facets: NodeListFacets;
  page: Page;
  url: URL;
  frame?: string;
  empty: string;
}) {
  return (
    <div className="flex flex-col gap-4" role={frame ? "region" : undefined}
      aria-label={frame ? "Related results" : undefined} tabIndex={frame ? -1 : undefined}
      data-list-target={frame ? "results" : undefined}>
      <ListFacets facets={facets} filter={filter} url={url} frame={frame} />
      {frame && filter.kind && facets.kind.values.length > 0 && <Sort url={url} frame={frame} order={filter.order} />}
      {items.length > 0 ? (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
          {items.map((node) => <NodeResult node={node} key={nodeKey(node)} explanations={explanations} />)}
        </ul>
      ) : <p className="text-muted-foreground">{empty}</p>}
      <Pager page={page} url={url} frame={frame} />
    </div>
  );
}
