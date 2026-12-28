import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Source } from "@jargon/db";
import type { View } from "../server/routes.ts";
import { App, SourcesFooter } from "./App.tsx";

const emptyFacet = { all: 0, values: [] };
const views: View[] = [
  { kind: "error", title: "No such page.", url: new URL("https://jargon.io/missing") },
  {
    kind: "search",
    title: "unmatched",
    url: new URL("https://jargon.io/search?q=unmatched"),
    data: {
      query: "unmatched",
      results: [],
      sources: [],
      filter: {},
      page: { page: 1, total: 0, size: 16 },
      facets: { kind: emptyFacet, level: emptyFacet, reading: emptyFacet },
    },
  },
];

test.each(views)("links to GitHub after Models in the $kind page footer", (view) => {
  const html = renderToStaticMarkup(<App view={view} />);
  const footer = html.match(/<footer\b[\s\S]*?<\/footer>/)?.[0];
  expect(footer).toMatch(/href="\/models"[^>]*>Models<\/a> · <a[^>]*href="https:\/\/github\.com\/jargon-io\/jargon"[^>]*>GitHub<\/a>/);
});

test("the footer links a model with several tasks to the index, and one with a single task to its page", () => {
  const made = (id: string, modelName: string): Source => ({
    id, name: id, version: "1", url: "https://example.org", license: "CC0-1.0", licenseUrl: "", attribution: "", kind: "model",
    producer: { task: "word-senses", modelName, method: "m", methodVersion: "1", given: "g" },
  });
  const html = renderToStaticMarkup(<SourcesFooter sources={[made("links", "Model A"), made("senses", "Model A"), made("vectors", "Model B")]} />);
  expect(html.match(/href="([^"]*)"[^>]*>Model A</)?.[1]).toBe("/models#links");
  expect(html.match(/href="([^"]*)"[^>]*>Model B</)?.[1]).toBe("/models/vectors");
});
