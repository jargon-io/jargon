import { Controller } from "@hotwired/stimulus";

export default class extends Controller<HTMLElement> {
  static targets = ["link", "dialog"];
  declare readonly linkTarget: HTMLAnchorElement;
  declare readonly dialogTarget: HTMLDialogElement;

  connect() {
    if (typeof this.dialogTarget.showModal === "function") this.linkTarget.setAttribute("aria-haspopup", "dialog");
  }

  open(event: MouseEvent) {
    const dialog = this.dialogTarget;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      || typeof dialog.showModal !== "function") return;
    if (!dialog.open) dialog.showModal();
    event.preventDefault();
  }

  closeOnBackdrop(event: MouseEvent) {
    const dialog = this.dialogTarget;
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  }
}
