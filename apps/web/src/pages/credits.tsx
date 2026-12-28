import type { ReactNode } from "react";
import { licenses, modelPath, sourcePath, type Source } from "../api.ts";
import { Link } from "../components/ui/link.tsx";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../components/ui/table.tsx";
import { languageName, modelName, modelTasks, runDate, shortRunDate, sourceGroups, type Credit } from "../credits.ts";
import { highlight, type CodeKind } from "../highlight.ts";
import { cn } from "../lib/utils.ts";
import { modelsPath, sourcesPath } from "../links.ts";

/** A list of links in the side column, under its heading when the page has more than one list. */
interface NavGroup {
  title?: string;
  items: { href: string; label: string; current: boolean }[];
}

/** An index: its title, then its tables. */
function Index({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </div>
  );
}

/** A table of an index's entries. Its columns have the same widths in every table, so a page with several lines them up. */
function IndexTable({ label, columns, children }: { label: string; columns: [string, string, string]; children: ReactNode }) {
  return (
    <Table aria-label={label} className="table-fixed">
      <TableHeader>
        <TableRow>
          {columns.map((column, i) => (
            <TableHead key={column} scope="col" className={cn(cell, "font-normal text-muted-foreground", ["w-[35%] sm:w-[42%]", "w-[38%] sm:w-[33%]", "w-[27%] sm:w-[25%]"][i])}>{column}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      {children}
    </Table>
  );
}

const cell = "[overflow-wrap:anywhere] first:pl-0 last:pr-0";
const rowHead = cn(cell, "h-auto py-2 align-top whitespace-normal");
const entryLink = "no-underline hover:underline";

/**
 * An entry's page: every other entry in the side column, the current one marked. The column scrolls by itself, so a long
 * list leaves the entry in place. A narrow screen has a link to the index instead.
 */
function Entry({ index, groups, title, children }: {
  index: { href: string; label: string };
  groups: NavGroup[];
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-12">
      <nav aria-label={index.label} className="text-sm lg:sticky lg:top-8 lg:max-h-[calc(100dvh-4rem)] lg:self-start lg:overflow-y-auto">
        <Link href={index.href} className="text-muted-foreground no-underline hover:text-foreground lg:block lg:px-2 lg:pb-3">
          <span aria-hidden="true">← </span>
          {index.label}
        </Link>
        {groups.map((group, i) => (
          <div key={group.title ?? i} className="hidden pb-4 lg:block">
            {group.title && <p className="px-2 pb-1 text-xs text-muted-foreground">{group.title}</p>}
            <ul>
              {group.items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={item.current ? "true" : undefined}
                    className="block rounded-md px-2 py-1 no-underline hover:bg-accent focus-visible:-outline-offset-2 aria-[current]:bg-accent"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <article className="flex min-w-0 flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children}
      </article>
    </div>
  );
}

/** What is known of an entry, each fact under its label on a narrow screen and beside it on a wide one. */
function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="text-sm">
      {facts.map(([label, value]) => (
        <div key={label} className="grid gap-x-6 gap-y-0.5 border-t py-2.5 sm:grid-cols-[6rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The rows a source made, the most first, a line per table. A table reads as words: `sense_vector` is "sense vector". */
function RowCounts({ rows }: { rows: { table: string; rows: number }[] }) {
  return (
    <ul>
      {rows.map(({ table, rows: count }) => (
        <li key={table}><span className="tabular-nums">{count.toLocaleString("en")}</span> {table.replaceAll("_", " ")}</li>
      ))}
    </ul>
  );
}

// What a page's plain label leaves out about a source's rows, by its ID: the fine print the label sends the reader here for.
const sourceNotes: Record<string, string> = {
  kanjidic2: "Its JLPT levels are the test's four levels before 2010, 4 the easiest, not the N5 to N1 of today.",
};

/** A corpus's languages, the one with the most sentences first: "249,021 Japanese, 238,164 English". */
const languageList = (sentences: NonNullable<Credit["sentences"]>) =>
  sentences.map(({ language, count }) => sentenceCount(language, count)).join(", ");

const sentenceCount = (language: string, count: number) => `${count.toLocaleString("en")} ${languageName(language)}`;

const licenseLabel = (source: Source) => licenses[source.license]?.name ?? source.license;

/** How a source's rows were made: by which model and method, from what, and how many. */
function madeFacts(source: Credit): [string, ReactNode][] {
  const p = source.producer;
  const note = sourceNotes[source.id];
  return [
    ...(source.kind === "model" ? [] : [["Made by", source.kind === "rule" ? "Derived by a rule" : "Stated by the source"] as [string, ReactNode]]),
    ...(p?.model ? [["Model", p.modelVersion ? `${p.model} ${p.modelVersion}` : p.model] as [string, ReactNode]] : []),
    ...(p?.provider ? [["Run by", p.provider] as [string, ReactNode]] : []),
    ...(p ? [["Method", `${p.method}, version ${p.methodVersion}`] as [string, ReactNode]] : []),
    ...(p ? [["Made from", p.given] as [string, ReactNode]] : []),
    ...(p?.ranAt ? [["Ran", runDate(p.ranAt)] as [string, ReactNode]] : []),
    ...(source.sentences ? [["Sentences", languageList(source.sentences)] as [string, ReactNode]] : []),
    ...(source.rows && source.rows.length > 0 ? [["Rows", <RowCounts rows={source.rows} />] as [string, ReactNode]] : []),
    ...(note ? [["Note", note] as [string, ReactNode]] : []),
  ];
}

/** Which version of a source this is, and what its license asks for. */
function licenseFacts(source: Credit): [string, ReactNode][] {
  return [
    ["Version", source.version],
    ["Website", <Link href={source.url} className="break-all">{source.url}</Link>],
    ["License", source.licenseUrl ? <Link href={source.licenseUrl}>{licenseLabel(source)}</Link> : licenseLabel(source)],
    ...(source.attribution ? [["Credit", source.attribution] as [string, ReactNode]] : []),
  ];
}

const codeColors: Record<CodeKind, string> = {
  heading: "font-semibold text-code-heading",
  input: "text-code-input",
  key: "text-code-key",
  literal: "text-code-literal",
  punctuation: "text-code-punctuation",
  string: "text-code-string",
  tag: "text-code-tag",
};

/** A prompt or JSON, coloured by what each part is. */
function Code({ text, language, className }: { text: string; language: "json" | "prompt"; className?: string }) {
  return (
    <pre className={cn("overflow-x-auto rounded-md border p-3 text-xs leading-relaxed whitespace-pre-wrap break-words", className)}>
      {highlight(text, language).map((run, i) => (run.kind ? <span key={i} className={codeColors[run.kind]}>{run.text}</span> : run.text))}
    </pre>
  );
}

/**
 * Every task a model did in the dataset, with the models that did it and when. With `current`, that task's page as one
 * model did it: the model, what it was given and the method that ran it, and for a language model the prompt as sent and
 * the JSON Schema its answer was held to. A record credits the source it came from, so it leads here. Other parameters
 * stay in the dataset: a tokenizer's settings say nothing of how a model reasons. A model's ID in the index is its
 * source's, so a link to `/models#<id>` lands on it.
 */
export function ModelsPage({ models, current }: { models: Credit[]; current?: string }) {
  const tasks = modelTasks(models);
  const task = tasks.find((item) => item.models.some(({ id }) => id === current));
  const source = task?.models.find(({ id }) => id === current);
  if (!task || !source) {
    return (
      <Index title="Models">
        {tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No model made any of this dataset.</p>
        ) : (
          <IndexTable label="Models by task" columns={["Task", "Model", "Ran"]}>
            {tasks.map((item) => (
              <TableBody key={item.name} className="not-last:[&_tr:last-child]:border-b">
                {item.models.map((model, i) => (
                <TableRow key={model.id} id={model.id} className={cn("target:bg-accent", i < item.models.length - 1 && "border-b-0")}>
                  {i === 0 && (
                    <TableHead scope={item.models.length > 1 ? "rowgroup" : "row"} rowSpan={item.models.length} className={rowHead}>
                      <Link href={modelPath(model.id)} className={entryLink}>{item.name}</Link>
                    </TableHead>
                  )}
                  <TableCell className={cn(cell, "first:pl-2")}><Link href={modelPath(model.id)} className="no-underline hover:underline">{modelName(model)}</Link></TableCell>
                  <TableCell className={cn(cell, "text-muted-foreground")}>{model.producer?.ranAt && shortRunDate(model.producer.ranAt)}</TableCell>
                </TableRow>
                ))}
              </TableBody>
            ))}
          </IndexTable>
        )}
      </Index>
    );
  }
  const p = source.producer;
  return (
    <Entry
      index={{ href: modelsPath, label: "Models" }}
      groups={[{ items: tasks.map((item) => ({ href: modelPath(item.models[0]!.id), label: item.name, current: item === task })) }]}
      title={task.name}
    >
      {task.models.length > 1 ? (
        <nav aria-label="Models that did this task" className="-mb-6 flex flex-wrap gap-x-5 text-sm">
          {task.models.map((item) => (
            <Link
              key={item.id}
              href={modelPath(item.id)}
              aria-current={item.id === source.id ? "page" : undefined}
              className="border-b-2 border-transparent py-2 text-muted-foreground no-underline hover:text-foreground aria-[current]:border-foreground aria-[current]:text-foreground"
            >
              {modelName(item)}
            </Link>
          ))}
        </nav>
      ) : (
        <p className="-mt-4 text-muted-foreground">{modelName(source)}</p>
      )}
      <Facts facts={madeFacts(source)} />
      {p?.prompt && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Prompt</h2>
          <Code text={p.prompt} language="prompt" />
        </section>
      )}
      {p?.outputSchema && (
        <details className="flex flex-col gap-3">
          <summary className="w-fit text-lg font-semibold tracking-tight">Output schema</summary>
          <Code text={JSON.stringify(p.outputSchema, null, 2)} language="json" className="mt-3" />
        </details>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Version and license</h2>
        <Facts facts={licenseFacts(source)} />
      </section>
    </Entry>
  );
}

/**
 * Every source no model made, with its license, and a link to the models page for the rest. A corpus shows its languages. With `current`,
 * that source's page: the acknowledgement and license it asks for, what made its rows and how many it made per table.
 */
export function SourcesPage({ sources, current }: { sources: Credit[]; current?: string }) {
  const groups = sourceGroups(sources);
  const source = groups.flatMap((group) => group.sources).find(({ id }) => id === current);
  const tasks = modelTasks(sources.filter(({ kind }) => kind === "model")).length;
  if (!source) {
    return (
      <Index title="Sources">
        {groups.map((group) => (
          <section key={group.title} className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold tracking-tight">{group.title}</h2>
            <IndexTable label={group.title} columns={["Source", group.sources.some(({ sentences }) => sentences?.length) ? "Sentences" : "Version", "License"]}>
              <TableBody>
              {group.sources.map((item) => (
                <TableRow key={item.id} id={item.id} className="target:bg-accent">
                  <TableHead scope="row" className={rowHead}><Link href={sourcePath(item.id)} className={entryLink}>{item.name}</Link></TableHead>
                  <TableCell className={cn(cell, "text-muted-foreground")}>
                    {item.sentences?.length ? (
                      <ul>{item.sentences.map(({ language, count }) => <li key={language}>{sentenceCount(language, count)}</li>)}</ul>
                    ) : (
                      item.version
                    )}
                  </TableCell>
                  <TableCell className={cn(cell, "text-muted-foreground")}>{licenseLabel(item)}</TableCell>
                </TableRow>
              ))}
              </TableBody>
            </IndexTable>
          </section>
        ))}
        {tasks > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold tracking-tight">Made by a model</h2>
            <p className="text-sm"><Link href={modelsPath}>{tasks === 1 ? "1 task" : `${tasks} tasks`}</Link></p>
          </section>
        )}
      </Index>
    );
  }
  return (
    <Entry
      index={{ href: sourcesPath, label: "Sources" }}
      groups={groups.map((group) => ({
        title: group.title,
        items: group.sources.map(({ id, name }) => ({ href: sourcePath(id), label: name, current: id === source.id })),
      }))}
      title={source.name}
    >
      <Facts facts={[...madeFacts(source), ...licenseFacts(source)]} />
    </Entry>
  );
}
