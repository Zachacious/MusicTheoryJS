/**
 * Tempo estimation, beat tracking, downbeats, and a meter guess.
 *
 * Everything starts from an onset-strength envelope: log-compressed spectral
 * flux sampled at a fixed frame rate. Tempo comes from its autocorrelation,
 * scored by a comb over the first four multiples of each candidate period and
 * weighted by a log-Gaussian prior around 120 BPM. Beats come from the
 * dynamic-programming tracker of Ellis (2007): every frame is scored by its
 * onset strength plus the best-scoring predecessor about one period back,
 * penalising deviation from the period, and the best path is read back from
 * the end. Bar grouping and downbeats come from the periodicity of the
 * accents on the tracked beats.
 */

import { nextPow2 } from "./fft.js";
import { extendBeats, soundRange } from "./internal.js";
import { stft } from "./stft.js";

/** Options shared by the beat functions for the onset envelope. */
export interface OnsetStrengthOptions {
  /**
   * STFT frame size in samples (power of two). Default: the power of two
   * nearest 46 ms at the sample rate (1024 at 22050 Hz, 2048 at 44100 Hz).
   */
  readonly frameSize?: number;
  /** Hop between frames in samples. Default `frameSize / 4`. */
  readonly hop?: number;
}

/** An onset-strength envelope: one value per frame, frame `t` at `t / frameRate` seconds. */
export interface OnsetEnvelope {
  readonly values: Float64Array;
  /** Frames per second (`sampleRate / hop`). */
  readonly frameRate: number;
}

/** Options for {@link detectTempo}. */
export interface TempoOptions extends OnsetStrengthOptions {
  /** Slowest tempo considered, in BPM. Default 30. */
  readonly minBpm?: number;
  /** Fastest tempo considered, in BPM. Default 300. */
  readonly maxBpm?: number;
  /** Centre of the tempo prior in BPM. Default 120. */
  readonly preferredBpm?: number;
  /** Width of the tempo prior in octaves (standard deviation). Default 1. */
  readonly priorWidth?: number;
}

/** One tempo hypothesis. */
export interface TempoCandidate {
  readonly bpm: number;
  /** Share of the prior-weighted periodicity among the reported candidates, in [0, 1]. */
  readonly confidence: number;
}

/** The result of {@link detectTempo}. */
export interface TempoEstimate {
  /** The best tempo in BPM (beats of the tracked pulse per minute). */
  readonly bpm: number;
  readonly confidence: number;
  /**
   * Up to five candidates, best first. Half- and double-time readings of
   * the winner usually appear here, so a caller can override an octave
   * error with context the signal lacks.
   */
  readonly candidates: readonly TempoCandidate[];
}

/** A meter guess from the accent pattern on the beats. */
export interface MeterGuess {
  /** Tracked beats per bar. Duple simple meters report 4, duple compound 2. */
  readonly beatsPerBar: 2 | 3 | 4;
  /** Pulses per beat: 2 for simple meters, 3 for compound. */
  readonly subdivision: 2 | 3;
  /** `"4/4"`, `"3/4"`, `"6/8"`, `"9/8"` (or `"2/4"`, `"12/8"` when forced). */
  readonly timeSignature: string;
  /** How clearly the accents favour this grouping, in [0, 1]. */
  readonly confidence: number;
}

/** Options for {@link trackBeats}. */
export interface BeatTrackOptions extends TempoOptions {
  /** Skip tempo estimation and track at this tempo (BPM). */
  readonly bpm?: number;
  /**
   * How strongly beat spacing is held to the tempo period; lower values
   * follow tempo drift more freely. Default 100.
   */
  readonly tightness?: number;
  /** Skip the meter guess and group beats into bars of this many. */
  readonly beatsPerBar?: 2 | 3 | 4;
}

/** The result of {@link trackBeats}. */
export interface BeatTrack {
  /** Mean tempo of the tracked beats in BPM (from a least-squares fit). */
  readonly bpm: number;
  /** Beat times in seconds, ascending. */
  readonly beats: readonly number[];
  /** The beats that start a bar, in seconds. */
  readonly downbeats: readonly number[];
  readonly meter: MeterGuess;
  /** The tempo estimate the tracker started from. */
  readonly tempo: TempoEstimate;
}

interface Envelopes {
  readonly full: Float64Array;
  /** Flux below ~200 Hz: kick drums and bass entries mark downbeats. */
  readonly low: Float64Array;
  readonly frameRate: number;
}

function checkSignal(
  samples: Float32Array | Float64Array,
  sampleRate: number
): void {
  if (!(samples instanceof Float32Array || samples instanceof Float64Array)) {
    throw new TypeError("samples must be a Float32Array or Float64Array");
  }
  if (!(sampleRate > 0) || !Number.isFinite(sampleRate)) {
    throw new RangeError(
      `sampleRate must be a positive number, got ${sampleRate}`
    );
  }
}

function envelopes(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: OnsetStrengthOptions
): Envelopes {
  checkSignal(samples, sampleRate);
  const frameSize =
    options.frameSize ?? nextPow2(Math.round(sampleRate * 0.0464 * 0.75));
  const spec = stft(samples, sampleRate, {
    frameSize,
    ...(options.hop === undefined ? {} : { hop: options.hop }),
  });
  const { frames, bins, hop } = spec;
  const lowBins = Math.max(
    2,
    Math.min(bins, Math.ceil((200 * spec.frameSize) / sampleRate))
  );
  // Magnitudes scaled so a full-scale sine reads 1, then log-compressed.
  const scale = 4 / spec.frameSize;
  const prev = new Float64Array(bins);
  const cur = new Float64Array(bins);
  const full = new Float64Array(frames);
  const low = new Float64Array(frames);
  for (let t = 0; t < frames; t++) {
    const row = t * bins;
    let sum = 0;
    let sumLow = 0;
    for (let k = 0; k < bins; k++) {
      const m = Math.hypot(
        spec.re[row + k] as number,
        spec.im[row + k] as number
      );
      const l = Math.log1p(100 * m * scale);
      cur[k] = l;
      // Frame 0 compares against silence (prev starts at zero), so an attack
      // at the very start of a recording counts as an onset.
      const d = l - (prev[k] as number);
      if (d > 0) {
        sum += d;
        if (k < lowBins) sumLow += d;
      }
    }
    full[t] = sum / bins;
    low[t] = sumLow / lowBins;
    prev.set(cur);
  }
  return { full, low, frameRate: sampleRate / hop };
}

/**
 * The onset-strength envelope of a signal: positive log-magnitude spectral
 * flux per STFT frame (centred frames, so frame `t` sits at `t / frameRate`
 * seconds). The input to tempo estimation and beat tracking, exposed for
 * callers building their own rhythm analysis.
 *
 * @throws TypeError when `samples` is not a typed array; RangeError for a
 *   bad sample rate or frame size.
 *
 * @example
 * ```ts
 * import { onsetStrength } from "musictheoryjs";
 * const sr = 11025;
 * const clicks = new Float64Array(sr);
 * for (let i = 0; i < 40; i++) clicks[5512 + i] = Math.sin(i);
 * const env = onsetStrength(clicks, sr);
 * env.frameRate; // => 86.1328125
 * const peak = env.values.indexOf(Math.max(...env.values));
 * Math.abs(peak / env.frameRate - 0.5) < 0.03; // => true
 * ```
 */
export function onsetStrength(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: OnsetStrengthOptions = {}
): OnsetEnvelope {
  const env = envelopes(samples, sampleRate, options);
  return { values: env.full, frameRate: env.frameRate };
}

/** Normalised autocorrelation of the mean-removed envelope, lags 0..maxLag. */
function autocorrelation(values: Float64Array, maxLag: number): Float64Array {
  const n = values.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += values[i] as number;
  mean /= n || 1;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = (values[i] as number) - mean;
  const lags = Math.min(maxLag, n - 1);
  const r = new Float64Array(Math.max(lags + 1, 1));
  for (let l = 0; l <= lags; l++) {
    let s = 0;
    for (let i = l; i < n; i++) s += (x[i] as number) * (x[i - l] as number);
    r[l] = s;
  }
  const r0 = r[0] as number;
  if (r0 > 0) for (let l = 0; l <= lags; l++) r[l] = (r[l] as number) / r0;
  return r;
}

/** Linear interpolation into `r` at a fractional lag (0 beyond the end). */
function at(r: Float64Array, lag: number): number {
  const i = Math.floor(lag);
  if (i < 0 || i + 1 >= r.length) return 0;
  const f = lag - i;
  return (r[i] as number) * (1 - f) + (r[i + 1] as number) * f;
}

function tempoFromEnvelope(
  values: Float64Array,
  frameRate: number,
  options: TempoOptions
): TempoEstimate {
  const minBpm = options.minBpm ?? 30;
  const maxBpm = options.maxBpm ?? 300;
  if (!(minBpm > 0) || !(maxBpm > minBpm)) {
    throw new RangeError(
      `need 0 < minBpm < maxBpm, got ${minBpm} and ${maxBpm}`
    );
  }
  const preferred = options.preferredBpm ?? 120;
  const width = options.priorWidth ?? 1;
  if (!(preferred > 0) || !(width > 0)) {
    throw new RangeError("preferredBpm and priorWidth must be positive");
  }
  const combs = 4;
  const maxLag = Math.ceil(((frameRate * 60) / minBpm) * combs) + 2;
  const r = autocorrelation(values, maxLag);
  const usable = r.length - 2;

  // Prior-weighted comb score on a 0.1-BPM grid.
  const step = 0.1;
  const count = Math.floor((maxBpm - minBpm) / step) + 1;
  const score = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const bpm = minBpm + i * step;
    const lag = (frameRate * 60) / bpm;
    if (lag > usable) continue;
    let s = 0;
    let used = 0;
    for (let k = 1; k <= combs; k++) {
      if (k * lag > usable) break;
      s += at(r, k * lag);
      used++;
    }
    s /= used || 1;
    const octaves = Math.log2(bpm / preferred) / width;
    score[i] = Math.max(0, s) * Math.exp(-0.5 * octaves * octaves);
  }

  // Local maxima, refined by parabolic interpolation, merged within 2%.
  const peaks: { bpm: number; value: number }[] = [];
  for (let i = 0; i < count; i++) {
    const v = score[i] as number;
    if (v <= 0) continue;
    const left = i > 0 ? (score[i - 1] as number) : 0;
    const right = i < count - 1 ? (score[i + 1] as number) : 0;
    if (v < left || v <= right) continue;
    const denom = left - 2 * v + right;
    const offset = denom < 0 ? (0.5 * (left - right)) / denom : 0;
    peaks.push({ bpm: minBpm + (i + offset) * step, value: v });
  }
  peaks.sort((a, b) => b.value - a.value);
  const kept: { bpm: number; value: number }[] = [];
  for (const p of peaks) {
    if (kept.every((q) => Math.abs(q.bpm / p.bpm - 1) > 0.02)) kept.push(p);
    if (kept.length === 5) break;
  }
  if (kept.length === 0) {
    return {
      bpm: preferred,
      confidence: 0,
      candidates: [{ bpm: preferred, confidence: 0 }],
    };
  }
  const total = kept.reduce((s, p) => s + p.value, 0);
  const candidates = kept.map((p) => ({
    bpm: p.bpm,
    confidence: p.value / total,
  }));
  const best = candidates[0] as TempoCandidate;
  return { bpm: best.bpm, confidence: best.confidence, candidates };
}

/**
 * Estimate the tempo of a signal in BPM, with ranked candidates.
 *
 * The onset envelope's autocorrelation is read at the first four multiples
 * of each candidate period (0.1-BPM grid between `minBpm` and `maxBpm`),
 * and the comb score is weighted by a log-Gaussian prior centred on
 * `preferredBpm`. A pulse also repeats at twice its period, so half time
 * scores as well as the true tempo before the prior; the prior decides,
 * and the other octave stays in `candidates`.
 *
 * @throws TypeError when `samples` is not a typed array; RangeError for a
 *   bad sample rate or tempo range.
 *
 * @example
 * ```ts
 * import { detectTempo } from "musictheoryjs";
 * const sr = 8000;
 * const audio = new Float64Array(sr * 6);
 * for (let beat = 0; beat < 12; beat++) {
 *   const at = Math.round(beat * 0.5 * sr);
 *   for (let i = 0; i < 40; i++) audio[at + i] = Math.sin(i);
 * }
 * Math.round(detectTempo(audio, sr).bpm); // => 120
 * ```
 */
export function detectTempo(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: TempoOptions = {}
): TempoEstimate {
  const env = envelopes(samples, sampleRate, options);
  return tempoFromEnvelope(env.full, env.frameRate, options);
}

/** Normalise by standard deviation and smooth with a Gaussian of σ = period/32. */
function localScore(values: Float64Array, period: number): Float64Array {
  const n = values.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += values[i] as number;
  mean /= n || 1;
  let v = 0;
  for (let i = 0; i < n; i++) v += ((values[i] as number) - mean) ** 2;
  const std = Math.sqrt(v / Math.max(1, n - 1)) || 1;
  const half = Math.max(1, Math.round(period));
  const kernel = new Float64Array(2 * half + 1);
  for (let j = -half; j <= half; j++) {
    const z = (j * 32) / period;
    kernel[j + half] = Math.exp(-0.5 * z * z);
  }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const from = Math.max(0, i - half);
    const to = Math.min(n - 1, i + half);
    for (let j = from; j <= to; j++) {
      s += ((values[j] as number) / std) * (kernel[j - i + half] as number);
    }
    out[i] = s;
  }
  return out;
}

/** Ellis (2007) dynamic-programming beat tracker; returns beat frames. */
function trackFrames(
  values: Float64Array,
  period: number,
  tightness: number
): number[] {
  const n = values.length;
  if (n === 0) return [];
  const local = localScore(values, period);
  const cum = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  const lo = Math.max(1, Math.round(period / 2));
  const hi = Math.max(lo + 1, Math.round(2 * period));
  // Before the first onset nothing should chain: a beat can only start
  // a path once the local score has risen.
  let maxLocal = 0;
  for (let i = 0; i < n; i++) maxLocal = Math.max(maxLocal, local[i] as number);
  let started = false;
  for (let t = 0; t < n; t++) {
    let best = Number.NEGATIVE_INFINITY;
    let arg = -1;
    for (let tau = t - hi; tau <= t - lo; tau++) {
      if (tau < 0) continue;
      const d = Math.log((t - tau) / period);
      const s = (cum[tau] as number) - tightness * d * d;
      if (s > best) {
        best = s;
        arg = tau;
      }
    }
    const l = local[t] as number;
    if (!started && l > 0.01 * maxLocal) started = true;
    // A link that costs more than it brings starts a fresh path instead.
    if (started && arg >= 0 && best > 0) {
      cum[t] = l + best;
      back[t] = arg;
    } else {
      cum[t] = l;
    }
  }

  // The last beat: the latest local maximum of the cumulative score that
  // reaches half the median of all its local maxima.
  const maxima: number[] = [];
  for (let t = 1; t < n - 1; t++) {
    const c = cum[t] as number;
    if (c > (cum[t - 1] as number) && c >= (cum[t + 1] as number)) {
      maxima.push(t);
    }
  }
  if (maxima.length === 0) return [];
  const sorted = maxima.map((t) => cum[t] as number).sort((a, b) => a - b);
  const med = sorted[sorted.length >> 1] as number;
  let last = maxima[maxima.length - 1] as number;
  for (let i = maxima.length - 1; i >= 0; i--) {
    const t = maxima[i] as number;
    if ((cum[t] as number) >= 0.5 * med) {
      last = t;
      break;
    }
  }
  const frames: number[] = [];
  for (let t = last; t >= 0; t = back[t] as number) frames.push(t);
  frames.reverse();

  // Trim weak beats at either end (silence before or after the music).
  let rms = 0;
  for (const t of frames) rms += (local[t] as number) ** 2;
  rms = Math.sqrt(rms / frames.length);
  const floor = 0.5 * rms;
  let a = 0;
  let b = frames.length;
  while (a < b && (local[frames[a] as number] as number) < floor) a++;
  while (b > a && (local[frames[b - 1] as number] as number) < floor) b--;
  return frames.slice(a, b);
}

/** Peak of `values` within ±radius frames of `t`. */
function peakNear(values: Float64Array, t: number, radius: number): number {
  let m = 0;
  const from = Math.max(0, t - radius);
  const to = Math.min(values.length - 1, t + radius);
  for (let i = from; i <= to; i++) m = Math.max(m, values[i] as number);
  return m;
}

/** Correlation of a sequence with itself shifted by `lag` (mean removed). */
function seqCorrelation(a: readonly number[], lag: number): number {
  const n = a.length;
  if (n <= lag + 1) return 0;
  const mean = a.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) den += ((a[i] as number) - mean) ** 2;
  for (let i = lag; i < n; i++) {
    num += ((a[i] as number) - mean) * ((a[i - lag] as number) - mean);
  }
  return den > 0 ? ((num / (n - lag)) * n) / den : 0;
}

const SIGNATURES: Record<string, string> = {
  "2/2": "2/4",
  "3/2": "3/4",
  "4/2": "4/4",
  "2/3": "6/8",
  "3/3": "9/8",
  "4/3": "12/8",
};

function guessMeter(
  env: Envelopes,
  beatFrames: readonly number[],
  period: number,
  forced: 2 | 3 | 4 | undefined
): { meter: MeterGuess; phase: number } {
  // Subdivision: is the space between beats split in two or in three?
  const r = autocorrelation(env.full, Math.ceil(period) + 2);
  const half = at(r, period / 2);
  const third = (at(r, period / 3) + at(r, (2 * period) / 3)) / 2;
  const subdivision: 2 | 3 = third > half && third > 0.05 ? 3 : 2;

  // Accent of each beat: full-band and low-band onset peaks, each relative
  // to its own mean so neither dominates.
  const radius = Math.max(1, Math.round(period / 8));
  const fullAcc = beatFrames.map((t) => peakNear(env.full, t, radius));
  const lowAcc = beatFrames.map((t) => peakNear(env.low, t, radius));
  const meanOf = (a: readonly number[]): number =>
    a.reduce((s, v) => s + v, 0) / (a.length || 1);
  const mf = meanOf(fullAcc) || 1;
  const ml = meanOf(lowAcc);
  const accents = fullAcc.map(
    (f, i) => f / mf + (ml > 0 ? (lowAcc[i] as number) / ml : 0)
  );

  let beatsPerBar: 2 | 3 | 4;
  let confidence: number;
  if (forced !== undefined) {
    beatsPerBar = forced;
    confidence = 1;
  } else {
    const c2 = seqCorrelation(accents, 2);
    const c3 = seqCorrelation(accents, 3);
    const c4 = seqCorrelation(accents, 4);
    const duple = Math.max(c2, c4);
    if (c3 > duple && c3 > 0) {
      beatsPerBar = 3;
      confidence = Math.min(1, c3 - Math.max(0, duple));
    } else {
      // Accents alone cannot tell 2/4 from 4/4 (or 6/8 from 12/8); report
      // the more common grouping of each.
      beatsPerBar = subdivision === 3 ? 2 : 4;
      confidence = Math.min(1, Math.max(0, duple - Math.max(0, c3)));
    }
  }

  // Downbeat phase: the bar position whose beats are accented most.
  let phase = 0;
  let bestMean = Number.NEGATIVE_INFINITY;
  for (let p = 0; p < beatsPerBar; p++) {
    let s = 0;
    let c = 0;
    for (let i = p; i < accents.length; i += beatsPerBar) {
      s += accents[i] as number;
      c++;
    }
    const m = c > 0 ? s / c : 0;
    if (m > bestMean) {
      bestMean = m;
      phase = p;
    }
  }
  return {
    meter: {
      beatsPerBar,
      subdivision,
      timeSignature: SIGNATURES[`${beatsPerBar}/${subdivision}`] as string,
      confidence,
    },
    phase,
  };
}

/**
 * Track the beats of a signal: tempo, beat times in seconds, downbeats, and
 * a meter guess.
 *
 * Beats follow Ellis (2007) dynamic programming at the estimated tempo
 * (or `options.bpm`), so moderate tempo drift is followed. The meter guess
 * reads the subdivision from the onset autocorrelation at a half and a
 * third of the beat period, and the bar length from the periodicity of
 * accents (full-band plus low-band onset strength) on the beats; the
 * downbeat is the most accented bar position.
 *
 * @throws TypeError when `samples` is not a typed array; RangeError for a
 *   bad sample rate, tempo, or tightness.
 *
 * @example
 * ```ts
 * import { trackBeats } from "musictheoryjs";
 * const sr = 8000;
 * const audio = new Float64Array(sr * 8);
 * for (let beat = 0; beat < 15; beat++) {
 *   const at = Math.round((0.25 + beat * 0.5) * sr);
 *   const gain = beat % 4 === 0 ? 1 : 0.4;
 *   for (let i = 0; i < 40; i++) audio[at + i] = gain * Math.sin(i);
 * }
 * const track = trackBeats(audio, sr);
 * Math.round(track.bpm); // => 120
 * track.beats.length; // => 15
 * Math.abs(track.beats[1] - 0.75) < 0.03; // => true
 * track.meter.timeSignature; // => "4/4"
 * Math.abs(track.downbeats[1] - 2.25) < 0.03; // => true
 * ```
 */
export function trackBeats(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: BeatTrackOptions = {}
): BeatTrack {
  const env = envelopes(samples, sampleRate, options);
  const tempo =
    options.bpm === undefined
      ? tempoFromEnvelope(env.full, env.frameRate, options)
      : null;
  if (options.bpm !== undefined && !(options.bpm > 0)) {
    throw new RangeError(`bpm must be positive, got ${options.bpm}`);
  }
  const tightness = options.tightness ?? 100;
  if (!(tightness > 0)) {
    throw new RangeError(`tightness must be positive, got ${tightness}`);
  }
  const forced = options.beatsPerBar;
  if (forced !== undefined && forced !== 2 && forced !== 3 && forced !== 4) {
    throw new RangeError(`beatsPerBar must be 2, 3, or 4, got ${forced}`);
  }
  const bpm0 = options.bpm ?? (tempo as TempoEstimate).bpm;
  const estimate: TempoEstimate = tempo ?? {
    bpm: bpm0,
    confidence: 1,
    candidates: [{ bpm: bpm0, confidence: 1 }],
  };
  const period = (env.frameRate * 60) / bpm0;
  const frames = trackFrames(env.full, period, tightness);
  const beats = frames.map((t) => t / env.frameRate);

  // Mean tempo: least-squares slope of beat time against beat index.
  let bpm = bpm0;
  if (beats.length >= 2) {
    const n = beats.length;
    const mx = (n - 1) / 2;
    const my = beats.reduce((s, v) => s + v, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (i - mx) * ((beats[i] as number) - my);
      den += (i - mx) ** 2;
    }
    if (num > 0) bpm = (60 * den) / num;
  }

  const { meter, phase } = guessMeter(env, frames, period, forced);

  // The tracker only places beats it has onsets for; a chord ringing before
  // the first tracked beat or after the last one still has beats. Extend the
  // grid at the tracked tempo across the whole stretch that has sound.
  const grid = extendBeats(beats, 60 / bpm, soundRange(samples, sampleRate));
  const first =
    (((phase + grid.added) % meter.beatsPerBar) + meter.beatsPerBar) %
    meter.beatsPerBar;
  const downbeats = grid.beats.filter(
    (_, i) => i >= first && (i - first) % meter.beatsPerBar === 0
  );
  return { bpm, beats: grid.beats, downbeats, meter, tempo: estimate };
}
