import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error("Start the development server with pnpm dev.");

const dataset = execFileSync(process.execPath, [pnpm, "--silent", "fixture"], {
  encoding: "utf8",
  stdio: ["inherit", "pipe", "inherit"],
}).trim();

process.env.JARGON_DATASET_ID = dataset;
process.chdir(fileURLToPath(new URL("../apps/web/", import.meta.url)));
await import("../apps/web/server/dev.ts");
