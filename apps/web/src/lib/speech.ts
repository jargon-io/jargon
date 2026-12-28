export const mediaBaseUrl = "https://media.jargon.io";

export const slowSpeechRates = [0.5, 0.75] as const;

/** The immutable MP3 rendered by the Media workflow from a pinned recording. Bump the version if rendering changes. */
export function slowSpeechName(original: string, rate: (typeof slowSpeechRates)[number]): string {
  return `${original}.rubberband-r3-v1-${rate}x.mp3`;
}
