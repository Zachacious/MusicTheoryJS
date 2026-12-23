/**
 * Key and key changes from audio.
 *
 * Chroma energy summed over the whole recording goes through the same
 * Krumhansl–Schmuckler ranking as symbolic input ({@link detectKey}). For
 * key changes, the chroma is pooled into short blocks, each block becomes a
 * set of weighted pitch-class events, and the symbolic
 * {@link detectModulations} does the windowing, smoothing and merging — so
 * audio and note streams share one modulation detector. Times are seconds.
 */

import { type KeyEstimate, detectKey } from "../analysis/key.js";
import {
  type KeySegment,
  type ModulationOptions,
  detectModulations,
} from "../analysis/modulation.js";
import { detectProgressionKey } from "../analysis/progression-key.js";
import type { NoteEventInput } from "../analysis/types.js";
import { detectAudioChords } from "./audio-chords.js";
import { type ChromaFramesOptions, chromaEnergy } from "./beat-chroma.js";

/** Options for {@link detectAudioKey}. */
export interface AudioKeyOptions extends ChromaFramesOptions {
  /**
   * Also read the key from the chord timeline ({@link detectAudioChords}
   * then {@link detectProgressionKey}) and combine it with the chroma
   * profile. Pitch counts alone misread many progressions; the chords fix
   * most of those. Costs a beat-tracking and chord pass. Default `true`.
   */
  readonly harmony?: boolean;
}

/** Options for {@link detectAudioModulations}. */
export interface AudioModulationOptions
  extends ChromaFramesOptions,
    ModulationOptions {}

const PITCH_NAMES = [
  "C4",
  "C#4",
  "D4",
  "D#4",
  "E4",
  "F4",
  "F#4",
  "G4",
  "G#4",
  "A4",
  "A#4",
  "B4",
] as const;

/**
 * Rank all 24 keys for a recording, best first. The summed chroma energy
 * goes through the {@link detectKey} profiles, and, unless `harmony` is
 * `false`, the chord timeline goes through {@link detectProgressionKey};
 * each key's score weighs the chords 3:1 over the profile (0–1). Pass `harmonic: true` to
 * keep drums out of the pitch-class weights.
 *
 * @throws TypeError when `samples` is not a typed array; RangeError for a
 *   bad sample rate or analysis options.
 *
 * @example
 * ```ts
 * import { detectAudioKey } from "musictheoryjs";
 * const sr = 8000;
 * const tone = (f) => Array.from({ length: 4000 }, (_, i) => Math.sin((2 * Math.PI * f * i) / sr));
 * const scale = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25, 392, 261.63];
 * const audio = new Float64Array(scale.flatMap(tone));
 * detectAudioKey(audio, sr)[0].key.toString(); // => "C major"
 * ```
 */
export function detectAudioKey(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: AudioKeyOptions = {}
): KeyEstimate[] {
  const { harmony = true, ...chroma } = options;
  const { energy, frames } = chromaEnergy(samples, sampleRate, chroma);
  const weights = new Array<number>(12).fill(0);
  for (let t = 0; t < frames; t++) {
    for (let k = 0; k < 12; k++) {
      weights[k] = (weights[k] as number) + (energy[t * 12 + k] as number);
    }
  }
  const profile = detectKey(weights);
  if (!harmony) return profile;

  const chords = detectAudioChords(samples, sampleRate, chroma)
    .filter((seg) => seg.chord !== null)
    .map((seg) => ({ chord: seg.chord, duration: seg.end - seg.start }));
  if (chords.length < 2) return profile;
  const byChords = new Map(
    detectProgressionKey(chords).map((e) => [e.key.toString(), e.score])
  );
  return profile
    .map((e) => ({
      ...e,
      // Profile correlation runs -1..1; bring it to 0..1 to match. The chords
      // lead (they read the key the way a musician does); the profile breaks
      // ties and carries recordings with too few chords.
      score:
        ((e.score + 1) / 2) * 0.25 +
        (byChords.get(e.key.toString()) ?? 0) * 0.75,
    }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Split a recording into key segments (seconds), detecting where it
 * modulates. Window, hop, and minimum-segment options are in seconds and
 * mean what they do for {@link detectModulations}; the default window is
 * an eighth of the recording, but at least 12 s (about six bars at
 * 120 BPM — shorter windows confuse a key with its neighbours).
 *
 * @throws TypeError when `samples` is not a typed array; RangeError for a
 *   bad sample rate, analysis options, or window sizes.
 *
 * @example
 * ```ts
 * import { detectAudioModulations } from "musictheoryjs";
 * const sr = 8000;
 * const tone = (f) => Array.from({ length: 4000 }, (_, i) => Math.sin((2 * Math.PI * f * i) / sr));
 * const c = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25];
 * const g = [392, 440, 493.88, 523.25, 587.33, 659.25, 739.99, 783.99];
 * const audio = new Float64Array([...c, ...c, ...g, ...g].flatMap(tone));
 * const segments = detectAudioModulations(audio, sr, { windowSize: 4, hopSize: 2 });
 * segments.map((s) => s.key.toString()); // => ["C major", "G major"]
 * Math.abs(segments[1].start - 8) <= 1; // => true
 * ```
 */
export function detectAudioModulations(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: AudioModulationOptions = {}
): KeySegment[] {
  const { energy, frames, step } = chromaEnergy(samples, sampleRate, options);
  if (frames === 0) return [];

  // Pool frames into blocks of about a quarter second.
  const perBlock = Math.max(1, Math.round(0.25 / step));
  const blockSeconds = perBlock * step;
  const blocks = Math.ceil(frames / perBlock);
  const pooled = new Float64Array(blocks * 12);
  let max = 0;
  for (let t = 0; t < frames; t++) {
    const b = Math.floor(t / perBlock);
    for (let k = 0; k < 12; k++) {
      const v = (pooled[b * 12 + k] as number) + (energy[t * 12 + k] as number);
      pooled[b * 12 + k] = v;
      if (v > max) max = v;
    }
  }
  if (max === 0) return [];

  // Each block becomes one event per pitch class whose duration (inside
  // the block) is proportional to that class's energy, so the symbolic
  // detector's duration weighting reproduces the chroma weighting.
  const events: NoteEventInput[] = [];
  for (let b = 0; b < blocks; b++) {
    const start = b * blockSeconds;
    for (let k = 0; k < 12; k++) {
      const w = (pooled[b * 12 + k] as number) / max;
      if (w > 1e-6) {
        events.push({
          pitch: PITCH_NAMES[k] as string,
          start,
          duration: w * blockSeconds,
        });
      }
    }
  }
  const span = blocks * blockSeconds;
  const windowSize =
    options.windowSize ?? Math.min(span, Math.max(12, span / 8));
  const modulation: ModulationOptions = {
    windowSize,
    ...(options.hopSize === undefined ? {} : { hopSize: options.hopSize }),
    ...(options.minSegment === undefined
      ? {}
      : { minSegment: options.minSegment }),
  };
  return detectModulations(events, modulation);
}
