import { describe, expect, test } from "vitest";
import { searchText } from "./search.ts";

describe("search text", () => {
  test("splits on everything but letters and digits, as FTS5 did", () => {
    expect(searchText("Well-Known")).toBe("well known");
    expect(searchText("foo@example.com")).toBe("foo example com");
    expect(searchText("(esp. 3D) rock'n'roll")).toBe("esp 3d rock n roll");
    expect(searchText('  "  ')).toBe("");
  });

  test("drops diacritics and keeps other scripts", () => {
    expect(searchText("Café Zürich")).toBe("cafe zurich");
    expect(searchText("お客様")).toBe("お客様");
  });
});
