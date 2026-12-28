import { insertSource, type Db, type SourcePin } from "@jargon/build";

export const release = "3.6.2+20261201004531";
export const license = "CC-BY-SA-4.0";

interface DictionaryPin extends SourcePin {
  readonly url: string;
  readonly id: string;
  readonly name: string;
  readonly member: string;
  readonly project: string;
  readonly attributionName: string;
}

export const pins = {
  jmdict: {
    id: "jmdict",
    name: "JMdict",
    filename: "jmdict-eng-3.6.2+20261201004531.json.tgz",
    member: "jmdict-eng-3.6.2.json",
    url: "https://github.com/scriptin/jmdict-simplified/releases/download/3.6.2%2B20261201004531/jmdict-eng-3.6.2%2B20261201004531.json.tgz",
    sha256: "7cfd77275c340adce8bd71041a6f5d36a3f27c8b459f7a650c8f74b87ce0c5c1",
    project: "https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project",
    attributionName: "JMdict",
  },
  jmnedict: {
    id: "jmnedict",
    name: "JMnedict",
    filename: "jmnedict-all-3.6.2+20261201004531.json.tgz",
    member: "jmnedict-all-3.6.2.json",
    url: "https://github.com/scriptin/jmdict-simplified/releases/download/3.6.2%2B20261201004531/jmnedict-all-3.6.2%2B20261201004531.json.tgz",
    sha256: "5a0a4e2e1e7a0040b6384ba28447a91cef756175ae9b9317d75ed2246e1b034b",
    project: "https://www.edrdg.org/enamdict/enamdict_doc.html",
    attributionName: "JMnedict (ENAMDICT)",
  },
  kanjidic2: {
    id: "kanjidic2",
    name: "KANJIDIC2",
    filename: "kanjidic2-all-3.6.2+20261201004531.json.tgz",
    member: "kanjidic2-all-3.6.2.json",
    url: "https://github.com/scriptin/jmdict-simplified/releases/download/3.6.2%2B20261201004531/kanjidic2-all-3.6.2%2B20261201004531.json.tgz",
    sha256: "dd6f3b8094d48b3e05823923149ee184233b4824d15e8bc3217ee89038683c91",
    project: "https://www.edrdg.org/wiki/index.php/KANJIDIC_Project",
    attributionName: "KANJIDIC2",
  },
} as const satisfies Record<string, DictionaryPin>;

export async function recordDictionary(db: Db, pin: DictionaryPin, version: string): Promise<void> {
  const publisher = "Electronic Dictionary Research and Development Group";
  const licenseUrl = "https://www.edrdg.org/edrdg/licence.html";
  const attribution = `This dataset uses the ${pin.attributionName} dictionary file. This file is the property of the ${publisher}, and is used in conformance with the Group's licence (${licenseUrl}). JSON conversion by jmdict-simplified (https://github.com/scriptin/jmdict-simplified).`;
  await insertSource(db, [
    pin.id, pin.name, publisher, version, pin.project, pin.url, pin.sha256, license, licenseUrl, attribution,
  ], { language: "ja", corpus: null });
}
