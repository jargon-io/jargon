import type { QueryContext } from "./context.ts";
import type { ListRequest } from "./node-list.ts";
import { readEntry } from "./word.ts";

/** A proper name by its source and reference. */
export function readName(ctx: QueryContext, sourceId: string, ref: string, request?: ListRequest) {
  return readEntry(ctx, sourceId, ref, request, "name");
}
