import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { View } from "../server/routes.ts";
import { App } from "./App.tsx";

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
