import { createElement, type ReactNode } from "react";
import { queryLinkRel } from "../../links.ts";

const id = "node-list";

export function listLink(href: string, rel?: "prev" | "next") {
  return {
    href,
    rel: queryLinkRel(href, rel),
    "data-turbo": "true",
    "data-turbo-frame": id,
    "data-turbo-action": "advance",
  } as const;
}

export function ListFrame({ children }: { children: ReactNode }) {
  // A frame response supplies both the list and its attribution. Row links still open full documents.
  return createElement("turbo-frame", {
    id,
    target: "_top",
    className: "block",
    "data-turbo": "false",
    "data-controller": "list",
    "data-action": "click->list#remember turbo:before-fetch-request->list#request turbo:before-frame-render->list#restore turbo:frame-load->list#focus turbo:fetch-request-error->list#clear turbo:frame-missing->list#clear",
  }, children);
}
