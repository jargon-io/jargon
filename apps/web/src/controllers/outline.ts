import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["token"];
  declare readonly tokenTargets: HTMLElement[];

  point(event: MouseEvent | FocusEvent) {
    const positions = (event.target as Element | null)?.closest<HTMLElement>("[data-positions]")?.dataset.positions;
    if (!positions) return;
    const active = new Set(positions.split(","));
    for (const token of this.tokenTargets) {
      token.toggleAttribute("data-marked", active.has(token.dataset.position ?? ""));
    }
  }

  clear(event: MouseEvent | FocusEvent) {
    const row = (event.target as Element | null)?.closest("[data-positions]");
    if (row?.contains(event.relatedTarget as Node | null)) return;
    for (const token of this.tokenTargets) token.removeAttribute("data-marked");
  }
}
