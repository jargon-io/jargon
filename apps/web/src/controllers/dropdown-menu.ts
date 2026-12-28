import { Controller } from "@hotwired/stimulus";

export default class extends Controller<HTMLDetailsElement> {
  outside(event: MouseEvent) {
    if (!this.element.contains(event.target as Node | null)) this.element.open = false;
  }

  escape() {
    if (!this.element.open) return;
    const focused = this.element.contains(this.element.ownerDocument.activeElement);
    this.element.open = false;
    if (focused) this.element.querySelector("summary")?.focus();
  }
}
