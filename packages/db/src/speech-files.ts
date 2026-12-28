export const mediaBaseUrl = "https://media.jargon.io";
export const slowSpeechRates = [0.5, 0.75] as const;
export type SlowSpeechRate = (typeof slowSpeechRates)[number];

/** The immutable MP3 rendered from an original. Bump the version if rendering changes. */
export function slowSpeechName(original: string, rate: SlowSpeechRate): string {
  return `${original}.rubberband-r3-v1-${rate}x.mp3`;
}

export function pinnedSpeechName(url: string): string | undefined {
  const name = url.startsWith(`${mediaBaseUrl}/`) ? url.slice(mediaBaseUrl.length + 1) : "";
  return /^(?:[a-f0-9]{32}|[a-f0-9]{64})\.(?:mp3|ogg)$/.test(name) ? name : undefined;
}
