import { Controller } from "@hotwired/stimulus";

// The speech control's island. With no script the control is a link to the recording, which the browser opens and
// plays. Script plays it in place: a press plays it, a second press stops it, and starting one stops any other playing
// on the page. `data-playing` is set while it plays, which swaps its icon. A sentence page's player (`SpeechPlayer`) is a
// root that holds the link (`data-play`), a bar of how far it has played (`data-progress`) or its waveform
// (`data-waveform`), and a button for each speed (`data-speed`): the bar and the speeds are hidden
// (`data-scripted`) until script shows them, as they need it. The waveform shows without script, and script fills it.

/** What plays a recording: the browser's `Audio`, or a test's stand-in. */
export interface Player {
  play(): Promise<void>;
  pause(): void;
  currentTime: number;
  paused?: boolean;
  duration?: number;
  playbackRate?: number;
  addEventListener(type: "play" | "playing" | "ended" | "pause" | "timeupdate" | "error", listener: () => void): void;
}

// The active control, including a recording paused by native media controls.
let playing: { element: HTMLElement; stop: () => void } | undefined;

function playedShare(player: Player): number {
  const { currentTime, duration } = player;
  if (!Number.isFinite(currentTime) || !duration || !Number.isFinite(duration) || duration < 0) return 0;
  return Math.max(0, Math.min(1, currentTime / duration));
}

function enhance(element: HTMLElement, makePlayer: (src: string) => Player = (src) => new Audio(src)): () => void {
  // A row's control is the link itself; a player's link is inside it.
  const link = (element.querySelector?.<HTMLAnchorElement>("a[data-play]") ?? element) as HTMLAnchorElement;
  const progress = element.querySelector?.<HTMLElement>("[data-progress]") ?? undefined;
  // The waveform is a progress bar only while script fills it.
  const waveform = element.querySelector?.<HTMLElement>("[data-waveform]") ?? undefined;
  const bars = Array.from(waveform?.querySelectorAll<HTMLElement>("[data-bar]") ?? []);
  const meter = waveform ?? element.querySelector?.<HTMLElement>("[role=progressbar]") ?? undefined;
  const meterAttributes = { role: "progressbar", "aria-label": "Played", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "0" };
  if (waveform) for (const [name, value] of Object.entries(meterAttributes)) waveform.setAttribute(name, value);
  const speeds = [...(element.querySelectorAll?.<HTMLButtonElement>("[data-speed]") ?? [])];
  const scripted = [...(element.querySelectorAll?.<HTMLElement>("[data-scripted]") ?? [])];
  for (const part of scripted) part.hidden = false;
  let speed = speeds.find((b) => b.getAttribute("aria-pressed") === "true");
  const unavailable = new Set<string>();
  const label = link.getAttribute("aria-label");
  let player: Player | undefined;
  let playerSrc: string | undefined;
  let renderedRate = 1;
  // While the page's play request is pending, its rejection handles errors.
  let starting = false;
  const showProgress = (share: number) => {
    if (progress) progress.style.width = `${share * 100}%`;
    meter?.setAttribute("aria-valuenow", String(Math.round(share * 100)));
  };
  let playedBars = 0;
  const showWaveform = (player?: Player) => {
    // The audio clock can advance by about 14 ms before playback gets going.
    const share = player && player.currentTime >= 0.025 ? playedShare(player) : 0;
    // Color each bar at the midpoint of its slice of the recording.
    const next = Math.round(share * bars.length);
    for (let i = Math.min(playedBars, next); i < Math.max(playedBars, next); i++) {
      bars[i]!.toggleAttribute("data-played", i < next);
    }
    playedBars = next;
  };
  // Sample the audio clock on each frame. The clock accounts for speed changes and stalls.
  let frame: number | undefined;
  const stopAnimation = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
  const animate = () => {
    frame = undefined;
    if (!player || player.paused) return;
    showWaveform(player);
    frame = requestAnimationFrame(animate);
  };
  const isPlaying = () => element.dataset.playing !== undefined;
  // Each press that plays is an attempt: a stop ends it, so a play it cut short doesn't count as a file that won't play.
  let attempt = 0;
  const stop = () => {
    attempt++;
    delete element.dataset.playing;
    if (playing?.element === element) playing = undefined;
    stopAnimation();
    player?.pause();
    if (player) player.currentTime = 0;
    showProgress(0);
    showWaveform();
    if (label) link.setAttribute("aria-label", label);
  };
  const load = (originalTime: number) => {
    const rate = Number(speed?.dataset.speed ?? 1);
    const variant = speed?.dataset.speedSrc;
    const src = variant && !unavailable.has(variant) ? variant : link.href;
    if (!player || src !== playerSrc) {
      const previous = player;
      attempt++;
      starting = false;
      stopAnimation();
      const made = makePlayer(src);
      player = made;
      playerSrc = src;
      renderedRate = src === link.href ? 1 : rate;
      previous?.pause();
      // Before metadata arrives, Audio uses this as its default playback start position.
      if (originalTime > 0) made.currentTime = originalTime / renderedRate;
      made.addEventListener("ended", () => {
        if (player === made && isPlaying()) stop();
      });
      // Native media controls can issue a play even after this recording lost ownership.
      made.addEventListener("play", () => {
        if (player === made && isPlaying()) return;
        made.pause();
        made.currentTime = 0;
      });
      if (bars.length) {
        made.addEventListener("playing", () => {
          if (player === made && isPlaying() && frame === undefined) animate();
        });
        made.addEventListener("pause", () => {
          if (player !== made || !isPlaying() || !made.paused) return;
          stopAnimation();
          showProgress(playedShare(made));
          showWaveform(made);
        });
      }
      made.addEventListener("error", () => {
        if (starting || player !== made || !isPlaying()) return;
        if (!useOriginal(!made.paused, false)) {
          stop();
          player = undefined;
        }
      });
      made.addEventListener("timeupdate", () => {
        if (player === made && isPlaying()) showProgress(playedShare(made));
      });
    }
    player.playbackRate = rate / renderedRate;
  };
  // A slow file may be unavailable during a media rollout or a network failure. Play the original at the same speed.
  const useOriginal = (resume: boolean, openLinkOnError: boolean): boolean => {
    if (!player || !playerSrc || playerSrc === link.href) return false;
    unavailable.add(playerSrc);
    load(player.currentTime * renderedRate);
    if (resume) play(openLinkOnError);
    return true;
  };
  const play = (openLinkOnError: boolean) => {
    const current = ++attempt;
    starting = true;
    // A file that won't play leaves the link to open it.
    player!.play().then(() => {
      if (current === attempt) starting = false;
    }, (error: unknown) => {
      if (current !== attempt) return;
      starting = false;
      // A native pause can interrupt play before it starts. The recording is still resumable.
      if (player?.paused && error instanceof DOMException && error.name === "AbortError") return;
      if (useOriginal(true, openLinkOnError)) return;
      stop();
      player = undefined;
      if (openLinkOnError) window.location.assign(link.href);
    });
  };
  const onClick = (event: Event) => {
    // A modified click opens the file, as a link does.
    const mouse = event as MouseEvent;
    if (mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey) return;
    event.preventDefault();
    if (isPlaying()) {
      stop();
      return;
    }
    playing?.stop();
    load(0);
    element.dataset.playing = "";
    link.setAttribute("aria-label", "Stop the sentence");
    playing = { element, stop };
    play(true);
  };
  // A speed applies at once, to what's playing, and to every play after.
  const onSpeed = (event: Event) => {
    speed = event.currentTarget as HTMLButtonElement;
    for (const b of speeds) b.setAttribute("aria-pressed", String(b === speed));
    if (!player || !isPlaying()) return;
    const previous = player;
    const resume = !previous.paused;
    load(previous.currentTime * renderedRate);
    if (player !== previous && resume) play(false);
  };
  link.addEventListener("click", onClick);
  for (const b of speeds) b.addEventListener("click", onSpeed);
  return () => {
    stop();
    link.removeEventListener("click", onClick);
    for (const b of speeds) b.removeEventListener("click", onSpeed);
    for (const part of scripted) part.hidden = true;
    if (waveform) for (const name of Object.keys(meterAttributes)) waveform.removeAttribute(name);
  };
}

export default class extends Controller<HTMLElement> {
  private cleanup?: () => void;

  connect() {
    this.cleanup = enhance(this.element);
  }

  disconnect() {
    this.cleanup?.();
  }
}
