import type { Source, SourceDetail } from "@jargon/db";

/** A source as the models and sources pages list it. */
export type Credit = Source & Partial<Pick<SourceDetail, "rows" | "sentences">>;

const languages = new Intl.DisplayNames("en", { type: "language" });

/** A language's English name by its BCP 47 tag, or the tag when it has none. */
export const languageName = (tag: string) => languages.of(tag) ?? tag;

function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

/** Items under a heading for each studied language, in name order, then those that cover several. */
function byLanguage<T extends { language?: string }>(items: T[]): { title: string; items: T[] }[] {
  const groups = groupBy(items, (item) => item.language);
  const title = (language: string | undefined) => (language === undefined ? "Every language" : languageName(language));
  return [...groups]
    .sort(([a], [b]) => Number(a === undefined) - Number(b === undefined) || title(a).localeCompare(title(b), "en"))
    .map(([language, group]) => ({ title: title(language), items: group }));
}

/** The sources no model made: the corpora, then each language's, then those for every language. */
export function sourceGroups(sources: Credit[]): { title: string; items: Credit[]; corpora?: true }[] {
  const listed = sources.filter((source) => source.kind !== "model").sort((a, b) => a.name.localeCompare(b.name, "en"));
  const inCorpus = (source: Credit) => source.kind !== "rule" && source.corpus !== undefined;
  const corpora = listed.filter(inCorpus);
  return [...(corpora.length > 0 ? [{ title: "Corpora", items: corpora, corpora: true as const }] : []), ...byLanguage(listed.filter((source) => !inCorpus(source)))];
}

/** A model by its short name. */
export const modelName = (source: Source) => source.producer?.modelName ?? source.name;

/** A task by its ID's words: `word-senses` is "Word senses". */
export function taskName(source: Source): string {
  const words = source.producer?.task.replaceAll("-", " ") ?? source.name;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A task in one language, with a source for each recipe that did it, the one that made the most rows first. */
export interface Task {
  id: string;
  name: string;
  language?: string;
  /** The languages its recipes write for a reader. */
  readerLanguages: string[];
  models: Credit[];
}

const rowCount = (source: Credit) => (source.rows ?? []).reduce((sum, { rows }) => sum + rows, 0);

/** The tasks models did, in name order, under each language. */
export function modelTasks(sources: Credit[]): { title: string; items: Task[] }[] {
  const tasks = groupBy(sources, (source) => `${source.language ?? ""} ${source.producer?.task ?? source.id}`);
  return byLanguage(
    [...tasks.values()]
      .map((models): Task => {
        const [first] = models.sort((a, b) => rowCount(b) - rowCount(a) || a.id.localeCompare(b.id));
        const readerLanguages = [...new Set(models.flatMap(({ producer }) => producer?.readerLanguage ?? []))].sort();
        return { id: first!.producer?.task ?? first!.id, name: taskName(first!), language: first!.language, readerLanguages, models };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "en")),
  );
}

/** What tells one model's recipes for a task apart, the most telling first. */
const recipeParts: ((source: Credit) => string | undefined)[] = [
  ({ producer }) => producer?.methodVersion,
  ({ producer }) => producer?.harness ?? producer?.provider,
  ({ producer }) => producer?.readerLanguage && languageName(producer.readerLanguage),
  ({ corpus }) => corpus?.name,
];

/** A recipe among those that did its task: its model, with each part that differs where a model did the task twice. */
export function recipeName(source: Credit, models: Credit[]): string {
  const same = models.filter((other) => modelName(other) === modelName(source));
  const differing = recipeParts.filter((part) => new Set(same.map(part)).size > 1);
  const label = (item: Credit) => [modelName(item), ...differing.map((part) => part(item)).filter(Boolean)].join(", ");
  return same.some((other) => other !== source && label(other) === label(source)) ? `${label(source)}, ${source.id}` : label(source);
}

const longDate = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

/** The days a run's record states, its first and last for a range. None when it states other text. */
function runDays(ranAt: string): Date[] {
  const days = ranAt.split("/").map((part) => new Date(/^\d{4}-\d{2}-\d{2}(?=T|$)/.exec(part)?.[0] ?? NaN));
  return days.some((day) => Number.isNaN(day.getTime())) ? [] : days;
}

/** When a model did a task, by the day its record states: a date, a time or a range of either. Other text stays as it is. */
export const runDate = (ranAt: string) => runDays(ranAt).map((day) => longDate.format(day)).join(" to ") || ranAt;

/** The last day a model worked on a task, short enough for a table's column. */
export function shortRunDate(ranAt: string): string {
  const last = runDays(ranAt).at(-1);
  return last ? shortDate.format(last) : ranAt;
}
