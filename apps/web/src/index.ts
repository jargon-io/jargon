import { packageName } from "@jargon/db";

export function workspacePackages(): string[] {
  return ["@jargon/web", packageName()];
}
