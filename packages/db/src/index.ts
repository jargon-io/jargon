export function packageName(): string {
  return "@jargon/db";
}

export { connect } from "./dataset.ts";
export { causativeSources, inflection, shortCausative, type Inflection } from "./japanese/inflection.ts";
export { loadDataset, type LoadOptions } from "./load.ts";
export { searchText } from "./search.ts";
export { schemaVersion } from "./versions.ts";
export { Dictionary, type OpenOptions } from "./queries/dictionary.ts";
export { type SemanticIndex } from "./queries/context.ts";
export { type HomeOptions } from "./queries/home.ts";
export { type ListRequest } from "./queries/node-list.ts";
export { pageRequest, pageSize } from "./queries/shared.ts";
export type * from "./queries/types.ts";
export { characterRating } from "./difficulty.ts";
export { uncountedFormTags } from "./kanji-ranks.ts";
export { shareLevel } from "./queries/levels.ts";
export type { LevelStarts } from "./queries/distribution.ts";
export { crowdedKinds, lastPage } from "./queries/result-types.ts";
export * as explanationMarkup from "./queries/explanation-markup.ts";
