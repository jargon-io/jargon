import { Controller } from "@hotwired/stimulus";

export default class extends Controller<HTMLAudioElement> {
  pauseOtherPlayers() {
    const players = this.element.ownerDocument.querySelectorAll<HTMLAudioElement>('audio[data-controller~="audio"]');
    for (const player of players) {
      if (player !== this.element && !player.paused) player.pause();
    }
  }

  disconnect() {
    this.element.pause();
  }
}
