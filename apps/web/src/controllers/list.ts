import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["results"];
  declare readonly hasResultsTarget: boolean;
  declare readonly resultsTarget: HTMLElement;

  focus(event: Event) {
    if (event.target === this.element && this.hasResultsTarget) this.resultsTarget.focus({ preventScroll: true });
  }
}
