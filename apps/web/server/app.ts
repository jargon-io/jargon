import { Hono } from "hono";
import { compress } from "hono/compress";
import { etag } from "hono/etag";
import { serveStatic } from "@hono/node-server/serve-static";
import { schemaVersion } from "@jargon/db";
import { pages, type PageDictionary, type View } from "./routes.ts";
import type { SemanticSearch } from "./semantic-search.ts";

type RenderPage = (view: View) => Promise<string> | string;

interface AppOptions {
  dictionary: () => PageDictionary | undefined;
  semantic?: () => SemanticSearch | undefined;
  render: RenderPage;
  assetRoot?: string;
}

// Database requests occupy a slot until their reads and rendering finish. Assets and probes bypass the limit.
const requestLimit = 6;
const icons = ["/favicon.png", "/icon-192.png"];
const robots = "User-agent: *\nDisallow: /search\nDisallow: /*?\n";

export function createApp({ dictionary, semantic, render, assetRoot }: AppOptions) {
  const app = new Hono();
  app.use(compress());
  app.get("/livez", (c) => c.text("OK", 200, { "Cache-Control": "no-store" }));
  app.get("/readyz", (c) => {
    c.header("Cache-Control", "no-store");
    return dictionary() ? c.text("OK") : c.text("Starting", 503);
  });
  app.get("/healthz", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ commit: process.env.JARGON_COMMIT ?? "unknown", schemaVersion }, dictionary() ? 200 : 503);
  });
  app.get("/robots.txt", (c) => c.text(robots));

  if (assetRoot !== undefined) {
    app.use("/assets/*", etag({ weak: true }), serveStatic({
      root: assetRoot,
      onFound: (_path, c) => c.header("Cache-Control", "public, max-age=31536000, immutable"),
    }));
    for (const path of icons) {
      app.use(path, etag({ weak: true }), serveStatic({
        root: assetRoot,
        onFound: (_path, c) => c.header("Cache-Control", "public, max-age=3600"),
      }));
    }
  }

  if (process.env.JARGON_REQUEST_LOG !== "0") {
    app.use(async (c, next) => {
      if (c.req.path === "/assets" || c.req.path.startsWith("/assets/") || icons.includes(c.req.path)) return next();
      const time = new Date().toISOString();
      const start = performance.now();
      await next();
      console.info(JSON.stringify({
        event: "page_request",
        time,
        method: c.req.method,
        path: new URL(c.req.url).pathname,
        status: c.res.status,
        durationMs: Math.round(performance.now() - start),
        userAgent: c.req.header("User-Agent") ?? null,
      }));
    });
  }

  let active = 0;
  for (const page of pages) {
    for (const path of page.paths) {
      app.get(path, async (c) => {
        c.header("Cache-Control", "no-store");
        const url = new URL(c.req.url);
        try {
          decodeURI(url.pathname);
        } catch {
          return c.html(await render({ kind: "error", title: page.missing ?? "No such page.", url }), 404);
        }

        const db = dictionary();
        if (!db || active >= requestLimit) {
          c.header("Retry-After", "5");
          return c.html(await render({ kind: "error", title: db ? "Try again in a few seconds" : "Jargon is starting", url }), 503);
        }

        active++;
        try {
          const view = await page.load(db, c.req.param(), url, semantic?.());
          if (view) return c.html(await render(view));
          return c.html(await render({ kind: "error", title: page.missing ?? "No such page.", url }), 404);
        } finally {
          active--;
        }
      });
    }
  }

  app.onError(async (error, c) => {
    console.error(error);
    c.header("Cache-Control", "no-store");
    const title = "Something went wrong";
    try {
      return c.html(await render({ kind: "error", title, url: new URL(c.req.url) }), 500);
    } catch (renderError) {
      console.error(renderError);
      return c.text(title, 500);
    }
  });
  app.notFound(async (c) => c.html(await render({ kind: "error", title: "No such page.", url: new URL(c.req.url) }), 404));
  return app;
}
