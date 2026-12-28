import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { NodeStack } from "./rows.tsx";

function renderedRows(count: number, span?: readonly boolean[], spanTrailingSingleton = true) {
  const html = renderToStaticMarkup(
    <NodeStack label="Results" span={span} spanTrailingSingleton={spanTrailingSingleton}>
      {Array.from({ length: count }, (_, i) => <a key={i} href={`/${i + 1}`}>Item {i + 1}</a>)}
    </NodeStack>,
  );
  expect(html).toContain('<ol role="list" aria-label="Results"');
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

test("keeps an unpaired short row in one column after a ranked list's last span", () => {
  expect(renderedRows(3, [false, true], false)).toEqual([
    ["1", "1", "1 / -1"],
    ["2", "2", "1 / -1"],
    ["3", "3", "1"],
  ]);
});
