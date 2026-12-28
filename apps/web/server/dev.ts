import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { createServer as createVite } from "vite";
import { createApp } from "./app.ts";
import { openDictionary } from "./startup.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL to a database with a loaded dataset.");
const server = createServer();
const vite = await createVite({
  appType: "custom",
  server: { middlewareMode: true, hmr: { server } },
});
const database = openDictionary(url, process.env.JARGON_DATASET_ID, process.env.OPENROUTER_API_KEY);
const app = createApp({
  dictionary: database.current,
  semantic: database.semantic,
  async render(view) {
    const shell = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const html = await vite.transformIndexHtml(view.url.pathname + view.url.search, shell);
    const module = await vite.ssrLoadModule("/src/render.tsx") as typeof import("../src/render.tsx");
    return module.render(view, html);
  },
});
const handle = getRequestListener(app.fetch);
server.on("request", (req, res) => vite.middlewares(req, res, () => handle(req, res)));
server.listen(Number(process.env.PORT ?? 8080), process.env.HOST ?? "127.0.0.1");

function stop() {
  void vite.close();
  server.close(() => {
    void database.close();
  });
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, stop);
void database.startup.catch((error: unknown) => {
  console.error("Dictionary startup failed", error);
  process.exitCode = 1;
  stop();
});
