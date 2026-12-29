export const annotationRelease = "tatoeba-annotations-2026-12-29";
const recordsFilename = `${annotationRelease}.jsonl`;

export const annotationRecords = {
  filename: recordsFilename,
  sha256: "f7f698096ce8ca30da5b08e2cc73e05211dd96f76fbcd3cb737cc47823afbef7",
  url: `https://github.com/jargon-io/jargon/releases/download/${annotationRelease}/${recordsFilename}`,
};

export const annotationSample = {
  filename: "tatoeba-sampler-2026-12-29.json.gz",
  sha256: "69a921596cf6e9f6e23e5bc3799d8c50a301ab2a70c72438b10ef278732b8885",
};

export const annotationJaManifest = {
  filename: "ja-manifest.json",
  sha256: "5bb9943ead85d1fa389e411625893412d4708e45628d16c7f2e06b0620fadfcc",
};

export const annotationTatoebaManifest = {
  filename: "tatoeba-manifest.json",
  sha256: "f4edb0919b0aee1034ae48e47afc1dc6c3d05ea59bd8886eec8f49460d910e15",
};
