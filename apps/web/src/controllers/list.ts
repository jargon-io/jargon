import { Controller } from "@hotwired/stimulus";
import { levelQuery, levels, toggleLevel } from "../level-selection.ts";

const phoneFilters = 'details[data-list-filters="phone"]';
const levelMenu = "details[data-level-filter]";

export default class extends Controller<HTMLElement> {
  static targets = ["results"];
  declare readonly hasResultsTarget: boolean;
  declare readonly resultsTarget: HTMLElement;

  private levelLink?: HTMLAnchorElement;
  private pendingLevels?: URL;

  remember(event: MouseEvent) {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-turbo-frame]") : null;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !link) return;
    this.levelLink = link.closest(levelMenu) ? link : undefined;
  }

  request(event: CustomEvent<{ url: URL }>) {
    if (event.target !== this.element) return;
    const { url } = event.detail;
    const level = levels.find((level) => String(level) === this.levelLink?.dataset.levelOption);
    // A second toggle may start before the list shows the first one.
    if (level !== undefined && this.pendingLevels?.pathname === url.pathname) {
      const selection = toggleLevel(levelQuery(this.pendingLevels.searchParams), level);
      if (selection.length) url.searchParams.set("level", selection.join(","));
      else url.searchParams.delete("level");
    }
    this.pendingLevels = this.levelLink ? new URL(url.href) : undefined;
  }

  clear(event?: Event) {
    if (event && event.target !== this.element) return;
    this.levelLink = undefined;
    this.pendingLevels = undefined;
  }

  restore(event: CustomEvent<{ newFrame: HTMLElement; render: () => void }>) {
    if (event.target !== this.element) return;
    const next = event.detail.newFrame;
    const nextResults = next.querySelector<HTMLElement>('[data-list-target="results"]');
    const footer = this.element.querySelector('footer[aria-label="Sources"]');
    const nextFooter = next.querySelector('footer[aria-label="Sources"]');
    if (this.hasResultsTarget && nextResults && footer && nextFooter) {
      const results = this.resultsTarget;
      const boundLinks = (frame: HTMLElement, list: HTMLElement) =>
        [...frame.querySelectorAll<HTMLAnchorElement>("a[data-bound-link]")].filter((link) => !list.contains(link));
      const links = boundLinks(this.element, results);
      const incoming = new Map(boundLinks(next, nextResults).map((link) => [link.dataset.boundLink, link]));
      const keys = new Set(links.map((link) => link.dataset.boundLink));
      if (links.length === keys.size && keys.size === incoming.size && [...keys].every((key) => incoming.has(key))) {
        event.detail.render = () => {
          results.replaceWith(nextResults);
          footer.replaceWith(nextFooter);
          // A short-list disclosure keeps the filters and page that were just applied.
          for (const link of links) link.replaceWith(incoming.get(link.dataset.boundLink)!);
        };
      }
    }
    const phone = this.element.querySelector<HTMLDetailsElement>(phoneFilters);
    const nextPhone = next.querySelector<HTMLDetailsElement>(phoneFilters);
    if (phone && nextPhone) nextPhone.open = phone.open;

    const menu = this.levelLink?.closest<HTMLDetailsElement>(levelMenu);
    const layout = menu?.closest<HTMLElement>("[data-list-filters]")?.dataset.listFilters;
    if (!menu?.open || !layout || (layout === "phone" && !phone?.open)) return;
    const nextMenu = next.querySelector<HTMLDetailsElement>(`[data-list-filters="${layout}"] ${levelMenu}`);
    if (nextMenu) nextMenu.open = true;
  }

  focus(event: Event) {
    if (event.target !== this.element) return;
    const level = this.levelLink?.dataset.levelOption;
    const layout = this.levelLink?.closest<HTMLElement>("[data-list-filters]")?.dataset.listFilters;
    this.clear();
    const menu = layout && this.element.querySelector<HTMLDetailsElement>(`[data-list-filters="${layout}"] ${levelMenu}[open]`);
    if (menu) {
      const option = level === undefined ? undefined : menu.querySelector<HTMLElement>(`[data-level-option="${level}"]`);
      (option ?? menu.querySelector("summary"))?.focus({ preventScroll: true });
    } else if (this.hasResultsTarget) {
      this.resultsTarget.focus({ preventScroll: true });
      if (this.resultsTarget.getBoundingClientRect().top < 0) this.resultsTarget.scrollIntoView({ block: "start" });
    }
  }
}
