export const entryPattern = "/entry/:source/:ref";

export const entryPath = ({ sourceId, ref }: { sourceId: string; ref: string }) =>
  entryPattern.replace(":source", () => encodeURIComponent(sourceId)).replace(":ref", () => encodeURIComponent(ref));

export const characterPattern = "/character/:text";
export const grammarPattern = "/grammar/:slug";
export const sentencePattern = "/sentence/:source/:ref";

export const characterPath = (text: string) => characterPattern.replace(":text", () => encodeURIComponent(text));
export const grammarPath = (point: string | { slug: string }) =>
  grammarPattern.replace(":slug", () => encodeURIComponent(typeof point === "string" ? point : point.slug));
export const sentencePath = ({ sourceId, ref }: { sourceId: string; ref: string }) =>
  sentencePattern.replace(":source", () => encodeURIComponent(sourceId)).replace(":ref", () => encodeURIComponent(ref));

export function queryLinkRel(href: string, rel?: "prev" | "next"): string | undefined {
  if (href.includes("?")) return rel ? `${rel} nofollow` : "nofollow";
  return rel;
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

export const sourcesPath = "/sources";
export const modelsPath = "/models";
export const modelPattern = `${modelsPath}/:id`;
export const taskPattern = `${modelsPath}/:language/:task`;
/** A task in a language, whatever model did it. One that covers several languages has BCP 47's tag for that, `mul`. */
export const taskPath = ({ id, language = "mul" }: { id: string; language?: string }) =>
  taskPattern.replace(":language", () => encodeURIComponent(language)).replace(":task", () => encodeURIComponent(id));
export const sourcePattern = `${sourcesPath}/:id`;
export const modelPath = (id: string) => modelPattern.replace(":id", () => encodeURIComponent(id));
export const modelAnchor = (id: string) => `${modelsPath}#${encodeURIComponent(id)}`;
export const sourcePath = (id: string) => sourcePattern.replace(":id", () => encodeURIComponent(id));

export function sentenceCreditHref(source: { id: string; url: string }, ref: string): string {
  const origin = URL.parse(source.url)?.origin;
  if (origin === "https://tatoeba.org" && /^\d+$/.test(ref)) {
    return `${origin}/en/sentences/show/${ref}`;
  }
  return sourcePath(source.id);
}
