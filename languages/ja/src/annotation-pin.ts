export const annotationRelease = "tatoeba-annotations-2026-12-31";
const recordsFilename = `${annotationRelease}.jsonl`;

export const annotationRecords = {
  filename: recordsFilename,
  sha256: "6ed0821f3a3cb2bbefcbc4939861c60a09484fec1ebd2571d5fd2c4c6ad7cc49",
  url: `https://github.com/jargon-io/jargon/releases/download/${annotationRelease}/${recordsFilename}`,
};

export const annotationSample = {
  filename: "tatoeba-sampler-2026-12-29.json.gz",
  sha256: "69a921596cf6e9f6e23e5bc3799d8c50a301ab2a70c72438b10ef278732b8885",
};

export const annotationJaManifest = {
  filename: "ja-manifest.json",
  sha256: "f49faea03b6eea030fba4fbc321ae2345f79cd26ed80466062c71043b70b6555",
};

export const annotationPriorJaManifest = {
  filename: "ja-manifest-2026-12-29.json",
  sha256: "5bb9943ead85d1fa389e411625893412d4708e45628d16c7f2e06b0620fadfcc",
};

export const annotationTatoebaManifest = {
  filename: "tatoeba-manifest.json",
  sha256: "f4edb0919b0aee1034ae48e47afc1dc6c3d05ea59bd8886eec8f49460d910e15",
};
