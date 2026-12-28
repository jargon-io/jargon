import { expect, test } from "vitest";
import { finishVersion } from "./finish-version.ts";
import { schema, tableNames, tables } from "./schema.ts";
import { ddlVersion, schemaVersion } from "./versions.ts";

test("the schema version keeps through an edit to the DDL's comments and whitespace, and moves with what Postgres makes", () => {
  expect(schemaVersion).toBe(ddlVersion(schema));
  const reworded = schema
    .replace("-- What made its rows:", "-- What made the rows of this source:")
    .replace("CREATE TABLE producer (", "CREATE  TABLE producer\n(\n")
    .replace(/\n\n/g, "\n\n\n");
  expect(reworded).not.toBe(schema);
  expect(ddlVersion(reworded)).toBe(schemaVersion);
  expect(tableNames(reworded)).toEqual(tables);
  expect(ddlVersion(`${schema}\n-- a note\n`)).toBe(schemaVersion);
  expect(ddlVersion(schema.replace("url          text", "link         text"))).not.toBe(schemaVersion);
  // Quoted text is kept as it is: '--' and spaces in it aren't a comment and whitespace.
  expect(ddlVersion("CHECK (kind IN ('a  b'))")).not.toBe(ddlVersion("CHECK (kind IN ('a b'))"));
  expect(ddlVersion("DEFAULT '-- x'")).not.toBe(ddlVersion("DEFAULT '-- y'"));
  expect(ddlVersion("DEFAULT $$a  b$$")).not.toBe(ddlVersion("DEFAULT $$a b$$"));
  expect(ddlVersion("DEFAULT $t1$a  b$t1$")).not.toBe(ddlVersion("DEFAULT $t1$a b$t1$"));
  // A `$` inside a name opens no quote.
  expect(ddlVersion("CREATE TABLE t (col$x$ int,  b  int)")).toBe(ddlVersion("CREATE TABLE t (col$x$ int, b int)"));
});

test("only Postgres whitespace separates tokens", () => {
  expect(ddlVersion("CREATE TABLE t (a text\u00a0COLLATE \"C\")"))
    .not.toBe(ddlVersion("CREATE TABLE t (a text COLLATE \"C\")"));
  expect(ddlVersion("CREATE TABLE t (-- a note\ra text)"))
    .toBe(ddlVersion("CREATE TABLE t (a text)"));
});

test("the versions are 12 hex digits", () => {
  expect(schemaVersion).toMatch(/^[0-9a-f]{12}$/);
  expect(finishVersion()).toMatch(/^[0-9a-f]{12}$/);
});
