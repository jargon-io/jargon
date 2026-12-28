import { renderToStaticMarkup } from "react-dom/server";
import type { View } from "../server/routes.ts";
import { App } from "./App.tsx";

export function render(view: View, shell: string): string {
  const title = view.kind === "home" ? "Jargon" : `${view.title} · Jargon`;
  return shell
    .replace("<title>Jargon</title>", () => renderToStaticMarkup(<title>{title}</title>))
    .replace("<!--page-->", () => renderToStaticMarkup(<App view={view} />));
}
