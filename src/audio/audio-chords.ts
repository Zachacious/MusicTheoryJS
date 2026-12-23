/**
 * A chord timeline from audio: beat-synchronous chroma scored against chord
 * templates, then smoothed with a Viterbi pass so the chord changes only when
 * the evidence for a new one outweighs a change penalty — the usual way to
 * keep a passing tone or a drum hit from flickering the chord for one beat.
 */

import type { Chord } from "../chord/chord.js";
import { detectChordsFromWeights } from "../chord/recognize.js";
import type { ChordQuality } from "../chord/templates.js";
import {
  type BeatChromaOptions,
  type BeatChromaSpan,
  beatChroma,
} from "./beat-chroma.js";
import { trackBeats } from "./beat.js";
import { soundRange } from "./internal.js";
import { stft } from "./stft.js";

/** Options for {@link detectAudioChords}. */
export interface AudioChordOptions extends BeatChromaOptions {
  /** Beat times in seconds to segment on, used as given: only the spans
   * between them are labelled. Default: tracked with `trackBeats`, plus the
   * part-beats before the first beat and after the last, so the timeline
   * covers the recording from its first sound to its last. */
  readonly beats?: readonly number[];
  /** Qualities to consider. Default: major, minor, 7, m7, maj7, m7b5, dim,
   * aug, sus2, sus4 — the vocabulary chroma can tell apart reliably. */
  readonly qualities?: readonly ChordQuality[];
  /** Score a chord must beat per beat to win over the change penalty;
   * higher values give fewer, longer chords. Default 0.08. */
  readonly changePenalty?: number;
  /** Score of "no chord" for each beat: spans that no chord fits better
   * than this come back as `null` chords. Default 0.6. */
  readonly noChordScore?: number;
  /** Read a slash bass from the low register. Default true. */
  readonly bass?: boolean;
}

/** One stretch of the timeline. */
export interface AudioChordSegment {
  /** Start and end in seconds. */
  readonly start: number;
  readonly end: number;
  /** Index of the first beat and one past the last, into `options.beats`
   * or the tracked grid. */
  readonly startBeat: number;
  readonly endBeat: number;
  /** The chord, or `null` for no chord (silence, drums only, noise). */
  readonly chord: Chord | null;
  /** `chord.toString()`, or `"N.C."` for no chord. */
  readonly symbol: string;
  /** Mean template score over the segment, 0 to 1. */
  readonly score: number;
}

const DEFAULT_QUALITIES: readonly ChordQuality[] = [
  "maj",
  "min",
  "dom7",
  "min7",
  "maj7",
  "min7b5",
  "dim",
  "aug",
  "sus2",
  "sus4",
];

interface State {
  readonly key: string;
  readonly chord: Chord | null;
}

/**
 * The chords of a recording, one segment per chord, aligned to beats.
 *
 * Each beat span's chroma (from the harmonic part when `harmonic` is set) is
 * scored against every root and quality; a Viterbi pass then picks the
 * sequence with the best total score less `changePenalty` per change.
 * Consecutive beats on the same chord merge into one segment. With `bass`
 * on, a segment whose strongest low-register pitch class is another chord
 * tone gets that slash bass.
 *
 * @example
 * ```ts
 * import { detectAudioChords } from "musictheoryjs";
 * const sr = 8000;
 * const chord = (freqs, seconds) =>
 *   Array.from({ length: sr * seconds }, (_, i) =>
 *     freqs.reduce((sum, f) => sum + Math.sin((2 * Math.PI * f * i) / sr), 0) / freqs.length
 *   );
 * const audio = new Float64Array([
 *   ...chord([261.63, 329.63, 392], 2),
 *   ...chord([220, 261.63, 329.63], 2),
 * ]);
 * const beats = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];
 * detectAudioChords(audio, sr, { beats }).map((s) => s.symbol); // => ["C", "Am"]
 * ```
 */
export function detectAudioChords(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: AudioChordOptions = {}
): AudioChordSegment[] {
  const beats = options.beats ?? trackedGrid(samples, sampleRate);
  const spans = beatChroma(samples, sampleRate, beats, options);
  if (spans.length === 0) return [];
  const qualities = options.qualities ?? DEFAULT_QUALITIES;
  const penalty = options.changePenalty ?? 0.08;
  const noChord = options.noChordScore ?? 0.6;
  if (!(penalty >= 0) || !Number.isFinite(penalty)) {
    throw new RangeError(
      `changePenalty must be a non-negative number, got ${penalty}`
    );
  }
  if (!Number.isFinite(noChord)) {
    throw new RangeError(`noChordScore must be a number, got ${noChord}`);
  }

  // Emission scores per beat for every state; state 0 is "no chord".
  const states: State[] = [{ key: "N", chord: null }];
  const stateIndex = new Map<string, number>([["N", 0]]);
  const emissions: Float64Array[] = [];
  const limit = qualities.length * 12;
  const quiet = quietSpans(samples, sampleRate, spans);
  spans.forEach((span, i) => {
    const silent = quiet[i] as boolean;
    const readings = silent
      ? []
      : detectChordsFromWeights(span.chroma, { qualities, limit });
    for (const r of readings) {
      const key = `${r.root.pitchClass}:${r.quality}`;
      if (!stateIndex.has(key)) {
        stateIndex.set(key, states.length);
        states.push({ key, chord: r.chord });
      }
    }
    const row = new Map<number, number>([[0, silent ? 1 : noChord]]);
    for (const r of readings) {
      row.set(
        stateIndex.get(`${r.root.pitchClass}:${r.quality}`) as number,
        r.score
      );
    }
    emissions.push(rowToArray(row, states.length));
  });
  // States discovered late need columns in earlier rows.
  for (let t = 0; t < emissions.length; t++) {
    const row = emissions[t] as Float64Array;
    if (row.length < states.length) {
      const grown = new Float64Array(states.length);
      grown.set(row);
      emissions[t] = grown;
    }
  }

  const path = viterbi(emissions, penalty);

  const bassSpans =
    options.bass === false
      ? null
      : beatChroma(samples, sampleRate, beats, {
          ...options,
          minFrequency: 40,
          maxFrequency: 200,
        });

  const segments: AudioChordSegment[] = [];
  let startBeat = 0;
  for (let t = 1; t <= path.length; t++) {
    if (t < path.length && path[t] === path[startBeat]) continue;
    const state = states[path[startBeat] as number] as State;
    let score = 0;
    for (let i = startBeat; i < t; i++) {
      score += (emissions[i] as Float64Array)[
        path[startBeat] as number
      ] as number;
    }
    let chord = state.chord;
    if (
      chord !== null &&
      bassSpans !== null &&
      hasBass(
        samples,
        sampleRate,
        (spans[startBeat] as BeatChromaSpan).start,
        (spans[t - 1] as BeatChromaSpan).end
      )
    ) {
      chord = withBassFrom(chord, bassSpans, startBeat, t);
    }
    segments.push({
      start: (spans[startBeat] as BeatChromaSpan).start,
      end: (spans[t - 1] as BeatChromaSpan).end,
      startBeat,
      endBeat: t,
      chord,
      symbol: chord === null ? "N.C." : chord.toString(),
      score: score / (t - startBeat),
    });
    startBeat = t;
  }
  return segments;
}

/** Spans with no chroma, or far quieter (below 1/30 of the RMS, about
 * -30 dB) than the loudest span — the chroma of a near-silent span is
 * normalised noise, not a chord. */
function quietSpans(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  spans: readonly BeatChromaSpan[]
): boolean[] {
  const rms = spans.map((span) => {
    const from = Math.max(0, Math.floor(span.start * sampleRate));
    const to = Math.min(samples.length, Math.floor(span.end * sampleRate));
    let sum = 0;
    for (let i = from; i < to; i++) sum += (samples[i] as number) ** 2;
    return to > from ? Math.sqrt(sum / (to - from)) : 0;
  });
  const loudest = Math.max(...rms);
  return spans.map(
    (span, i) =>
      span.chroma.every((x) => x === 0) || (rms[i] as number) < loudest / 30
  );
}

function rowToArray(
  row: ReadonlyMap<number, number>,
  size: number
): Float64Array {
  const out = new Float64Array(size);
  for (const [i, v] of row) out[i] = v;
  return out;
}

/** Best state path maximising total emission minus `penalty` per change. */
function viterbi(
  emissions: readonly Float64Array[],
  penalty: number
): number[] {
  const n = emissions.length;
  const size = (emissions[0] as Float64Array).length;
  let score = Float64Array.from(emissions[0] as Float64Array);
  const back: Int32Array[] = [];
  for (let t = 1; t < n; t++) {
    let bestPrev = 0;
    for (let s = 1; s < size; s++) {
      if ((score[s] as number) > (score[bestPrev] as number)) bestPrev = s;
    }
    const next = new Float64Array(size);
    const from = new Int32Array(size);
    const row = emissions[t] as Float64Array;
    for (let s = 0; s < size; s++) {
      const stay = score[s] as number;
      const move = (score[bestPrev] as number) - penalty;
      if (stay >= move) {
        next[s] = stay + (row[s] as number);
        from[s] = s;
      } else {
        next[s] = move + (row[s] as number);
        from[s] = bestPrev;
      }
    }
    back.push(from);
    score = next;
  }
  let last = 0;
  for (let s = 1; s < size; s++)
    if ((score[s] as number) > (score[last] as number)) last = s;
  const path = new Array<number>(n);
  path[n - 1] = last;
  for (let t = n - 1; t > 0; t--) {
    path[t - 1] = (back[t - 1] as Int32Array)[path[t] as number] as number;
  }
  return path;
}

/** True when at least 5% of the stretch's spectral energy lies between
 * 40 and 200 Hz — otherwise the low-register chroma is window leakage, not
 * a bass line. */
function hasBass(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  start: number,
  end: number
): boolean {
  const from = Math.max(0, Math.floor(start * sampleRate));
  const to = Math.min(samples.length, Math.floor(end * sampleRate));
  let frameSize = 1024;
  while (frameSize * 2 <= to - from && frameSize < 8192) frameSize *= 2;
  if (to - from < frameSize) return false;
  const spec = stft(samples.subarray(from, to), sampleRate, { frameSize });
  const binHz = sampleRate / spec.frameSize;
  let low = 0;
  let total = 0;
  for (let f = 0; f < spec.frames; f++) {
    for (let b = 1; b < spec.bins; b++) {
      const i = f * spec.bins + b;
      const power = (spec.re[i] as number) ** 2 + (spec.im[i] as number) ** 2;
      total += power;
      const hz = b * binHz;
      if (hz >= 40 && hz <= 200) low += power;
    }
  }
  return total > 0 && low >= 0.05 * total;
}

/** The chord over its strongest low-register pitch class, when that is one
 * of its tones other than the root. */
function withBassFrom(
  chord: Chord,
  bassSpans: readonly BeatChromaSpan[],
  from: number,
  to: number
): Chord {
  const sum = new Float64Array(12);
  for (let i = from; i < to; i++) {
    const c = (bassSpans[i] as BeatChromaSpan).chroma;
    for (let pc = 0; pc < 12; pc++)
      sum[pc] = (sum[pc] as number) + (c[pc] as number);
  }
  let best = 0;
  for (let pc = 1; pc < 12; pc++)
    if ((sum[pc] as number) > (sum[best] as number)) best = pc;
  const root = chord.root.pitchClass;
  // The bass must clearly outweigh the root down there, not merely edge it.
  if ((sum[best] as number) === 0 || best === root) return chord;
  if ((sum[best] as number) < 1.25 * (sum[root] as number)) return chord;
  const tone = chord.notes.find((n) => n.pitchClass === best);
  return tone === undefined ? chord : chord.withBass(tone);
}

/**
 * The tracked beat grid for chord detection: `trackBeats` already covers
 * the sound in whole beats; the part-beat left at either end (more than a
 * quarter beat) becomes one more span, so the first and last chords of a
 * recording are labelled even when they start or ring off-grid.
 */
function trackedGrid(
  samples: Float32Array | Float64Array,
  sampleRate: number
): readonly number[] {
  const beats = trackBeats(samples, sampleRate).beats;
  const sound = soundRange(samples, sampleRate);
  if (!sound || beats.length < 2) return beats;
  const period =
    ((beats[beats.length - 1] as number) - (beats[0] as number)) /
    (beats.length - 1);
  const grid = [...beats];
  if ((grid[0] as number) - sound.start > period / 4) grid.unshift(sound.start);
  if (sound.end - (grid[grid.length - 1] as number) > period / 4)
    grid.push(sound.end);
  return grid;
}
