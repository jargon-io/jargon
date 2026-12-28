import { MPEGDecoder } from "mpg123-decoder";

/** One peak for each bar in the player's waveform. */
export const peakCount = 32;

export class InvalidMp3Error extends Error {}

/** Measure each slice's loudest sample across all channels, as a whole percent of full scale. */
export async function mp3Peaks(bytes: Uint8Array): Promise<number[]> {
  const decoder = new MPEGDecoder();
  await decoder.ready;
  try {
    const { channelData, samplesDecoded, errors } = decoder.decode(bytes);
    if (errors.length > 0) throw new InvalidMp3Error(`MP3 decode: ${errors[0]!.message}`);
    if (samplesDecoded === 0) throw new InvalidMp3Error("MP3 decode: no samples");
    const peaks: number[] = [];
    for (let i = 0; i < peakCount; i++) {
      const start = Math.floor((i * samplesDecoded) / peakCount);
      const end = Math.max(start + 1, Math.floor(((i + 1) * samplesDecoded) / peakCount));
      let peak = 0;
      for (const channel of channelData) {
        for (let sample = start; sample < end; sample++) peak = Math.max(peak, Math.abs(channel[sample]!));
      }
      peaks.push(Math.min(100, Math.round(peak * 100)));
    }
    return peaks;
  } finally {
    decoder.free();
  }
}

// MPEG-1 and -2 Layer III bitrates in kbit/s by header index, and sample rates in Hz.
const bitrates = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const sampleRates = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 2.5: [11025, 12000, 8000] };

/** An MP3's length in milliseconds, from its frames' headers: every Layer III frame holds 1,152 samples (576 in MPEG-2). */
export function mp3DurationMs(bytes: Uint8Array): number {
  let i = 0;
  // An ID3v2 tag first: its size is four 7-bit bytes.
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) i = 10 + ((bytes[6]! << 21) | (bytes[7]! << 14) | (bytes[8]! << 7) | bytes[9]!);
  let seconds = 0;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff || (bytes[i + 1]! & 0xe0) !== 0xe0) {
      i++;
      continue;
    }
    const versionBits = (bytes[i + 1]! >> 3) & 3;
    const layer = (bytes[i + 1]! >> 1) & 3;
    const bitrateIndex = bytes[i + 2]! >> 4;
    const rateIndex = (bytes[i + 2]! >> 2) & 3;
    const padding = (bytes[i + 2]! >> 1) & 1;
    if (versionBits === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) {
      i++;
      continue;
    }
    const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 2.5;
    const kbps = bitrates[version === 1 ? 1 : 2][bitrateIndex]!;
    const rate = sampleRates[version][rateIndex]!;
    const samples = version === 1 ? 1152 : 576;
    const frame = Math.floor(((samples / 8) * kbps * 1000) / rate) + padding;
    if (i + frame > bytes.length) break;
    seconds += samples / rate;
    i += frame;
  }
  return Math.round(seconds * 1000);
}
