import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const fixtureCommand = fileURLToPath(new URL("../packages/build/src/fixture-cli.ts", import.meta.url));
const fixtureSamples = fileURLToPath(new URL("../fixtures/", import.meta.url));

const dataset = execFileSync(process.execPath, [fixtureCommand, fixtureSamples], {
  encoding: "utf8",
  stdio: ["inherit", "pipe", "inherit"],
}).trim();
if (!/^[a-f0-9]{16}$/.test(dataset)) throw new Error("The fixture command did not return a dataset ID.");

process.env.JARGON_DATASET_ID = dataset;
process.chdir(fileURLToPath(new URL("../apps/web/", import.meta.url)));
await import("../apps/web/server/dev.ts");
