/**
 * Chroma over time: per-frame chroma from the STFT, and chroma averaged
 * between consecutive beats.
 *
 * Beat-synchronous chroma gives one 12-bin pitch-class vector per beat span,
 * the usual input for chord recognition and song-structure analysis on
 * recordings: averaging over a beat smooths out transients while keeping
 * every chord change on a beat boundary.
 */

import { cqtChroma } from "./cqt.js";
import { nextPow2 } from "./fft.js";
import { type HpssOptions, hpssSpectrogram } from "./hpss.js";
import { type Spectrogram, istft, stft } from "./stft.js";

/** Options for {@link chromaFrames}. */
export interface ChromaFramesOptions {
  /**
   * STFT frame size in samples (power of two). Default: the power of two
   * nearest 186 ms (4096 at 22050 Hz, 8192 at 44100 Hz) — long enough to
   * separate semitones in the bass.
   */
  readonly frameSize?: number;
  /** Hop between frames in samples. Default `frameSize / 4`. */
  readonly hop?: number;
  /** Ignore content below this frequency (Hz). Default 55 (A1). */
  readonly minFrequency?: number;
  /** Ignore content above this frequency (Hz). Default 5000. */
  readonly maxFrequency?: number;
  /** Reference frequency for A4 in Hz. Default 440. */
  readonly referenceA4?: number;
  /**
   * Take chroma from the harmonic part only (median-filter HPSS), which
   * keeps drums out of the pitch classes. Pass `true` or HPSS options.
   * Default false.
   */
  readonly harmonic?: boolean | HpssOptions;
}

/** Per-frame chroma: frame `i` is centred at `times[i]` seconds. */
export interface ChromaFrames {
  readonly times: readonly number[];
  /** One 12-bin vector (C = 0 … B = 11) per frame, largest bin 1 (silence: zeros). */
  readonly chroma: readonly Float64Array[];
}

/** Options for {@link beatChroma}. */
export interface BeatChromaOptions extends ChromaFramesOptions {
  /**
   * `"stft"` folds STFT bins onto pitch classes (fast); `"cqt"` runs
   * {@link cqtChroma} over each span (sharper in the bass, slower).
   * Default `"stft"`.
   */
  readonly method?: "stft" | "cqt";
}

/** Chroma for one span between consecutive beats. */
export interface BeatChromaSpan {
  /** Span start in seconds (a beat time). */
  readonly start: number;
  /** Span end in seconds (the next beat time). */
  readonly end: number;
  /** 12-bin pitch-class weights (C = 0 … B = 11), largest bin 1 (silence: zeros). */
  readonly chroma: Float64Array;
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

/** The (possibly harmonic-only) spectrogram chroma is computed from. */
function analysisSpectrogram(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: ChromaFramesOptions
): Spectrogram {
  const frameSize =
    options.frameSize ?? nextPow2(Math.round(sampleRate * 0.186 * 0.75));
  const spec = stft(samples, sampleRate, {
    frameSize,
    ...(options.hop === undefined ? {} : { hop: options.hop }),
  });
  if (!options.harmonic) return spec;
  const hpssOptions = options.harmonic === true ? {} : options.harmonic;
  return hpssSpectrogram(spec, hpssOptions).harmonic;
}

/** Pitch class of each STFT bin, or -1 outside the frequency range. */
function binClasses(
  spec: Spectrogram,
  options: ChromaFramesOptions
): Int8Array {
  const minFreq = options.minFrequency ?? 55;
  const maxFreq = options.maxFrequency ?? 5000;
  const a4 = options.referenceA4 ?? 440;
  if (!(minFreq >= 0) || !(maxFreq > minFreq) || !(a4 > 0)) {
    throw new RangeError(
      "need 0 ≤ minFrequency < maxFrequency and a positive referenceA4"
    );
  }
  const map = new Int8Array(spec.bins).fill(-1);
  for (let k = 1; k < spec.bins; k++) {
    const freq = (k * spec.sampleRate) / spec.frameSize;
    if (freq < minFreq || freq > maxFreq) continue;
    const midi = 69 + 12 * Math.log2(freq / a4);
    map[k] = ((Math.round(midi) % 12) + 12) % 12;
  }
  return map;
}

/** Un-normalised chroma energy per frame (12 values per frame, flat). */
function rawChroma(spec: Spectrogram, map: Int8Array): Float64Array {
  const out = new Float64Array(spec.frames * 12);
  for (let t = 0; t < spec.frames; t++) {
    const row = t * spec.bins;
    const o = t * 12;
    for (let k = 1; k < spec.bins; k++) {
      const pc = map[k] as number;
      if (pc < 0) continue;
      out[o + pc] =
        (out[o + pc] as number) +
        Math.hypot(spec.re[row + k] as number, spec.im[row + k] as number);
    }
  }
  return out;
}

function normalise(v: Float64Array): Float64Array {
  let max = 0;
  for (let i = 0; i < v.length; i++) max = Math.max(max, v[i] as number);
  if (max > 0) for (let i = 0; i < v.length; i++) v[i] = (v[i] as number) / max;
  return v;
}

/** @internal Raw chroma frames plus their frame period, for the audio key and structure code. */
export function chromaEnergy(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: ChromaFramesOptions
): {
  readonly energy: Float64Array;
  readonly frames: number;
  readonly step: number;
} {
  checkSignal(samples, sampleRate);
  const spec = analysisSpectrogram(samples, sampleRate, options);
  return {
    energy: rawChroma(spec, binClasses(spec, options)),
    frames: spec.frames,
    step: spec.hop / sampleRate,
  };
}

/**
 * Chroma frame by frame: the STFT magnitude folded onto the 12 pitch
 * classes (the same folding as {@link chromagram}), one vector per centred
 * frame.
 *
 * @throws TypeError when `samples` is not a typed array; RangeError for a
 *   bad sample rate, frame size, hop, or frequency range.
 *
 * @example
 * ```ts
 * import { chromaFrames } from "musictheoryjs";
 * const sr = 8000;
 * const a = Float64Array.from({ length: 8000 }, (_, i) =>
 *   Math.sin((2 * Math.PI * 440 * i) / sr)
 * );
 * const { times, chroma } = chromaFrames(a, sr);
 * times.length === chroma.length; // => true
 * times[1]; // => 0.064
 * chroma[10].indexOf(1); // => 9
 * ```
 */
export function chromaFrames(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: ChromaFramesOptions = {}
): ChromaFrames {
  const { energy, frames, step } = chromaEnergy(samples, sampleRate, options);
  const times: number[] = [];
  const chroma: Float64Array[] = [];
  for (let t = 0; t < frames; t++) {
    times.push(t * step);
    chroma.push(normalise(energy.slice(t * 12, t * 12 + 12)));
  }
  return { times, chroma };
}

function checkBeats(beats: readonly number[]): void {
  if (!Array.isArray(beats)) {
    throw new TypeError("beats must be an array of beat times in seconds");
  }
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i] as number;
    if (!Number.isFinite(b) || (i > 0 && !(b > (beats[i - 1] as number)))) {
      throw new RangeError("beat times must be finite and strictly increasing");
    }
  }
}

/**
 * Chroma averaged over each span between consecutive beats: `beats.length −
 * 1` spans, each a normalised 12-bin weight vector with its start and end
 * time in seconds. Pass `harmonic: true` to take chroma from the harmonic
 * part only, so drum hits do not smear across the pitch classes.
 *
 * @throws TypeError when `samples` is not a typed array or `beats` is not an
 *   array; RangeError for beat times that are not strictly increasing, or
 *   bad analysis options.
 *
 * @example
 * ```ts
 * import { beatChroma } from "musictheoryjs";
 * const sr = 8000;
 * const tone = (f, n) => Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * f * i) / sr));
 * const audio = new Float64Array([...tone(261.63, 8000), ...tone(392, 8000)]);
 * const spans = beatChroma(audio, sr, [0, 1, 2]);
 * spans.length; // => 2
 * spans[0].chroma.indexOf(1); // => 0
 * spans[1].chroma.indexOf(1); // => 7
 * spans[1].start; // => 1
 * ```
 */
export function beatChroma(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  beats: readonly number[],
  options: BeatChromaOptions = {}
): BeatChromaSpan[] {
  checkSignal(samples, sampleRate);
  checkBeats(beats);
  if (beats.length < 2) return [];
  const method = options.method ?? "stft";
  if (method !== "stft" && method !== "cqt") {
    throw new RangeError(`method must be "stft" or "cqt", got ${method}`);
  }

  if (method === "cqt") {
    const source = options.harmonic
      ? istft(analysisSpectrogram(samples, sampleRate, options))
      : samples;
    const cqtOptions =
      options.referenceA4 === undefined
        ? {}
        : { referenceA4: options.referenceA4 };
    const frame = nextPow2(Math.round(sampleRate * 0.37 * 0.75));
    const spans: BeatChromaSpan[] = [];
    for (let i = 0; i + 1 < beats.length; i++) {
      const start = beats[i] as number;
      const end = beats[i + 1] as number;
      const from = Math.max(0, Math.round(start * sampleRate));
      const to = Math.min(source.length, Math.round(end * sampleRate));
      const sum = new Float64Array(12);
      if (to - from > 1) {
        const len = Math.min(frame, to - from);
        const hop = Math.max(1, len >> 1);
        for (let s = from; s + len <= to; s += hop) {
          const c = cqtChroma(
            source.subarray(s, s + len),
            sampleRate,
            cqtOptions
          );
          for (let k = 0; k < 12; k++)
            sum[k] = (sum[k] as number) + (c[k] as number);
        }
      }
      spans.push({ start, end, chroma: normalise(sum) });
    }
    return spans;
  }

  const { energy, frames, step } = chromaEnergy(samples, sampleRate, options);
  const spans: BeatChromaSpan[] = [];
  for (let i = 0; i + 1 < beats.length; i++) {
    const start = beats[i] as number;
    const end = beats[i + 1] as number;
    const sum = new Float64Array(12);
    let from = Math.max(0, Math.ceil(start / step - 1e-9));
    let to = Math.min(frames, Math.ceil(end / step - 1e-9));
    if (to <= from) {
      // A span shorter than one hop: use the frame nearest its middle.
      const mid = Math.round((start + end) / 2 / step);
      from = Math.min(frames - 1, Math.max(0, mid));
      to = from + 1;
    }
    for (let t = from; t < to; t++) {
      for (let k = 0; k < 12; k++) {
        sum[k] = (sum[k] as number) + (energy[t * 12 + k] as number);
      }
    }
    spans.push({ start, end, chroma: normalise(sum) });
  }
  return spans;
}
