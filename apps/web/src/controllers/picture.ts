import { Controller } from "@hotwired/stimulus";

export default class extends Controller<HTMLElement> {
  private get dialog() {
    const id = this.element.dataset.dialog;
    const dialog = id ? this.element.ownerDocument.getElementById(id) : null;
    return dialog instanceof HTMLDialogElement ? dialog : null;
  }

  connect() {
    if (typeof this.dialog?.showModal === "function") this.element.setAttribute("aria-haspopup", "dialog");
  }

  open(event: MouseEvent) {
    const dialog = this.dialog;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      || typeof dialog?.showModal !== "function") return;
    if (!dialog.open) dialog.showModal();
    event.preventDefault();
  }

  closeOnBackdrop(event: MouseEvent) {
    const dialog = event.currentTarget instanceof HTMLDialogElement ? event.currentTarget : null;
    if (!dialog || event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  }
}
