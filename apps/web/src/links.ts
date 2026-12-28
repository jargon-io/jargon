export const entryPattern = "/entry/:source/:ref";

export const entryPath = ({ sourceId, ref }: { sourceId: string; ref: string }) =>
  entryPattern.replace(":source", () => encodeURIComponent(sourceId)).replace(":ref", () => encodeURIComponent(ref));

export const characterPattern = "/character/:text";
export const grammarPattern = "/grammar/:slug";
export const sentencePattern = "/sentence/:source/:ref";

export const characterPath = (text: string) => characterPattern.replace(":text", () => encodeURIComponent(text));
export const grammarPath = (slug: string) => grammarPattern.replace(":slug", () => encodeURIComponent(slug));
export const sentencePath = ({ sourceId, ref }: { sourceId: string; ref: string }) =>
  sentencePattern.replace(":source", () => encodeURIComponent(sourceId)).replace(":ref", () => encodeURIComponent(ref));
