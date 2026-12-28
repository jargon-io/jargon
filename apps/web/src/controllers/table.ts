import { Controller } from "@hotwired/stimulus";

export default class extends Controller<HTMLDivElement> {
  private observer?: ResizeObserver;

  connect() {
    const table = this.element.firstElementChild;
    if (!table || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const overflows = this.element.scrollWidth > this.element.clientWidth;
      const label = table.getAttribute("aria-label");
      if (overflows) {
        this.element.tabIndex = 0;
        if (label) {
          this.element.setAttribute("role", "region");
          this.element.setAttribute("aria-label", label);
        }
      } else {
        this.element.removeAttribute("tabindex");
        this.element.removeAttribute("role");
        this.element.removeAttribute("aria-label");
      }
    };
    this.observer = new ResizeObserver(measure);
    this.observer.observe(this.element);
    this.observer.observe(table);
    measure();
  }

  disconnect() {
    this.observer?.disconnect();
  }
}
