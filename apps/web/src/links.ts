export const entryPattern = "/entry/:source/:ref";

export const entryPath = ({ sourceId, ref }: { sourceId: string; ref: string }) =>
  entryPattern.replace(":source", () => encodeURIComponent(sourceId)).replace(":ref", () => encodeURIComponent(ref));

export const characterPath = (text: string) => `/character/${encodeURIComponent(text)}`;
export const grammarPath = (slug: string) => `/grammar/${encodeURIComponent(slug)}`;
export const sentencePath = ({ sourceId, ref }: { sourceId: string; ref: string }) =>
  `/sentence/${encodeURIComponent(sourceId)}/${encodeURIComponent(ref)}`;

export const sourcesPath = "/sources";
export const sourcePath = (id: string) => `${sourcesPath}#${encodeURIComponent(id)}`;
