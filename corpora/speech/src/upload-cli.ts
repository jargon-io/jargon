import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { readRecordings } from "./recordings.ts";
import { s3Bucket, uploadRecordings } from "./upload.ts";

const { values } = parseArgs({ options: { recordings: { type: "string" }, audio: { type: "string" } } });
const name = process.env.JARGON_MEDIA_BUCKET;
if (!name || !values.recordings) {
  throw new Error("Set JARGON_MEDIA_BUCKET and run pnpm speech:upload --recordings <file.jsonl.gz> [--audio <directory>]");
}
const sections = readRecordings(await readFile(values.recordings));
const bucket = s3Bucket(name, process.env.JARGON_S3_ENDPOINT);
const result = await uploadRecordings(sections, values.audio ?? join(dirname(values.recordings), "audio"), bucket);
console.log(`${result.originals} originals, ${result.uploaded} objects uploaded, ${result.skipped} already present`);
