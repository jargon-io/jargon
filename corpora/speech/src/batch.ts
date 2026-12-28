import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RecordingSentence } from "@jargon/db";
import type { SpeechProvider, SpeechQuote } from "./provider.ts";
import { Journal, writeAtomic } from "./journal.ts";
import { InvalidMp3Error } from "./mp3.ts";
import {
  checkMeta, encodeRecordings, readRecordings, sha256, speechKey,
  type AudioFile, type RecordingMeta, type RecordingSection, type Voice,
} from "./recordings.ts";
import { speakerRating, voiceFor, type Ratings } from "./speakers.ts";

interface BatchOptions {
  directory: string;
  dataset: string;
  baseline: RecordingSection[];
  baselineHash: string;
  candidates: readonly RecordingSentence[];
  ratings: Ratings;
  provider: SpeechProvider;
  limit: number;
  estimate: boolean;
  stopped?: () => boolean;
}

interface Candidate {
  sentence: RecordingSentence;
  voice: Voice;
  key: string;
}

const sentenceKey = ({ source, ref, language, text }: RecordingSentence) => JSON.stringify([source, ref, language, text]);

function quote(provider: SpeechProvider, { sentence, voice }: Candidate): SpeechQuote {
  const cost = provider.quote({ ...sentence, voice });
  if (!Number.isFinite(cost.expected) || cost.expected < 0 || !Number.isSafeInteger(cost.maximum)
      || cost.maximum < cost.expected) throw new Error("Provider returned an invalid cost quote");
  return cost;
}

function* planned({ baseline, candidates, provider, ratings }: BatchOptions): Generator<Candidate> {
  const recorded = new Set(baseline.flatMap(({ recordings }) => recordings.map(sentenceKey)));
  for (const sentence of candidates) {
    if (recorded.has(sentenceKey(sentence))) continue;
    const { language, text } = sentence;
    const voice = voiceFor(language, text, provider.voices, speakerRating(ratings, language, text));
    const requestKey = speechKey(language, text, voice, provider.outputFormat);
    const key = provider.name === "ElevenLabs" ? requestKey : sha256(JSON.stringify([provider.name, requestKey])).slice(0, 32);
    yield { sentence, voice, key };
  }
}

async function processBatch(options: BatchOptions) {
  const { provider, directory, limit, estimate } = options;
  const configuration = {
    kind: "meta", provider: provider.name, voices: provider.voices, outputFormat: provider.outputFormat, speakerVersion: "3",
  } as const;
  const fingerprint = sha256(JSON.stringify([configuration, provider.unit, options.dataset, options.baselineHash,
    options.candidates[0]?.language, [...options.ratings].sort(([a], [b]) => a.localeCompare(b))]));
  const journal = new Journal(directory, fingerprint);
  const meta: RecordingMeta = { ...configuration, ranAt: journal.started };
  checkMeta(meta);
  const output = join(directory, "recordings.jsonl.gz");
  const previous = existsSync(output) ? readRecordings(readFileSync(output))[options.baseline.length] : undefined;
  if (previous && previous.meta.ranAt !== journal.started) throw new Error("Recordings file belongs to a different run");
  const recordings = previous?.recordings ?? [];
  const finished = new Set(recordings.map(sentenceKey));
  const spent = [...journal.attempts.values()].reduce((sum, attempt) => sum + (attempt.cost ?? attempt.maximum), 0);
  const account = await provider.balance?.();
  if (account && (![account.used, account.limit, account.reserve].every((n) => Number.isSafeInteger(n) && n >= 0) || !account.plan)) {
    throw new Error("Provider returned an invalid account balance");
  }
  const remaining = account ? account.limit - account.used : undefined;
  const available = Math.max(0, Math.min(limit - spent,
    account && remaining !== undefined ? remaining - account.reserve : Infinity));

  const cached = new Map<string, AudioFile>();
  for (const section of previous ? [...options.baseline, previous] : options.baseline) {
    if (section.meta.provider !== provider.name) continue;
    for (const recording of section.recordings) {
      const { sha256, bytes, durationMs, peaks } = recording;
      cached.set(recording.key, { sha256, bytes, durationMs, ...(peaks ? { peaks } : {}) });
    }
  }
  const selected: RecordingSentence[] = [];
  const seen = new Set<string>();
  const uncertain = new Set<string>();
  let characters = 0;
  let cost = 0;
  let exhausted = false;
  if (!estimate) journal.initialize(fingerprint);
  try {
    for (const item of planned(options)) {
      if (options.stopped?.()) break;
      const { key, sentence, voice } = item;
      if (finished.has(sentenceKey(sentence))) continue;
      const attempt = journal.attempts.get(key);
      let media = cached.get(key);
      if (!media?.peaks && attempt) media = await journal.audio(key) ?? media;
      if (!media && attempt) {
        uncertain.add(key);
        continue;
      }
      if (!media && !seen.has(key)) {
        const price = quote(provider, item);
        // A small tolerance avoids blocking an exact fit due to rounding the expected cost in an estimate.
        if (cost + price.maximum > available + (estimate ? 1e-9 : 0)) {
          exhausted = true;
          break;
        }
        characters += [...sentence.text].length;
        seen.add(key);
        if (estimate) {
          cost += price.expected;
        } else {
          journal.save(key, { maximum: price.maximum });
          const response = await provider.synthesize({ ...sentence, voice });
          const charged = response.cost ?? price.maximum;
          if (!Number.isFinite(charged) || charged < 0) throw new Error("Provider returned an invalid speech charge");
          cost += charged;
          journal.save(key, { maximum: price.maximum, cost: charged });
          const overcharge = charged > price.maximum
            ? `Provider charged ${charged} ${provider.unit}, above its maximum of ${price.maximum}`
            : undefined;
          try {
            media = await journal.saveAudio(key, response.audio);
          } catch (error) {
            if (overcharge && error instanceof InvalidMp3Error) throw new Error(overcharge, { cause: error });
            throw error;
          }
          if (overcharge) {
            recordings.push({ ...sentence, key, voice: voice.id, ...media });
            throw new Error(overcharge);
          }
          cached.set(key, media);
        }
      }
      if (media && !estimate) recordings.push({ ...sentence, key, voice: voice.id, ...media });
      if (estimate) selected.push(sentence);
    }
  } finally {
    if (!estimate) {
      writeAtomic(output, encodeRecordings(
        recordings.length ? [...options.baseline, { meta, recordings }] : options.baseline.length
          ? options.baseline : [{ meta, recordings: [] }],
      ));
    }
  }
  return { account, remaining, available, cost, characters, selected, recorded: recordings.length, uncertain: [...uncertain], exhausted };
}

export function runBatch(options: BatchOptions) {
  if (!Number.isSafeInteger(options.limit) || options.limit < 1) throw new Error("--limit must be a positive integer");
  return options.estimate ? processBatch(options) : Journal.lock(options.directory, () => processBatch(options));
}
