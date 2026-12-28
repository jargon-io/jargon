import type { SourcePin } from "@jargon/build";

export const release = "2026-12-10";
export const tag = `speech-kazuha-ryu-v4-speaker-2-peaks-${release}`;
const filename = `${tag}.jsonl.gz`;

export const pin = {
  filename,
  url: `https://github.com/jargon-io/jargon/releases/download/${tag}/${filename}`,
  sha256: "5db3428e88fcc05a47ac69ee1b506493dbf24cf5d27ef8b3224fd74fb8263da6",
} as const satisfies SourcePin;
