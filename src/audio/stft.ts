/**
 * Short-time Fourier transform and its overlap-add inverse.
 *
 * Frames are centred: frame `t` covers samples `[t·hop − frameSize/2,
 * t·hop + frameSize/2)`, zero-padded past either end, so its time is exactly
 * `t · hop / sampleRate` seconds. A periodic Hann window is used for both
 * analysis and synthesis, and the inverse divides by the summed squared
 * window, so `istft(stft(x))` reproduces `x` for any hop up to half a frame.
 */

import { fft } from "./fft.js";

/** Options for {@link stft}. */
export interface StftOptions {
  /** Frame size in samples; must be a power of two. Default 2048. */
  readonly frameSize?: number;
  /** Hop between frame centres in samples. Default `frameSize / 4`. */
  readonly hop?: number;
}

/**
 * A complex spectrogram: `frames × bins` values stored row-major (frame by
 * frame), `bins = frameSize / 2 + 1` (DC through Nyquist). Value
 * `(t, k)` sits at index `t * bins + k`; bin `k` is `k · sampleRate /
 * frameSize` Hz and frame `t` is centred at `t · hop / sampleRate` seconds.
 */
export interface Spectrogram {
  readonly sampleRate: number;
  readonly frameSize: number;
  readonly hop: number;
  readonly frames: number;
  readonly bins: number;
  /** Length in samples of the signal the spectrogram was taken from. */
  readonly length: number;
  readonly re: Float64Array;
  readonly im: Float64Array;
}

/** Periodic Hann window of length `n`. */
function periodicHann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++)
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

function checkSampleRate(sampleRate: number): void {
  if (!(sampleRate > 0) || !Number.isFinite(sampleRate)) {
    throw new RangeError(
      `sampleRate must be a positive number, got ${sampleRate}`
    );
  }
}

/**
 * The short-time Fourier transform of a signal, with centred Hann-windowed
 * frames.
 *
 * @throws RangeError when `frameSize` is not a power of two, `hop` is not a
 *   positive integer, or `sampleRate` is not positive.
 *
 * @example
 * ```ts
 * import { stft } from "musictheoryjs";
 * const sr = 8000;
 * const tone = Float64Array.from({ length: 4000 }, (_, i) =>
 *   Math.sin((2 * Math.PI * 1000 * i) / sr)
 * );
 * const spec = stft(tone, sr, { frameSize: 256 });
 * spec.bins; // => 129
 * spec.frames; // => 63
 * const t = 30;
 * const mags = Array.from({ length: spec.bins }, (_, k) =>
 *   Math.hypot(spec.re[t * spec.bins + k], spec.im[t * spec.bins + k])
 * );
 * mags.indexOf(Math.max(...mags)); // => 32
 * ```
 */
export function stft(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: StftOptions = {}
): Spectrogram {
  checkSampleRate(sampleRate);
  const n = options.frameSize ?? 2048;
  if (!Number.isInteger(n) || n < 2 || (n & (n - 1)) !== 0) {
    throw new RangeError(`frameSize must be a power of two ≥ 2, got ${n}`);
  }
  const hop = options.hop ?? n / 4;
  if (!Number.isInteger(hop) || hop < 1) {
    throw new RangeError(`hop must be a positive integer, got ${hop}`);
  }
  const length = samples.length;
  const frames = 1 + Math.floor(length / hop);
  const bins = n / 2 + 1;
  const window = periodicHann(n);
  const re = new Float64Array(frames * bins);
  const im = new Float64Array(frames * bins);
  const fr = new Float64Array(n);
  const fi = new Float64Array(n);
  const half = n / 2;

  for (let t = 0; t < frames; t++) {
    const start = t * hop - half;
    for (let i = 0; i < n; i++) {
      const s = start + i;
      fr[i] =
        s >= 0 && s < length
          ? (samples[s] as number) * (window[i] as number)
          : 0;
      fi[i] = 0;
    }
    fft(fr, fi);
    const row = t * bins;
    for (let k = 0; k < bins; k++) {
      re[row + k] = fr[k] as number;
      im[row + k] = fi[k] as number;
    }
  }
  return { sampleRate, frameSize: n, hop, frames, bins, length, re, im };
}

/**
 * Resynthesise a signal from a {@link Spectrogram} by windowed overlap-add.
 * The output has the source signal's length unless `length` is given.
 *
 * @example
 * ```ts
 * import { istft, stft } from "musictheoryjs";
 * const x = Float64Array.from({ length: 1000 }, (_, i) => Math.sin(i / 7));
 * const y = istft(stft(x, 8000, { frameSize: 128 }));
 * y.length; // => 1000
 * Math.max(...x.map((v, i) => Math.abs(v - y[i]))) < 1e-9; // => true
 * ```
 */
export function istft(spec: Spectrogram, length = spec.length): Float64Array {
  if (!Number.isInteger(length) || length < 0) {
    throw new RangeError(
      `length must be a non-negative integer, got ${length}`
    );
  }
  const { frameSize: n, hop, frames, bins } = spec;
  const window = periodicHann(n);
  const out = new Float64Array(length);
  const norm = new Float64Array(length);
  const fr = new Float64Array(n);
  const fi = new Float64Array(n);
  const half = n / 2;

  for (let t = 0; t < frames; t++) {
    const row = t * bins;
    // Rebuild the full conjugate-symmetric spectrum, conjugated for the
    // inverse transform (ifft(X) = conj(fft(conj(X))) / n).
    for (let k = 0; k < bins; k++) {
      fr[k] = spec.re[row + k] as number;
      fi[k] = -(spec.im[row + k] as number);
    }
    for (let k = bins; k < n; k++) {
      fr[k] = fr[n - k] as number;
      fi[k] = -(fi[n - k] as number);
    }
    fft(fr, fi);
    const start = t * hop - half;
    for (let i = 0; i < n; i++) {
      const s = start + i;
      if (s < 0 || s >= length) continue;
      const w = window[i] as number;
      out[s] = (out[s] as number) + ((fr[i] as number) / n) * w;
      norm[s] = (norm[s] as number) + w * w;
    }
  }
  for (let s = 0; s < length; s++) {
    const d = norm[s] as number;
    out[s] = d > 1e-10 ? (out[s] as number) / d : 0;
  }
  return out;
}

/**
 * The magnitude of every value of a {@link Spectrogram}, in the same
 * row-major `frames × bins` layout.
 *
 * @example
 * ```ts
 * import { spectrogramMagnitude, stft } from "musictheoryjs";
 * const spec = stft(new Float64Array(512), 8000, { frameSize: 128 });
 * const mag = spectrogramMagnitude(spec);
 * mag.length === spec.frames * spec.bins; // => true
 * Math.max(...mag); // => 0
 * ```
 */
export function spectrogramMagnitude(spec: Spectrogram): Float64Array {
  const out = new Float64Array(spec.re.length);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.hypot(spec.re[i] as number, spec.im[i] as number);
  }
  return out;
}
