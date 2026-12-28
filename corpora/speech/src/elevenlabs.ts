import type { SpeechBalance, SpeechProvider } from "./provider.ts";

const endpoint = "https://api.elevenlabs.io/v1";
const settings = { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 };
const outputFormat = "mp3_44100_64";
const model = "eleven_v4";
const modelName = "Eleven v4";

export function elevenLabs(key: string): SpeechProvider {
  const headers = { "xi-api-key": key };
  return {
    name: "ElevenLabs",
    unit: "credits",
    outputFormat,
    voices: [
      { id: "qbfQuoRJv1T3ei3qV4bc", name: "Kazuha", model, modelName, settings, speaker: "female" },
      { id: "8zFFBbtAT2eoznLuzUMT", name: "Ryu", model, modelName, settings, speaker: "male" },
    ],
    quote({ text }) {
      // The estimate uses the measured Japanese rate. Budget each request at the full per-character rate.
      return { expected: [...text].length * 0.441, maximum: text.length };
    },
    async balance(): Promise<SpeechBalance> {
      const response = await fetch(`${endpoint}/user/subscription`, {
        headers, redirect: "error", signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`ElevenLabs subscription returned HTTP ${response.status}`);
      const body = await response.json() as { tier: string; character_count: number; character_limit: number };
      return { plan: body.tier, used: body.character_count, limit: body.character_limit, reserve: 5_000 };
    },
    async synthesize({ language, text, voice }) {
      const response = await fetch(`${endpoint}/text-to-speech/${encodeURIComponent(voice.id)}?output_format=${outputFormat}`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ text, language_code: language, model_id: voice.model, voice_settings: voice.settings }),
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error(`ElevenLabs speech returned HTTP ${response.status}`);
      const audio = new Uint8Array(await response.arrayBuffer());
      const charged = response.headers.get("character-cost");
      return { audio, ...(charged === null ? {} : { cost: Number(charged) }) };
    },
  };
}
