import { readFile } from "node:fs/promises";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { render } from "../src/render.tsx";
import { createApp } from "./app.ts";
import { openDictionary } from "./startup.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL to a database with a loaded dataset.");
const assetRoot = fileURLToPath(new URL("../client/", import.meta.url));
const shell = await readFile(new URL("../client/index.html", import.meta.url), "utf8");
const open = () => openDictionary(url, process.env.JARGON_DATASET_ID, process.env.OPENROUTER_API_KEY);
let database = open();
let retry: NodeJS.Timeout | undefined;
let stopping = false;
const app = createApp({
  dictionary: () => database.current(),
  semantic: () => database.semantic(),
  render: (view) => render(view, shell),
  assetRoot: relative(process.cwd(), assetRoot),
});
const server = serve({
  fetch: app.fetch,
  hostname: process.env.HOST ?? "0.0.0.0",
  port: Number(process.env.PORT ?? 8080),
});

function stop() {
  stopping = true;
  clearTimeout(retry);
  server.close(() => {
    void database.close();
  });
}

function retryStartup() {
  void database.startup.catch((error: unknown) => {
    if (stopping) return;
    console.error("Dictionary startup failed", error);
    retry = setTimeout(() => {
      database = open();
      retryStartup();
    }, 5_000);
  });
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, stop);
retryStartup();
