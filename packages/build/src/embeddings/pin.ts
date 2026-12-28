const tag = "embeddings-2026-12-17";
const filename = `${tag}.bin.gz`;

export const pin = {
  tag,
  filename,
  url: `https://github.com/jargon-io/jargon/releases/download/${tag}/${filename}`,
  sha256: "3b631735e89e2a0c8b0f935231abdebe4b6a07ad4e910a12b096c31207d362ea",
} as const;
