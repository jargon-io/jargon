import type { SourcePin } from "@jargon/build";

export const release = "2026-12-05";
export const license = "CC-BY-2.0-FR";
export const pin = {
  filename: `tatoeba-jpn-eng-${release}.jsonl.gz`,
  sha256: "b15cbbb4719d8b2fdbfe3b825fefd97d0edcb0537241f4ae483bde95dc9e2433",
} as const satisfies SourcePin;
