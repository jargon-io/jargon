export const annotationRelease = "tatoeba-annotations-2026-12-29";
export const annotationDictionaryRelease: string | undefined =
  "packs-49aa78f7b1fdae05ceb64a4d942c266f79d833223da3b05f38ccdf8fc0c7a2f8";
const recordsFilename = `${annotationRelease}.jsonl`;

export const annotationRecords = {
  filename: recordsFilename,
  sha256: "f7f698096ce8ca30da5b08e2cc73e05211dd96f76fbcd3cb737cc47823afbef7",
  url: `https://github.com/jargon-io/jargon/releases/download/${annotationRelease}/${recordsFilename}`,
};

export const annotationSample = {
  filename: "tatoeba-sampler-2026-12-29.json.gz",
  sha256: "69a921596cf6e9f6e23e5bc3799d8c50a301ab2a70c72438b10ef278732b8885",
  originalSamplesSha256: "eea64851b659f60dc9528b33d8505a3cac21a829662844a3ad5c96f8d30e7b8c",
};
