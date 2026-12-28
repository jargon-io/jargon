import type { Source, SourceDetail } from "@jargon/db";

/** A source as the models and sources pages list it. */
export type Credit = Source & Partial<Pick<SourceDetail, "rows" | "sentences">>;

const languages = new Intl.DisplayNames("en", { type: "language" });

/** A language's English name by its BCP 47 tag, or the tag when it has none. */
export const languageName = (tag: string) => languages.of(tag) ?? tag;

/** The sources no model made: the corpora, which hold sentences, then reference data, then what a rule derived. */
export function sourceGroups(sources: Credit[]): { title: string; sources: Credit[] }[] {
  const published = sources.filter((source) => (source.kind ?? "source") === "source");
  return [
    { title: "Corpora", sources: published.filter((source) => source.sentences?.length) },
    { title: "Reference data", sources: published.filter((source) => !source.sentences?.length) },
    { title: "Derived by a rule", sources: sources.filter((source) => source.kind === "rule") },
  ]
    .filter((group) => group.sources.length > 0)
    .map((group) => ({ ...group, sources: group.sources.sort((a, b) => a.name.localeCompare(b.name, "en")) }));
}

/** A model by its short name. */
export const modelName = (source: Source) => source.producer?.modelName ?? source.name;

/** The task a model did, without the model's name: "Example model: word senses" is "Word senses". */
export function taskName(source: Source): string {
  const model = source.producer?.modelName;
  const task = model && source.name.startsWith(`${model}: `) ? source.name.slice(model.length + 2) : source.name;
  return task.charAt(0).toUpperCase() + task.slice(1);
}

/** The tasks models did, in name order, each with a source per model that did it. */
export function modelTasks(sources: Credit[]): { name: string; models: Credit[] }[] {
  const tasks = new Map<string, Credit[]>();
  for (const source of sources) {
    const name = taskName(source);
    const models = tasks.get(name);
    if (models) models.push(source);
    else tasks.set(name, [source]);
  }
  return [...tasks]
    .map(([name, models]) => ({ name, models }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

const longDate = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" });

/** When a model did a task, by the day its record states: a date, a time or a range of either. Other text stays as it is. */
export function runDate(ranAt: string): string {
  const days = ranAt.split("/").map((part) => /^\d{4}-\d{2}-\d{2}(?=T|$)/.exec(part)?.[0]);
  const dates = days.map((day) => new Date(day ?? NaN));
  if (dates.some((date) => Number.isNaN(date.getTime()))) return ranAt;
  return dates.map((date) => longDate.format(date)).join(" to ");
}
