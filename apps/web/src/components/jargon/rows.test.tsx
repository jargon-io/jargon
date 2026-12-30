import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { NodeStack, rowLines, SenseRow } from "./rows.tsx";

function renderedRows(count: number, span?: readonly boolean[], spanTrailingSingleton = true) {
  const html = renderToStaticMarkup(
    <NodeStack label="Results" span={span} spanTrailingSingleton={spanTrailingSingleton}>
      {Array.from({ length: count }, (_, i) => <a key={i} href={`/${i + 1}`}>Item {i + 1}</a>)}
    </NodeStack>,
  );
  const listTag = html.match(/^<ol\b[^>]*>/)?.[0];
  expect(listTag).toContain(' role="list"');
  expect(listTag).toContain(' aria-label="Results"');
  return Array.from(html.matchAll(/<li[^>]*style="--row:(\d+);--column:([^"]+)"[^>]*><a href="\/(\d+)"/g),
    ([, row, column, link]) => [link, row, column]);
}

test("fills down the left column first and keeps links in list order", () => {
  expect(renderedRows(4)).toEqual([
    ["1", "1", "1"],
    ["2", "2", "1"],
    ["3", "1", "2"],
    ["4", "2", "2"],
  ]);
});

test("keeps a spanning row between two column-first groups", () => {
  expect(renderedRows(9, [false, false, false, false, true])).toEqual([
    ["1", "1", "1"],
    ["2", "2", "1"],
    ["3", "1", "2"],
    ["4", "2", "2"],
    ["5", "3", "1 / -1"],
    ["6", "4", "1"],
    ["7", "5", "1"],
    ["8", "4", "2"],
    ["9", "5", "2"],
  ]);
});

test.each([[true, "1 / -1"], [false, "1"]])("preserves odd-run spans with spanTrailingSingleton=%s", (spanLast, lastColumn) => {
  expect(renderedRows(5, [false, false, false, true], spanLast)).toEqual([
    ["1", "1", "1"],
    ["2", "1", "2"],
    ["3", "2", "1 / -1"],
    ["4", "3", "1 / -1"],
    ["5", "4", lastColumn],
  ]);
});

test("shows a sense's usage notes under its glosses and counts their lines", () => {
  const sense = { partsOfSpeech: [], tags: [], glosses: [{ text: "Inc.", language: "en" }], forms: [], readings: [] };
  const noted = { ...sense, notes: ["used in addresses after the name of a company", "orig. meaning"] };
  const plain = renderToStaticMarkup(<SenseRow sense={sense} n={1} />);
  expect(plain).not.toContain("orig. meaning");
  expect(renderToStaticMarkup(<SenseRow sense={noted} n={1} />)).toContain("used in addresses after the name of a company; orig. meaning");
  expect(rowLines(<SenseRow sense={{ ...sense, notes: ["orig. meaning"] }} n={1} />)).toBe(rowLines(<SenseRow sense={sense} n={1} />) + 1);
  expect(rowLines(<SenseRow sense={{ ...sense, notes: ["x ".repeat(90)] }} n={1} />, 300)).toBeGreaterThan(3);
});
