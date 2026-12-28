import { expect, test } from "vitest";
import { workspacePackages } from "./index.ts";

test("the web package reads the database package", () => {
  expect(workspacePackages()).toEqual(["@jargon/web", "@jargon/db"]);
});
