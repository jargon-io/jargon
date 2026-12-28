import type { ReactNode } from "react";
import { licenses, modelPath, sourcePath, type Source } from "../api.ts";
import { Link } from "../components/ui/link.tsx";
import { languageName, modelName, modelTasks, runDate, sourceGroups, type Credit } from "../credits.ts";
import { cn } from "../lib/utils.ts";
import { modelsPath, sourcesPath } from "../links.ts";

/** A list of links in the side column, under its heading when the page has more than one list. */
interface NavGroup {
  title?: string;
  items: { href: string; label: string; current: boolean }[];
}


/** An index's title and introduction in the side column, its entries beside them. */
function Index({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-12">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{intro}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-10">{children}</div>
    </div>
  );
}

/** One line per entry: its name, and at the right what a reader compares entries by. */
function IndexList({ label, children }: { label: string; children: ReactNode }) {
  return <ul aria-label={label} className="border-t text-sm">{children}</ul>;
}

function IndexRow({ id, href, name, detail, children }: { id?: string; href: string; name: string; detail?: string; children: ReactNode }) {
  return (
    <li id={id} className="flex flex-col gap-x-6 gap-y-1 border-b py-2.5 target:bg-accent sm:flex-row sm:items-baseline sm:justify-between">
      <span className="min-w-0">
        <Link href={href} className="font-medium no-underline hover:underline">{name}</Link>
        {detail && <span className="block text-muted-foreground">{detail}</span>}
      </span>
      <span className="text-muted-foreground sm:shrink-0 sm:max-w-1/2 sm:text-right">{children}</span>
    </li>
  );
}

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
                    className="block rounded-md px-2 py-1 no-underline hover:bg-accent focus-visible:-outline-offset-2 aria-[current]:bg-accent aria-[current]:font-medium"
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
  sentences.map(({ language, count }) => `${count.toLocaleString("en")} ${languageName(language)}`).join(", ");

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

const code = "overflow-x-auto rounded-md border p-3 text-xs leading-relaxed whitespace-pre-wrap break-words";

/**
 * Every task a model did in the dataset, a line each with the models that did it. With `current`, that task's page as one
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
      <Index title="Models" intro="Models did part of the work behind this data. Each task shows the model, the prompt and the method that did it.">
        {tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No model made any of this dataset.</p>
        ) : (
          <IndexList label="Models by task">
            {tasks.map((item) => (
              <IndexRow key={item.name} href={modelPath(item.models[0]!.id)} name={item.name}>
                {item.models.map((model, i) => (
                  <span key={model.id}>
                    {i > 0 && ", "}
                    <Link id={model.id} href={modelPath(model.id)} className="no-underline target:bg-accent target:text-foreground hover:underline">{modelName(model)}</Link>
                  </span>
                ))}
              </IndexRow>
            ))}
          </IndexList>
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
              className="border-b-2 border-transparent py-2 text-muted-foreground no-underline hover:text-foreground aria-[current]:border-foreground aria-[current]:font-medium aria-[current]:text-foreground"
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
          <pre className={code}>{p.prompt}</pre>
        </section>
      )}
      {p?.outputSchema && (
        <details className="flex flex-col gap-3">
          <summary className="w-fit text-lg font-semibold tracking-tight">Output schema</summary>
          <pre className={cn(code, "mt-3")}>{JSON.stringify(p.outputSchema, null, 2)}</pre>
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
 * Every source no model made, a line each with its license, and a link to the models page for the rest. With `current`,
 * that source's page: the acknowledgement and license it asks for, what made its rows and how many it made per table.
 */
export function SourcesPage({ sources, current }: { sources: Credit[]; current?: string }) {
  const groups = sourceGroups(sources);
  const source = groups.flatMap((group) => group.sources).find(({ id }) => id === current);
  const tasks = modelTasks(sources.filter(({ kind }) => kind === "model")).length;
  if (!source) {
    return (
      <Index title="Sources" intro="The data Jargon is built from, and the license of each source.">
        {groups.map((group) => (
          <section key={group.title} className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold tracking-tight">{group.title}</h2>
            <IndexList label={group.title}>
              {group.sources.map((item) => (
                <IndexRow key={item.id} id={item.id} href={sourcePath(item.id)} name={item.name} detail={item.sentences && languageList(item.sentences)}>{licenseLabel(item)}</IndexRow>
              ))}
            </IndexList>
          </section>
        ))}
        {tasks > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold tracking-tight">Made by a model</h2>
            <p className="text-sm"><Link href={modelsPath}>{tasks === 1 ? "1 task" : `${tasks} tasks`}</Link>, each with its model, prompt and license.</p>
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
