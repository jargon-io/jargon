import type { SourcePin } from "@jargon/build";

export const release = "2026-12-05";
export const license = "CC-BY-2.0-FR";
export const cc0 = "CC0-1.0";

const filename = `tatoeba-jpn-eng-${release}.jsonl.gz`;

// These SHA-256 values come from the snapshot's metadata. Paths are relative to
// https://downloads.tatoeba.org/exports/per_language/.
// jpn/jpn_sentences_detailed.tsv.bz2  cbf85d24159df371df975566771411425f84403b105bc38cc9be0f871a1aeb15
// eng/eng_sentences_detailed.tsv.bz2  ee9eda9177f28eae95eaa3c4a88f4ac57db02095c9061374c89c23054bbcfcb6
// jpn/jpn-eng_links.tsv.bz2           f2085e3efb49cf8b441da11435998e86725806bfba2868f6896ea8313e43ca2d
// jpn/jpn_sentences_CC0.tsv.bz2       39e6768de61f901a0904d9e74e554772d4e12286121ec3e2c6bd5307ce543465
// eng/eng_sentences_CC0.tsv.bz2       5f618742ccf2485934b2f56573d6b4f61bc7a6ccc6e87e0c12ddb6a47f554cfa
export const pin = {
  filename,
  url: `https://github.com/jargon-io/jargon/releases/download/tatoeba-${release}/${filename}`,
  sha256: "b15cbbb4719d8b2fdbfe3b825fefd97d0edcb0537241f4ae483bde95dc9e2433",
} as const satisfies SourcePin;
