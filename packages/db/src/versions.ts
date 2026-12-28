import { createHash } from "node:crypto";
import { schema } from "./schema.ts";

/** A version's length in hex digits. */
const digits = 12;

/**
 * The DDL as Postgres reads it: its `--` comments out, each run of whitespace one space, and none beside
 * punctuation. Quoted text, dollar-quoted text and quoted names are kept as they are.
 */
export function normalizeDdl(ddl: string): string {
  let out = "";
  let space = false;
  for (let i = 0; i < ddl.length; i++) {
    const c = ddl[i]!;
    // A dollar quote's tag starts a token: `$$`, or `$tag$` with a tag like a name's but no `$`.
    const dollar = c === "$" && !/[\w$]/.test(ddl[i - 1] ?? "") ? /^\$(?:[A-Za-z_][\w]*)?\$/.exec(ddl.slice(i))?.[0] : undefined;
    if (dollar) {
      const close = ddl.indexOf(dollar, i + dollar.length);
      const end = close < 0 ? ddl.length : close + dollar.length;
      if (space && out && !/[(),;]$/.test(out)) out += " ";
      out += ddl.slice(i, end);
      space = false;
      i = end - 1;
    } else if (c === "'" || c === '"') {
      // A quote doubled inside quoted text is the quote itself: the loop reads on to the closing one.
      let end = i + 1;
      while (end < ddl.length && (ddl[end] !== c || ddl[end + 1] === c)) end += ddl[end] === c ? 2 : 1;
      if (space && out && !/[(),;]$/.test(out)) out += " ";
      out += ddl.slice(i, end + 1);
      space = false;
      i = end;
    } else if (c === "-" && ddl[i + 1] === "-") {
      while (i < ddl.length && ddl[i] !== "\n" && ddl[i] !== "\r") i++;
      space = true;
    } else if (/[ \t\n\r\f\v]/.test(c)) {
      space = true;
    } else {
      if (space && out && !/[(),;]/.test(c) && !/[(),;]$/.test(out)) out += " ";
      out += c;
      space = false;
    }
  }
  return out;
}

/** The version of a DDL: a hash of it, normalized (`normalizeDdl`). */
export const ddlVersion = (ddl: string) => createHash("sha256").update(normalizeDdl(ddl)).digest("hex").slice(0, digits);

/** The version of the dataset's tables, `schema`. */
export const schemaVersion = ddlVersion(schema);
