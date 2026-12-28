import { renderToStaticMarkup } from "react-dom/server";
import type { View } from "../server/routes.ts";
import { App } from "./App.tsx";

export function render(view: View, shell: string): string {
  const title = view.kind === "home" || view.kind === "error" ? "Jargon" : `${view.title} · Jargon`;
  const head = renderToStaticMarkup(<>
    <title>{title}</title>
    {view.kind === "error" && <meta name="turbo-visit-control" content="reload" />}
  </>);
  return shell
    .replace("<title>Jargon</title>", () => head)
    .replace("<!--page-->", () => renderToStaticMarkup(<App view={view} />));
}
