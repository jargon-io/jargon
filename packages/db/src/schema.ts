import { details } from "./schema-details.ts";
import { nodes } from "./schema-nodes.ts";

const tableDefinitions = /^([ \t]*CREATE)(\s+TABLE\s+)([a-z_][a-z0-9_]*)(?=\s*\()/gm;

export function tableNames(ddl: string): string[] {
  return Array.from(ddl.matchAll(tableDefinitions), ([, , , table]) => table!);
}

export const schema = nodes + details;
export const tables = tableNames(schema);
export const unloggedSchema = schema.replace(tableDefinitions, "$1 UNLOGGED$2$3");
