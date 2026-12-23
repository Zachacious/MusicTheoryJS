/**
 * Tuning detection: where a recording's reference pitch sits (A4 = 432,
 * 440, a tape running a little fast) and how closely its pitches follow
 * 12-tone equal temperament — or any other {@link Tuning}.
 *
 * Fundamentals are found by harmonic summation over each frame's spectral
 * peaks and refined from the harmonics they explain, so overtones (which
 * sit off the 12-TET grid by nature — the fifth harmonic is 14 cents flat)
 * do not bias the estimate. The reference is the circular mean of every
 * fundamental's offset from the 12-TET grid; the fit against other tunings
 * searches every alignment of the tuning's degrees.
 */

import { CENTS_PER_OCTAVE, mod } from "../math/index.js";
import { type TuningLike, asTuning } from "../tuning/registry.js";
import type { Tuning } from "../tuning/tuning.js";
import { nextPow2 } from "./fft.js";
import {
  checkSampleRate,
  estimateF0s,
  frameRms,
  harmonicSalience,
  peakPicker,
  pitchGrid,
} from "./internal.js";
import type { Samples } from "./resample.js";

/** One detected fundamental. */
export interface PitchObservation {
  /** Frame centre in seconds. */
  readonly time: number;
  /** Fundamental frequency in Hz. */
  readonly frequency: number;
  /** Strength of the evidence (summed harmonic amplitude). */
  readonly weight: number;
}

/** Options for {@link pitchObservations} and the tuning estimators. */
export interface PitchObservationOptions {
  /** Analysis frame size in samples. Default: the smallest power of two
   * covering 70 ms (4096 at 44.1 kHz, 2048 at 22.05 kHz). */
  frameSize?: number;
  /** Hop between frames in samples. Default: half the frame. */
  hop?: number;
  /** Lowest fundamental in Hz. Default 55. */
  minFrequency?: number;
  /** Highest fundamental in Hz. Default 1760. */
  maxFrequency?: number;
  /** Fundamentals kept per frame (for chords). Default 6. */
  maxPitches?: number;
  /** Keep fundamentals at least this fraction as salient as the frame's
   * strongest. Default 0.4. */
  threshold?: number;
  /** Frames quieter than this RMS level are skipped. Default 0.005. */
  silenceThreshold?: number;
}

const HARMONICS = 12;

/**
 * The fundamentals sounding through a recording, frame by frame, each with
 * a precise frequency: candidates come from harmonic summation over the
 * spectral peaks, and each is refined to the weighted mean of
 * `peak frequency / harmonic number` over the harmonics it explains. Works
 * for chords as well as single lines. The input to {@link estimateTuning}
 * and {@link fitTunings}, exposed for callers who want to pool several
 * recordings or filter by time.
 *
 * @example
 * ```ts
 * import { pitchObservations } from "musictheoryjs";
 * const sr = 11025;
 * const tone = Float64Array.from({ length: 4096 }, (_, i) =>
 *   Math.sin((2 * Math.PI * 432 * i) / sr) + 0.5 * Math.sin((2 * Math.PI * 864 * i) / sr)
 * );
 * const obs = pitchObservations(tone, sr);
 * obs.length > 0; // => true
 * obs[2].frequency; // => ~432.0
 * ```
 */
export function pitchObservations(
  samples: Samples,
  sampleRate: number,
  options: PitchObservationOptions = {}
): PitchObservation[] {
  checkSampleRate(sampleRate);
  const frameSize =
    options.frameSize ?? nextPow2(Math.round(sampleRate * 0.07));
  const hop = options.hop ?? frameSize >> 1;
  if (!Number.isInteger(frameSize) || frameSize < 64) {
    throw new RangeError(`frameSize must be an integer ≥ 64, got ${frameSize}`);
  }
  if (!Number.isInteger(hop) || hop < 1) {
    throw new RangeError(`hop must be a positive integer, got ${hop}`);
  }
  const grid = pitchGrid(
    options.minFrequency ?? 55,
    options.maxFrequency ?? 1760,
    10
  );
  const maxPitches = options.maxPitches ?? 6;
  const threshold = options.threshold ?? 0.4;
  const gate = options.silenceThreshold ?? 0.005;
  const pick = peakPicker(frameSize, sampleRate, {
    range: 50,
    minFrequency: grid.fmin * 0.9,
    maxFrequency: Math.min(5000, sampleRate / 2),
    maxPeaks: 60,
  });
  const params = { harmonics: HARMONICS, alpha: 0.8, beta: 1 };
  const sal = new Float64Array(grid.bins);
  const out: PitchObservation[] = [];

  for (let start = 0; start + frameSize <= samples.length; start += hop) {
    if (frameRms(samples, start, frameSize) < gate) continue;
    const peaks = pick(samples, start);
    if (peaks.length === 0) continue;
    harmonicSalience(peaks, grid, params, sal);
    let top = 0;
    for (let b = 0; b < sal.length; b++) top = Math.max(top, sal[b] as number);
    if (top <= 0) continue;
    const time = (start + frameSize / 2) / sampleRate;
    const found = estimateF0s(peaks, sal, grid, top * threshold, maxPitches);
    for (const f of found) {
      out.push({ time, frequency: f.frequency, weight: f.weight });
    }
  }
  return out;
}

/** How one pitch class sits against the detected reference. */
export interface PitchClassDeviation {
  /** Pitch class, 0 = C … 11 = B (relative to the detected reference). */
  readonly pitchClass: number;
  /** Weighted mean offset from 12-TET in cents, or `null` if unheard. */
  readonly deviation: number | null;
  /** Share of the total evidence on this pitch class (0–1). */
  readonly weight: number;
}

/** The result of {@link estimateTuning}. */
export interface TuningEstimate {
  /** Detected frequency of A4 in Hz. */
  readonly referenceA4: number;
  /** The reference's offset from A4 = 440, in cents (−50 to 50). */
  readonly offset: number;
  /** How consistently the pitches share that offset, 0–1 (the resultant
   * length of the circular mean; near 1 for a steady 12-TET recording). */
  readonly confidence: number;
  /** Weighted RMS distance, in cents, of every pitch from the 12-TET grid
   * at the detected reference: about 0 for equal temperament, larger for
   * just or other tunings, vibrato, and drift. */
  readonly spread: number;
  /** Per pitch class mean deviation from the grid, C first. */
  readonly pitchClasses: readonly PitchClassDeviation[];
  /** Number of pitch observations used. */
  readonly observations: number;
}

function centsFrom440(frequency: number): number {
  return CENTS_PER_OCTAVE * Math.log2(frequency / 440);
}

function checkObservations(obs: readonly PitchObservation[]): void {
  for (const o of obs) {
    if (!(o.frequency > 0) || !(o.weight >= 0)) {
      throw new RangeError(
        `pitch observations need a positive frequency and non-negative weight, got ${o.frequency} Hz / ${o.weight}`
      );
    }
  }
}

/**
 * Estimate a recording's reference pitch and its distance from 12-tone
 * equal temperament. Every fundamental's offset from the nearest 12-TET
 * pitch (mod 100 cents) is averaged on the circle, weighted by strength,
 * giving the reference (A4 = 432 reads as an offset of about −32 cents) and
 * a confidence; then each pitch class's mean deviation and the overall
 * spread are measured against that reference. The reference is reported
 * within 50 cents of 440: a recording tuned a whole semitone away (A4 =
 * 415.3, Baroque pitch) lands on the same grid and reads as 440. Pass audio with its sample
 * rate, or observations from {@link pitchObservations}.
 * @throws {RangeError} when no pitched sound is found.
 *
 * @example
 * ```ts
 * import { estimateTuning } from "musictheoryjs";
 * const sr = 11025;
 * const tone = Float64Array.from({ length: 8192 }, (_, i) =>
 *   Math.sin((2 * Math.PI * 432 * i) / sr) + 0.5 * Math.sin((2 * Math.PI * 864 * i) / sr)
 * );
 * const est = estimateTuning(tone, sr);
 * est.referenceA4; // => ~432
 * est.offset; // => ~-32
 * est.confidence > 0.99; // => true
 * est.pitchClasses[9].deviation; // => ~0
 * estimateTuning(new Float64Array(8192), sr); // => throws "no pitched"
 * ```
 */
export function estimateTuning(
  observations: readonly PitchObservation[]
): TuningEstimate;
export function estimateTuning(
  samples: Samples,
  sampleRate: number,
  options?: PitchObservationOptions
): TuningEstimate;
export function estimateTuning(
  source: Samples | readonly PitchObservation[],
  sampleRate?: number,
  options: PitchObservationOptions = {}
): TuningEstimate {
  const obs = observationsOf(source, sampleRate, options);
  let sx = 0;
  let sy = 0;
  let total = 0;
  for (const o of obs) {
    const angle = (2 * Math.PI * centsFrom440(o.frequency)) / 100;
    sx += o.weight * Math.cos(angle);
    sy += o.weight * Math.sin(angle);
    total += o.weight;
  }
  if (total === 0) throw new RangeError("no pitched sound found");
  const offset = (Math.atan2(sy, sx) * 100) / (2 * Math.PI);
  const confidence = Math.hypot(sx, sy) / total;
  const referenceA4 = 440 * 2 ** (offset / CENTS_PER_OCTAVE);

  const sum = new Float64Array(12);
  const weight = new Float64Array(12);
  let squares = 0;
  for (const o of obs) {
    // Semitones above C0 at the detected reference.
    const cents =
      CENTS_PER_OCTAVE * Math.log2(o.frequency / referenceA4) + 5700;
    const nearest = Math.round(cents / 100);
    const dev = cents - nearest * 100;
    const pc = mod(nearest, 12);
    sum[pc] = (sum[pc] as number) + dev * o.weight;
    weight[pc] = (weight[pc] as number) + o.weight;
    squares += dev * dev * o.weight;
  }
  const pitchClasses: PitchClassDeviation[] = [];
  for (let pc = 0; pc < 12; pc++) {
    const w = weight[pc] as number;
    pitchClasses.push({
      pitchClass: pc,
      deviation: w > 0 ? (sum[pc] as number) / w : null,
      weight: w / total,
    });
  }
  return {
    referenceA4,
    offset,
    confidence,
    spread: Math.sqrt(squares / total),
    pitchClasses,
    observations: obs.length,
  };
}

function observationsOf(
  source: Samples | readonly PitchObservation[],
  sampleRate: number | undefined,
  options: PitchObservationOptions
): readonly PitchObservation[] {
  let obs: readonly PitchObservation[];
  if (ArrayBuffer.isView(source)) {
    if (sampleRate === undefined) {
      throw new TypeError("a sample rate is required with audio samples");
    }
    obs = pitchObservations(source as Samples, sampleRate, options);
  } else if (Array.isArray(source)) {
    obs = source as readonly PitchObservation[];
    checkObservations(obs);
  } else {
    throw new TypeError(
      "expected audio samples (Float32Array or Float64Array) or pitch observations"
    );
  }
  if (obs.length === 0) throw new RangeError("no pitched sound found");
  return obs;
}

/** How one degree of a tuning is borne out by the recording. */
export interface DegreeFit {
  /** Degree index within the period. */
  readonly degree: number;
  /** Weighted mean offset of the pitches heard on this degree, in cents
   * (positive = sharp of the tuning), or `null` if none were. */
  readonly deviation: number | null;
  /** Share of the evidence on this degree (0–1). */
  readonly weight: number;
}

/** How well a recording fits one tuning; see {@link fitTunings}. */
export interface TuningFit {
  /** The tuning tested. */
  readonly tuning: Tuning;
  /** Weighted RMS distance, in cents, from each pitch to the nearest
   * degree at the best alignment. */
  readonly error: number;
  /** `error` divided by the error expected for pitches spread at random
   * over the tuning: 0 is a perfect fit, near 1 is no better than chance.
   * Comparable across tunings with different step sizes, so a finer
   * tuning does not win merely by having more degrees. */
  readonly score: number;
  /** Pitch class (0 = C, at A4 = 440) nearest the best-fitting position of
   * degree 0. */
  readonly tonic: number;
  /** Cents from that pitch class to degree 0's position (−50 to 50). */
  readonly offset: number;
  /** Per-degree deviations at the best alignment. */
  readonly degrees: readonly DegreeFit[];
}

/** Options for {@link fitTunings}. */
export interface FitTuningOptions extends PitchObservationOptions {
  /** Pin degree 0 within 50 cents of this pitch class (0 = C) instead of
   * searching every alignment — use it when the tonic is known, as it
   * matters for unequal tunings such as Just Intonation. */
  tonic?: number;
}

interface Folded {
  readonly at: Float64Array; // position in [0, period)
  readonly weight: Float64Array;
  readonly total: number;
}

/** Fold observations into a period, pooled into 1-cent bins. */
function fold(obs: readonly PitchObservation[], period: number): Folded {
  const bins = Math.ceil(period);
  const w = new Float64Array(bins);
  const s = new Float64Array(bins);
  let total = 0;
  for (const o of obs) {
    const x = mod(centsFrom440(o.frequency) + 5700, period);
    const b = Math.min(bins - 1, Math.floor(x));
    w[b] = (w[b] as number) + o.weight;
    s[b] = (s[b] as number) + x * o.weight;
    total += o.weight;
  }
  let n = 0;
  for (let b = 0; b < bins; b++) if ((w[b] as number) > 0) n++;
  const at = new Float64Array(n);
  const weight = new Float64Array(n);
  let k = 0;
  for (let b = 0; b < bins; b++) {
    const wb = w[b] as number;
    if (wb <= 0) continue;
    at[k] = (s[b] as number) / wb;
    weight[k] = wb;
    k++;
  }
  return { at, weight, total };
}

/** Signed distance from `x` to the nearest of `degrees` (sorted, in
 * [0, period)), wrapping, plus that degree's index. */
function nearest(
  x: number,
  degrees: readonly { cents: number; index: number }[],
  period: number
): { dist: number; index: number } {
  let best = Number.POSITIVE_INFINITY;
  let index = 0;
  for (const d of degrees) {
    let diff = mod(x - d.cents, period);
    if (diff > period / 2) diff -= period;
    if (Math.abs(diff) < Math.abs(best)) {
      best = diff;
      index = d.index;
    }
  }
  return { dist: best, index };
}

function fitOne(
  folded: Folded,
  tuning: Tuning,
  tonic: number | undefined
): TuningFit {
  const { period, size } = tuning;
  const degrees: { cents: number; index: number }[] = [];
  for (let i = 0; i < size; i++) {
    degrees.push({ cents: mod(tuning.centsForDegree(i), period), index: i });
  }
  degrees.sort((a, b) => a.cents - b.cents);

  // Expected squared distance for a uniformly random pitch: Σ gap³ / 12P.
  let chance = 0;
  for (let i = 0; i < degrees.length; i++) {
    const a = (degrees[i] as { cents: number }).cents;
    const b =
      i + 1 < degrees.length
        ? (degrees[i + 1] as { cents: number }).cents
        : (degrees[0] as { cents: number }).cents + period;
    chance += (b - a) ** 3;
  }
  const chanceRms = Math.sqrt(chance / (12 * period));

  const cost = (shift: number): number => {
    let e = 0;
    for (let k = 0; k < folded.at.length; k++) {
      const d = nearest((folded.at[k] as number) - shift, degrees, period).dist;
      e += d * d * (folded.weight[k] as number);
    }
    return e;
  };

  const equal = isEqual(degrees, period);
  let lo = 0;
  // An equal temperament repeats every step, so one step covers every
  // alignment.
  let hi = equal ? period / size : period;
  if (tonic !== undefined) {
    lo = tonic * 100 - 50;
    hi = tonic * 100 + 50;
  }
  // Coarse search on a 1-cent table of squared distance to the nearest
  // degree; the refinement below uses exact distances.
  const cells = Math.ceil(period);
  const table = new Float64Array(cells + 1);
  for (let i = 0; i <= cells; i++) {
    table[i] = nearest(i, degrees, period).dist ** 2;
  }
  const coarseCost = (shift: number): number => {
    let e = 0;
    for (let k = 0; k < folded.at.length; k++) {
      const x = mod((folded.at[k] as number) - shift, period);
      const i = Math.floor(x);
      const t = x - i;
      const d = (table[i] as number) * (1 - t) + (table[i + 1] as number) * t;
      e += d * (folded.weight[k] as number);
    }
    return e;
  };
  let bestShift = lo;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let shift = lo; shift < hi; shift += 1) {
    const c = coarseCost(shift);
    if (c < bestCost) {
      bestCost = c;
      bestShift = shift;
    }
  }
  // Refine to a tenth of a cent around the coarse optimum.
  const coarse = bestShift;
  bestCost = cost(coarse);
  for (let shift = coarse - 1; shift <= coarse + 1; shift += 0.1) {
    if (tonic !== undefined && (shift < lo || shift > hi)) continue;
    const c = cost(shift);
    if (c < bestCost) {
      bestCost = c;
      bestShift = shift;
    }
  }

  // Report degree 0 at the equivalent alignment nearest C, so an equal
  // temperament's tonic reads as an offset rather than an arbitrary degree.
  let position = mod(bestShift, period);
  if (tonic === undefined && equal) {
    const step = period / size;
    position = mod(position, step);
    if (position > step / 2) position -= step;
  } else if (position > period - 50) position -= period;
  const pc = Math.round(position / 100);
  const offset = position - pc * 100;

  const sum = new Float64Array(size);
  const weight = new Float64Array(size);
  for (let k = 0; k < folded.at.length; k++) {
    const n = nearest((folded.at[k] as number) - bestShift, degrees, period);
    const w = folded.weight[k] as number;
    sum[n.index] = (sum[n.index] as number) + n.dist * w;
    weight[n.index] = (weight[n.index] as number) + w;
  }
  const error = Math.sqrt(bestCost / folded.total);
  const degreeFits: DegreeFit[] = [];
  for (let i = 0; i < size; i++) {
    const w = weight[i] as number;
    degreeFits.push({
      degree: i,
      deviation: w > 0 ? (sum[i] as number) / w : null,
      weight: w / folded.total,
    });
  }
  return {
    tuning,
    error,
    score: chanceRms > 0 ? error / chanceRms : 0,
    tonic: mod(pc, 12),
    offset,
    degrees: degreeFits,
  };
}

function isEqual(
  degrees: readonly { cents: number }[],
  period: number
): boolean {
  const step = period / degrees.length;
  return degrees.every((d, i) => Math.abs(d.cents - i * step) < 1e-6);
}

/**
 * Rank tunings by how well a recording's pitches fit them, best first.
 * For each tuning every alignment of its degrees is tried (or only those
 * near `tonic`), at 0.1-cent resolution, and the one with the smallest
 * weighted RMS distance kept. Ranking is by `score` — that error relative
 * to chance — so 24-EDO does not beat 12-TET on a 12-TET recording just
 * because its steps are smaller. Pass audio with its sample rate, or
 * observations from {@link pitchObservations}.
 * @throws {RangeError} when no tunings are given or no pitched sound is
 * found.
 *
 * @example
 * ```ts
 * import { fitTunings, justIntonation, equalTemperament } from "musictheoryjs";
 * const obs = [261.63, 329.63, 392.0].map((frequency) => ({ time: 0, frequency, weight: 1 }));
 * const ranked = fitTunings(obs, [justIntonation(), equalTemperament(12), equalTemperament(24)]);
 * ranked.map((f) => f.tuning.name); // => ["12-TET", "24-EDO", "Just Intonation (5-limit)"]
 * ranked[0].error; // => ~0.0
 * const just = [261.63, 327.03, 392.44].map((frequency) => ({ time: 0, frequency, weight: 1 }));
 * fitTunings(just, [equalTemperament(12), justIntonation()], { tonic: 0 })[0].tuning.name; // => "Just Intonation (5-limit)"
 * ```
 */
export function fitTunings(
  observations: readonly PitchObservation[],
  tunings: readonly TuningLike[],
  options?: FitTuningOptions
): TuningFit[];
export function fitTunings(
  samples: Samples,
  sampleRate: number,
  tunings: readonly TuningLike[],
  options?: FitTuningOptions
): TuningFit[];
export function fitTunings(
  source: Samples | readonly PitchObservation[],
  a?: number | readonly TuningLike[],
  b?: readonly TuningLike[] | FitTuningOptions,
  c?: FitTuningOptions
): TuningFit[] {
  const isAudio = ArrayBuffer.isView(source);
  const tunings = (isAudio ? b : a) as readonly TuningLike[] | undefined;
  const options = ((isAudio ? c : b) ?? {}) as FitTuningOptions;
  if (!Array.isArray(tunings) || tunings.length === 0) {
    throw new RangeError("fitTunings needs at least one tuning");
  }
  const tonic = options.tonic;
  if (
    tonic !== undefined &&
    !(Number.isInteger(tonic) && tonic >= 0 && tonic < 12)
  ) {
    throw new RangeError(`tonic must be a pitch class 0–11, got ${tonic}`);
  }
  const obs = observationsOf(
    source,
    isAudio ? (a as number) : undefined,
    options
  );
  const resolved = tunings.map((t) => asTuning(t));
  const folds = new Map<number, Folded>();
  const fits = resolved.map((t) => {
    let f = folds.get(t.period);
    if (f === undefined) {
      f = fold(obs, t.period);
      folds.set(t.period, f);
    }
    return fitOne(f, t, tonic);
  });
  return fits.sort(
    (x, y) => x.score - y.score || x.tuning.size - y.tuning.size
  );
}
