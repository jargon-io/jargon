import { Controller } from "@hotwired/stimulus";

const phoneFilters = 'details[data-list-filters="phone"]';
const levelMenu = "details[data-level-filter]";

export default class extends Controller<HTMLElement> {
  static targets = ["results"];
  declare readonly hasResultsTarget: boolean;
  declare readonly resultsTarget: HTMLElement;

  private levelLink?: HTMLAnchorElement;

  remember(event: MouseEvent) {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-turbo-frame]") : null;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !link) return;
    this.levelLink = link.closest(levelMenu) ? link : undefined;
  }

  clear(event?: Event) {
    if (!event || event.target === this.element) this.levelLink = undefined;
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
      if (links.length === incoming.size && links.every((link) => incoming.has(link.dataset.boundLink))) {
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
