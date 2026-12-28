export function packageName(): string {
  return "@jargon/db";
}

export { connect } from "./dataset.ts";
export { causativeSources, inflection, shortCausative, type Inflection } from "./japanese/inflection.ts";
export { loadDataset, type LoadOptions } from "./load.ts";
export { searchText } from "./search.ts";
export { schemaVersion } from "./versions.ts";
