/**
 * Shared DSP internals for the audio analysis modules: a reusable spectral
 * peak picker and the harmonic-summation salience function. Not part of the
 * public barrel.
 */

import { fft, nextPow2 } from "./fft.js";
import type { SpectralPeak, SpectralPeakOptions } from "./peaks.js";

/** A reusable picker for frames of one size; avoids per-frame allocation. */
/** Peaks of `samples[start, start + frameSize)`, strongest first. */
export type PeakPicker = (
  samples: Float32Array | Float64Array,
  start?: number
) => SpectralPeak[];

/** Build a peak picker for frames of `frameSize` samples. */
export function peakPicker(
  frameSize: number,
  sampleRate: number,
  options: SpectralPeakOptions = {}
): PeakPicker {
  const padding = options.padding ?? 4;
  const range = options.range ?? 60;
  const fmin = options.minFrequency ?? 20;
  const fmax = Math.min(options.maxFrequency ?? 5000, sampleRate / 2);
  const maxPeaks = options.maxPeaks ?? 100;
  const size = nextPow2(frameSize * padding);
  const window = new Float64Array(frameSize);
  let windowSum = 0;
  for (let i = 0; i < frameSize; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frameSize);
    window[i] = w;
    windowSum += w;
  }
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const half = size >> 1;
  const db = new Float64Array(half);
  const lo = Math.max(1, Math.floor((fmin * size) / sampleRate));
  const hi = Math.min(half - 2, Math.ceil((fmax * size) / sampleRate));
  const binHz = sampleRate / size;
  // Magnitude → sine amplitude: a sine of amplitude A peaks at A·Σw/2.
  const ampScale = 2 / windowSum;

  return (samples, start = 0) => {
    re.fill(0);
    im.fill(0);
    const from = Math.max(0, -start);
    const to = Math.min(frameSize, samples.length - start);
    for (let i = from; i < to; i++) {
      re[i] = (samples[start + i] as number) * (window[i] as number);
    }
    fft(re, im);
    let top = Number.NEGATIVE_INFINITY;
    for (let k = lo - 1; k <= hi + 1; k++) {
      const r = re[k] as number;
      const m = im[k] as number;
      const v = 10 * Math.log10(r * r + m * m + 1e-30);
      db[k] = v;
      if (k >= lo && k <= hi && v > top) top = v;
    }
    const floor = top - range;
    const found: { bin: number; db: number }[] = [];
    for (let k = lo; k <= hi; k++) {
      const v = db[k] as number;
      if (v < floor) continue;
      const a = db[k - 1] as number;
      const b = db[k + 1] as number;
      if (!(v > a && v >= b)) continue;
      // Parabolic interpolation on the dB spectrum.
      const denom = a - 2 * v + b;
      const offset = denom === 0 ? 0 : (0.5 * (a - b)) / denom;
      const peakDb = v - 0.25 * (a - b) * offset;
      found.push({ bin: k + offset, db: peakDb });
    }
    found.sort((x, y) => y.db - x.db);
    // Drop Hann sidelobes: maxima under the sidelobe envelope of a stronger
    // peak (-31.5 dB at 2.5 bins, falling 18 dB per octave of distance).
    const peaks: SpectralPeak[] = [];
    const kept: { bin: number; db: number }[] = [];
    for (const f of found) {
      if (peaks.length >= maxPeaks) break;
      let sidelobe = false;
      for (const k of kept) {
        const d = Math.abs(f.bin - k.bin) / padding;
        if (d < 1.5) {
          sidelobe = true;
          break;
        }
        const envelope = -31.5 - 60 * Math.log10(Math.max(d, 2.5) / 2.5);
        if (f.db < k.db + envelope + 6) {
          sidelobe = true;
          break;
        }
      }
      if (sidelobe) continue;
      const frequency = f.bin * binHz;
      if (frequency < fmin || frequency > fmax) continue;
      kept.push(f);
      peaks.push({ frequency, magnitude: 10 ** (f.db / 20) * ampScale });
    }
    return peaks;
  };
}

/** A log-frequency pitch grid: `bins` steps of `binCents` above `fmin` Hz. */
export interface PitchGrid {
  readonly fmin: number;
  readonly bins: number;
  readonly binCents: number;
}

/** Build a grid from a frequency range and resolution in cents. */
export function pitchGrid(
  fmin: number,
  fmax: number,
  binCents: number
): PitchGrid {
  if (!(fmin > 0) || !(fmax > fmin)) {
    throw new RangeError(
      `frequency range must satisfy 0 < min < max, got ${fmin}–${fmax}`
    );
  }
  if (!(binCents > 0)) {
    throw new RangeError(`bin size must be positive, got ${binCents}`);
  }
  const bins = Math.floor((1200 * Math.log2(fmax / fmin)) / binCents) + 1;
  return { fmin, bins, binCents };
}

/** Frequency at a (fractional) grid bin. */
export function binFrequency(grid: PitchGrid, bin: number): number {
  return grid.fmin * 2 ** ((bin * grid.binCents) / 1200);
}

/** Harmonic-summation parameters. */
export interface SalienceParams {
  /** Harmonics summed per candidate. */
  readonly harmonics: number;
  /** Weight decay per harmonic (weight of harmonic h is alpha^(h-1)). */
  readonly alpha: number;
  /** Peak magnitude compression exponent. */
  readonly beta: number;
}

/**
 * Harmonic-summation salience (Salamon & Gómez 2012): every peak votes for
 * each f0 it could be the h-th harmonic of, spread over ±1 semitone with a
 * cos² kernel and weighted alpha^(h-1). Writes into `out` (length
 * `grid.bins`), which is cleared first.
 */
export function harmonicSalience(
  peaks: readonly SpectralPeak[],
  grid: PitchGrid,
  params: SalienceParams,
  out: Float64Array
): void {
  out.fill(0);
  const perSemitone = 100 / grid.binCents;
  const scale = 1200 / grid.binCents;
  const { bins } = grid;
  const kernelScale = KERNEL_STEPS / perSemitone;
  for (const p of peaks) {
    const weight = params.beta === 1 ? p.magnitude : p.magnitude ** params.beta;
    let hw = weight;
    const base = scale * Math.log2(p.frequency / grid.fmin);
    for (let h = 1; h <= params.harmonics; h++, hw *= params.alpha) {
      const c = base - scale * (LOG2[h] ?? Math.log2(h));
      if (c < -perSemitone) break;
      if (c > bins - 1 + perSemitone) continue;
      const from = Math.max(0, Math.ceil(c - perSemitone));
      const to = Math.min(bins - 1, Math.floor(c + perSemitone));
      for (let b = from; b <= to; b++) {
        const k = Math.round(Math.abs(b - c) * kernelScale);
        out[b] = (out[b] as number) + (KERNEL[k] as number) * hw;
      }
    }
  }
}

/** cos² over [0, 1] semitone of distance, sampled finely. */
const KERNEL_STEPS = 256;
const KERNEL = Float64Array.from({ length: KERNEL_STEPS + 1 }, (_, i) => {
  const g = Math.cos((i / KERNEL_STEPS) * (Math.PI / 2));
  return g * g;
});
const LOG2 = Float64Array.from({ length: 64 }, (_, i) => Math.log2(i));

/** A local maximum of a salience curve, position interpolated. */
export interface SaliencePeak {
  /** Fractional bin. */
  readonly bin: number;
  readonly value: number;
}

/** Local maxima of `curve` at or above `floor`, strongest first. */
export function curvePeaks(
  curve: Float64Array,
  floor: number,
  max: number
): SaliencePeak[] {
  const out: SaliencePeak[] = [];
  for (let b = 1; b < curve.length - 1; b++) {
    const v = curve[b] as number;
    if (v < floor || v <= 0) continue;
    const a = curve[b - 1] as number;
    const c = curve[b + 1] as number;
    if (!(v > a && v >= c)) continue;
    const denom = a - 2 * v + c;
    const offset = denom === 0 ? 0 : (0.5 * (a - c)) / denom;
    out.push({ bin: b + offset, value: v - 0.25 * (a - c) * offset });
  }
  out.sort((x, y) => y.value - x.value);
  if (out.length > max) out.length = max;
  return out;
}

/**
 * Refine a candidate f0 from the spectral peaks it explains: the
 * magnitude-weighted mean of `peak / h` over harmonics found within
 * `tolerance` cents. Returns the candidate unchanged (weight 0) when none
 * match. With `residual` (per-peak magnitude not yet explained by other
 * notes), `own` sums only that residual; with `skipEvery = k`, harmonics
 * that are multiples of k count toward `weight` but not `own`.
 */
export function refineF0(
  f0: number,
  peaks: readonly SpectralPeak[],
  harmonics: number,
  tolerance: number,
  residual?: Float64Array,
  skipEvery = 0
): {
  frequency: number;
  weight: number;
  own: number;
  fundamental: number;
  strongest: number;
} {
  let sum = 0;
  let weight = 0;
  let own = 0;
  let fundamental = 0;
  let strongest = 0;
  const ratioTol = 2 ** (tolerance / 1200);
  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i] as SpectralPeak;
    const h = Math.round(p.frequency / f0);
    if (h < 1 || h > harmonics) continue;
    const r = p.frequency / (h * f0);
    if (r > ratioTol || r < 1 / ratioTol) continue;
    const w = p.magnitude / h;
    sum += (p.frequency / h) * w;
    weight += w;
    const left = residual === undefined ? p.magnitude : (residual[i] as number);
    if (h === 1) fundamental = Math.max(fundamental, left);
    strongest = Math.max(strongest, p.magnitude);
    if (skipEvery > 1 && h % skipEvery === 0) continue;
    own += residual === undefined ? w : (residual[i] as number) / h;
  }
  return {
    frequency: weight === 0 ? f0 : sum / weight,
    weight,
    own,
    fundamental,
    strongest,
  };
}

/**
 * Remove a detected note's share from `residual` (per-peak unexplained
 * magnitude). Each harmonic's share is capped by the mean of it and its
 * neighbouring harmonics (spectral smoothness, after Klapuri 2006), so a
 * partial shared with another note — G4 is the third harmonic of C3 —
 * keeps the excess for that note.
 */
export function subtractHarmonics(
  f0: number,
  peaks: readonly SpectralPeak[],
  harmonics: number,
  tolerance: number,
  residual: Float64Array
): void {
  const ratioTol = 2 ** (tolerance / 1200);
  const index = new Int32Array(harmonics + 2).fill(-1);
  const amp = new Float64Array(harmonics + 2);
  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i] as SpectralPeak;
    const h = Math.round(p.frequency / f0);
    if (h < 1 || h > harmonics) continue;
    const r = p.frequency / (h * f0);
    if (r > ratioTol || r < 1 / ratioTol) continue;
    const prev = index[h] as number;
    if (prev === -1 || (residual[i] as number) > (amp[h] as number)) {
      index[h] = i;
      amp[h] = residual[i] as number;
    }
  }
  for (let h = 1; h <= harmonics; h++) {
    const i = index[h] as number;
    if (i === -1) continue;
    const a = amp[h] as number;
    let sum = a;
    let n = 1;
    if (h > 1) {
      sum += amp[h - 1] as number;
      n++;
    }
    if (h < harmonics) {
      sum += amp[h + 1] as number;
      n++;
    }
    const share = Math.min(a, sum / n);
    residual[i] = Math.max(0, (residual[i] as number) - share);
  }
}

/** RMS level of `samples[start, start + length)`, zero outside the buffer. */
export function frameRms(
  samples: Float32Array | Float64Array,
  start: number,
  length: number
): number {
  const from = Math.max(0, start);
  const to = Math.min(samples.length, start + length);
  let sum = 0;
  for (let i = from; i < to; i++) {
    const s = samples[i] as number;
    sum += s * s;
  }
  return Math.sqrt(sum / length);
}

/**
 * Where a recording has sound: the first and last 20 ms windows whose RMS
 * reaches `floor` (default 1/100, -40 dB) of the loudest window, in seconds.
 * `null` for silence. Analyses that walk a beat grid use it to cover the
 * whole of the music, including chords that ring past the last attack.
 */
export function soundRange(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  floor = 0.01
): { start: number; end: number } | null {
  const size = Math.max(1, Math.round(sampleRate * 0.02));
  const count = Math.ceil(samples.length / size);
  const levels = new Float64Array(count);
  let loudest = 0;
  for (let w = 0; w < count; w++) {
    const level = frameRms(samples, w * size, size);
    levels[w] = level;
    if (level > loudest) loudest = level;
  }
  if (!(loudest > 0)) return null;
  const threshold = loudest * floor;
  let first = 0;
  while (first < count && (levels[first] as number) < threshold) first++;
  let last = count - 1;
  while (last > first && (levels[last] as number) < threshold) last--;
  return {
    start: (first * size) / sampleRate,
    end: Math.min(samples.length, (last + 1) * size) / sampleRate,
  };
}

/**
 * `beats` extended one period at a time to cover `sound`: backward while a
 * beat still lands at or after the sound starts (within a quarter period),
 * forward while a whole beat span fits before the sound ends. `added` counts
 * the beats put in front, so bar phases can be shifted to match.
 */
export function extendBeats(
  beats: readonly number[],
  period: number,
  sound: { start: number; end: number } | null
): { beats: number[]; added: number } {
  if (!sound || beats.length === 0 || !(period > 0)) {
    return { beats: [...beats], added: 0 };
  }
  const before: number[] = [];
  let t = (beats[0] as number) - period;
  while (t >= sound.start - period / 4) {
    before.push(Math.max(0, t));
    t -= period;
  }
  before.reverse();
  const after: number[] = [];
  t = (beats[beats.length - 1] as number) + period;
  while (t + period <= sound.end + period / 4) {
    after.push(t);
    t += period;
  }
  return { beats: [...before, ...beats, ...after], added: before.length };
}

/** Check a sample rate argument. */
export function checkSampleRate(sampleRate: number): void {
  if (!(sampleRate > 0) || !Number.isFinite(sampleRate)) {
    throw new RangeError(`sample rate must be positive, got ${sampleRate}`);
  }
}

/** A run of frames assigned one rounded pitch. */
interface Run {
  group: number;
  midi: number;
  from: number;
  to: number; // exclusive
}

/**
 * Turn a per-frame pitch track into notes: frames sharing a group (a contour
 * or voice) and a rounded MIDI number form runs; runs shorter than
 * `minFrames` inside a group are absorbed by their longer neighbour (so
 * vibrato across a semitone boundary does not split a note), and runs still
 * shorter are dropped. Returns frame ranges with their MIDI number.
 */
export function segmentRuns(
  midi: readonly (number | null)[],
  group: readonly number[],
  minFrames: number
): { midi: number; from: number; to: number }[] {
  const runs: Run[] = [];
  let open: Run | null = null;
  for (let i = 0; i < midi.length; i++) {
    const m = midi[i] as number | null;
    const g = group[i] as number;
    if (
      open !== null &&
      (m === null || m !== open.midi || g !== open.group || open.to !== i)
    ) {
      runs.push(open);
      open = null;
    }
    if (m === null) continue;
    if (open === null) open = { group: g, midi: m, from: i, to: i + 1 };
    else open.to = i + 1;
  }
  if (open !== null) runs.push(open);

  const len = (r: Run) => r.to - r.from;
  const touching = (a: Run, b: Run) => a.group === b.group && a.to === b.from;
  // Absorb short runs into an adjacent run of the same group.
  for (;;) {
    let shortest = -1;
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i] as Run;
      if (len(r) >= minFrames) continue;
      const prev = runs[i - 1];
      const next = runs[i + 1];
      const hasNeighbour =
        (prev !== undefined && touching(prev, r)) ||
        (next !== undefined && touching(r, next));
      if (!hasNeighbour) continue;
      if (shortest === -1 || len(r) < len(runs[shortest] as Run)) shortest = i;
    }
    if (shortest === -1) break;
    const r = runs[shortest] as Run;
    const prev = runs[shortest - 1];
    const next = runs[shortest + 1];
    const usePrev =
      prev !== undefined &&
      touching(prev, r) &&
      (next === undefined || !touching(r, next) || len(prev) >= len(next));
    if (usePrev) {
      (prev as Run).to = r.to;
      runs.splice(shortest, 1);
      const after = runs[shortest];
      if (
        after !== undefined &&
        touching(prev as Run, after) &&
        after.midi === (prev as Run).midi
      ) {
        (prev as Run).to = after.to;
        runs.splice(shortest, 1);
      }
    } else {
      const n = next as Run;
      n.from = r.from;
      runs.splice(shortest, 1);
      const before = runs[shortest - 1];
      if (
        before !== undefined &&
        touching(before, n) &&
        before.midi === n.midi
      ) {
        before.to = n.to;
        runs.splice(shortest, 1);
      }
    }
  }
  return runs
    .filter((r) => len(r) >= minFrames)
    .map((r) => ({ midi: r.midi, from: r.from, to: r.to }));
}

/**
 * Joint f0 estimation for one frame: salience peaks are taken strongest
 * first, refined, and accepted only if enough of their harmonic evidence is
 * still unexplained by the notes already accepted. A candidate an integer
 * ratio below an accepted note must also show harmonics that note cannot
 * supply, or it is a sub-harmonic ghost.
 */
export function estimateF0s(
  peaks: readonly SpectralPeak[],
  salience: Float64Array,
  grid: PitchGrid,
  floor: number,
  maxPitches: number,
  harmonics = 12,
  tolerance = 25,
  minOwn = 0.25
): { frequency: number; weight: number; salience: number }[] {
  const residual = Float64Array.from(peaks, (p) => p.magnitude);
  const found: { frequency: number; weight: number; salience: number }[] = [];
  const ratioTol = tolerance / 1200;
  for (const p of curvePeaks(salience, floor, maxPitches * 3)) {
    if (found.length >= maxPitches) break;
    const approx = binFrequency(grid, p.bin);
    let skip = 0;
    for (const f of found) {
      const k = Math.round(f.frequency / approx);
      if (
        k >= 2 &&
        Math.abs(Math.log2(f.frequency / (k * approx))) < ratioTol
      ) {
        skip = k;
        break;
      }
      if (Math.abs(Math.log2(f.frequency / approx)) < ratioTol) {
        skip = -1;
        break;
      }
    }
    if (skip === -1) continue;
    const r = refineF0(approx, peaks, harmonics, tolerance, residual, skip);
    if (r.weight === 0 || r.own < minOwn * r.weight) continue;
    // A note with no energy left at its fundamental is taken to be the
    // common sub-harmonic of others (C3 under C4 + G4), not a note.
    if (r.fundamental < 0.1 * r.strongest) continue;
    if (
      found.some(
        (f) => Math.abs(Math.log2(f.frequency / r.frequency)) < ratioTol
      )
    ) {
      continue;
    }
    found.push({ frequency: r.frequency, weight: r.weight, salience: p.value });
    subtractHarmonics(r.frequency, peaks, harmonics, tolerance, residual);
  }
  return found;
}
