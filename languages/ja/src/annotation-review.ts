import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { allUnits, readGold, scoreUnsure, type Unit } from "@jargon/annotate";
import { applyLookupPass, readRecords } from "./annotation-records.ts";

const { positionals: [command], values } = parseArgs({
  allowPositionals: true,
  options: { records: { type: "string" }, after: { type: "string" }, gold: { type: "string" } },
});

function main() {
  if (!values.records || !["marks", "compare", "merge"].includes(command ?? "")) {
    throw new Error("Choose marks, compare or merge and pass --records FIRST.jsonl");
  }
  const before = readRecords(readFileSync(values.records));
  if (command === "marks") {
    for (const { key, annotation: { text, units } } of before.values()) {
      const chars = [...text];
      for (const unit of allUnits(units)) {
        if ("entry" in unit && unit.unsure) {
          console.log(JSON.stringify({ key, text, surface: chars.slice(...unit.span).join(""), ...unit, children: undefined }));
        }
      }
    }
    return;
  }
  if (!values.after) throw new Error("Pass --after SECOND.jsonl");
  const after = readRecords(readFileSync(values.after));
  const { missing, records } = applyLookupPass(before, after);
  if (command === "merge") {
    if (missing.length) throw new Error(`Missing second-pass records for ${missing.length} requested texts`);
    for (const row of records.values()) console.log(JSON.stringify(row));
    return;
  }
  const noEntry = (units: Unit[]) => units.filter((unit) => "reason" in unit && unit.reason === "no-entry").length;
  let beforeCount = 0;
  let afterCount = 0;
  let beforeTexts = 0;
  let afterTexts = 0;
  const newlyLinked = [];
  for (const [key, { annotation: { text, units } }] of before) {
    const first = [...allUnits(units)];
    const second = [...allUnits(records.get(key)!.annotation.units)];
    const firstCount = noEntry(first);
    const secondCount = noEntry(second);
    beforeCount += firstCount;
    afterCount += secondCount;
    beforeTexts += Number(firstCount > 0);
    afterTexts += Number(secondCount > 0);
    if (!after.has(key)) continue;
    const firstLinks = new Set(first.filter((unit) => "entry" in unit).map(({ span }) => span.join(":")));
    const firstReasons = new Map(first.flatMap((unit) => "reason" in unit ? [[unit.span.join(":"), unit.reason]] : []));
    const chars = [...text];
    for (const unit of second) {
      const at = unit.span.join(":");
      if ("entry" in unit && !firstLinks.has(at)) {
        newlyLinked.push({ key, text, surface: chars.slice(...unit.span).join(""), span: unit.span,
          priorReason: firstReasons.get(at) ?? null, entry: unit.entry, sense: unit.sense });
      }
    }
  }
  const gold = values.gold && readGold(readFileSync(values.gold, "utf8").split("\n").filter((line) => line.trim())
    .map((line) => JSON.parse(line) as unknown)).gold;
  const scored = (rows: typeof records) => new Map([...rows].map(([key, { annotation, dropped }]) =>
    [key, { ...annotation, dropped }]));
  console.log(JSON.stringify({
    texts: before.size, retried: after.size, missing,
    noEntry: { before: beforeCount, after: afterCount, textsBefore: beforeTexts, textsAfter: afterTexts },
    newlyLinked,
    ...(gold ? { unsure: { before: scoreUnsure(gold, scored(before)), after: scoreUnsure(gold, scored(records)) } } : {}),
  }, null, 2));
  if (missing.length) process.exitCode = 2;
}

main();
