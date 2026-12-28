// A sentence's recordings, played by the audio controller. Each is a link to its file first: with no
// script, the browser opens the file and plays it. The controller plays it in place, and a second press stops it. A person's
// recording comes before a model's. A row draws a chip under its dots, play and who speaks it; a
// sentence's page draws a player in its well: play, its waveform or how far it has played and its length,
// then who speaks it and three speeds. A model's recording carries the mark a model's translation does.
import type { SentenceSpeech } from "../../api.ts";
import { mediaBaseUrl, slowSpeechName, slowSpeechRates } from "../../lib/speech.ts";
import { buttonVariants } from "../ui/button.tsx";
import { cn } from "../../lib/utils.ts";
import { ModelMark } from "./rows.tsx";

/** The seconds a recording lasts, to a tenth: `1.4 s`. */
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function PlayIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className="group-data-[playing]:hidden">
      <path d="M8 5.5v13l10.5-6.5z" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className="hidden group-data-[playing]:block">
      <rect x="7" y="7" width="10" height="10" rx="1" />
    </svg>
  );
}

/** Who speaks a recording: a model's voice by the name its source ran it with, or the person its source names. */
export function speakerOf(speech: SentenceSpeech): string | undefined {
  return speech.voice ?? speech.author;
}

/**
 * The mark on a recording a model spoke, the one a model's translation carries (`ModelMark`), its title
 * naming the model. A person's recording gets none.
 */
export function VoiceMark({ speech, className }: { speech: SentenceSpeech; className?: string }) {
  if (!speech.machine) return null;
  return <ModelMark label={`Machine voice by ${speech.machine}`} {...(className && { className })} />;
}

/**
 * A row's control for one recording, a link to its file that the controller plays in place: a small chip under the row's
 * dots with play, who speaks it and a model's mark. A long name is cut short with an ellipsis.
 * It has no box: its last item ends where the dots do, a hover brightens it, its focus ring sits just outside it, inside
 * the row, and its press area reaches past it, 8 px to the left and 4 px to the right, the row's edge. The press area
 * lies under its items, so the mark still shows its title.
 */
export function SpeechControl({ speech }: { speech: SentenceSpeech }) {
  const name = speakerOf(speech);
  const label = ["Play the sentence", name && `spoken by ${name}`, speech.machine && `a machine voice by ${speech.machine}`].filter(Boolean).join(", ");
  return (
    <a
      href={speech.url}
      type={speech.mime}
      data-controller="audio"
      aria-label={label}
      className="group relative isolate inline-flex h-7 max-w-full items-center gap-1 rounded-sm text-muted-foreground after:absolute after:inset-y-0 after:-right-1 after:-left-2 after:-z-10 hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
    >
      <span className="flex size-3.5 shrink-0 [&_svg]:size-3.5">
        <PlayIcon />
        <StopIcon />
      </span>
      {name && <span className="max-w-20 truncate text-xs leading-4">{name}</span>}
      <VoiceMark speech={speech} />
    </a>
  );
}

/**
 * A recording's waveform: a bar for each of its peaks, measured from its file before the build, as tall as
 * the peak beside the recording's loudest. The controller marks each bar as playback reaches it and makes the waveform
 * a progress bar.
 */
function Waveform({ peaks }: { peaks: number[] }) {
  const loudest = Math.max(1, ...peaks);
  return (
    <span data-waveform="" className="flex h-8 min-w-0 flex-1 items-center gap-px">
      {peaks.map((peak, i) => (
        <span key={i} aria-hidden data-bar="" className="min-h-0.5 min-w-0.5 flex-1 rounded-full bg-border data-[played]:bg-foreground" style={{ height: `${(peak / loudest) * 100}%` }} />
      ))}
    </span>
  );
}

/** The speeds a player plays at, slowest first, as every scale here starts at the easy end. */
const speeds = [...slowSpeechRates, 1] as const;

/**
 * One recording's player, as a sentence page's well draws it: the play button beside its waveform, or a bar of how far
 * it has played for a recording with no peaks, and the recording's length, then who speaks it, a model's voice by name
 * with the model's mark or a person by theirs, and the speeds. The bar and the speeds need script, so they show once the
 * controller runs; with none, play opens the file. The waveform shows without it, as the recording's shape.
 */
export function SpeechPlayer({ speech }: { speech: SentenceSpeech }) {
  // These are the pinned originals that Media publishes with both slow variants: a generated recording, named by its
  // `speechKey`, and a person's, named by its bytes' SHA-256.
  const original = speech.url.startsWith(`${mediaBaseUrl}/`) ? speech.url.slice(mediaBaseUrl.length + 1) : "";
  const pinned = /^([a-f0-9]{32}|[a-f0-9]{64})\.(mp3|ogg)$/.test(original);
  return (
    <div data-controller="audio" className="group flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <a
          href={speech.url}
          type={speech.mime}
          data-play=""
          aria-label="Play the sentence"
          className={cn(buttonVariants({ variant: "default", size: "icon" }), "size-9 shrink-0 rounded-full [&_svg]:size-4")}
        >
          <PlayIcon />
          <StopIcon />
        </a>
        {speech.peaks?.length ? (
          <Waveform peaks={speech.peaks} />
        ) : (
          <span data-scripted="" hidden role="progressbar" aria-label="Played" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} className="relative h-1 flex-1 overflow-hidden rounded-full bg-border">
            <span data-progress="" className="absolute inset-y-0 left-0 w-0 rounded-full bg-foreground" />
          </span>
        )}
        {speech.durationMs !== undefined && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{seconds(speech.durationMs)}</span>}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
          {speakerOf(speech)}
          <VoiceMark speech={speech} className="ml-1.5 align-[-0.1em]" />
        </span>
        <span data-scripted="" hidden role="group" aria-label="Speed" className="inline-flex shrink-0 rounded-md border text-xs tabular-nums">
          {speeds.map((rate) => (
            <button
              key={rate}
              type="button"
              data-speed={rate}
              data-speed-src={pinned && rate !== 1 ? `${mediaBaseUrl}/${slowSpeechName(original, rate)}` : undefined}
              aria-pressed={rate === 1}
              className="px-2 py-1 text-muted-foreground first:rounded-l-md last:rounded-r-md hover:bg-accent aria-pressed:bg-accent aria-pressed:text-foreground"
            >
              {rate}×
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}
