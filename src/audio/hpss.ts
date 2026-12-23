/**
 * Harmonic/percussive source separation by median filtering (Fitzgerald
 * 2010).
 *
 * In a magnitude spectrogram, sustained (harmonic) sounds form horizontal
 * ridges and transients (percussive) sounds form vertical ones. A median
 * filter along time keeps the first and suppresses the second; one along
 * frequency does the opposite. The two filtered spectrograms become soft
 * (Wiener-style) masks, which are applied to the complex spectrogram, so the
 * two parts sum back to the original.
 */

import { type Spectrogram, type StftOptions, istft, stft } from "./stft.js";

/** Options for {@link hpss} and {@link hpssSpectrogram}. */
export interface HpssOptions extends StftOptions {
  /** Median-filter length along time, in frames (odd). Default 17. */
  readonly harmonicKernel?: number;
  /** Median-filter length along frequency, in bins (odd). Default 17. */
  readonly percussiveKernel?: number;
  /**
   * Exponent of the soft mask `H^p / (H^p + P^p)`. Higher values approach a
   * binary mask. Default 2.
   */
  readonly power?: number;
}

/** Complex spectrograms of the two separated parts. */
export interface HpssSpectrograms {
  readonly harmonic: Spectrogram;
  readonly percussive: Spectrogram;
}

/** The two separated parts as sample buffers of the input's length. */
export interface HpssSignals {
  readonly harmonic: Float64Array;
  readonly percussive: Float64Array;
}

/** In-place quickselect: the `k`-th smallest of `buf[0..len)`. */
function select(buf: Float64Array, len: number, k: number): number {
  let lo = 0;
  let hi = len - 1;
  while (lo < hi) {
    const pivot = buf[(lo + hi) >> 1] as number;
    let i = lo;
    let j = hi;
    while (i <= j) {
      while ((buf[i] as number) < pivot) i++;
      while ((buf[j] as number) > pivot) j--;
      if (i <= j) {
        const tmp = buf[i] as number;
        buf[i] = buf[j] as number;
        buf[j] = tmp;
        i++;
        j--;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return buf[k] as number;
  }
  return buf[k] as number;
}

/** Median of a window truncated at the edges. */
function median(buf: Float64Array, len: number): number {
  return select(buf, len, len >> 1);
}

function checkKernel(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
  return value;
}

/**
 * Separate a complex spectrogram into harmonic and percussive parts with
 * median-filtered soft masks. The two outputs share the input's shape and
 * sum to it.
 *
 * @throws RangeError for non-positive kernel sizes or power.
 *
 * @example
 * ```ts
 * import { hpssSpectrogram, spectrogramMagnitude, stft } from "musictheoryjs";
 * const sr = 8000;
 * const x = Float64Array.from({ length: 4000 }, (_, i) =>
 *   Math.sin((2 * Math.PI * 500 * i) / sr) + (i % 1000 === 0 ? 4 : 0)
 * );
 * const { harmonic, percussive } = hpssSpectrogram(stft(x, sr, { frameSize: 256 }));
 * const sum = (a) => a.reduce((s, v) => s + v, 0);
 * const h = sum(spectrogramMagnitude(harmonic));
 * const p = sum(spectrogramMagnitude(percussive));
 * h > p; // => true
 * ```
 */
export function hpssSpectrogram(
  spec: Spectrogram,
  options: HpssOptions = {}
): HpssSpectrograms {
  const hk = checkKernel("harmonicKernel", options.harmonicKernel ?? 17);
  const pk = checkKernel("percussiveKernel", options.percussiveKernel ?? 17);
  const power = options.power ?? 2;
  if (!(power > 0)) {
    throw new RangeError(`power must be positive, got ${power}`);
  }
  const { frames, bins } = spec;
  const size = frames * bins;
  const mag = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    mag[i] = Math.hypot(spec.re[i] as number, spec.im[i] as number);
  }

  const hh = hk >> 1;
  const ph = pk >> 1;
  const buf = new Float64Array(Math.max(hk, pk));
  const hMed = new Float64Array(size);
  const pMed = new Float64Array(size);

  // Along time, per bin.
  for (let k = 0; k < bins; k++) {
    for (let t = 0; t < frames; t++) {
      const from = Math.max(0, t - hh);
      const to = Math.min(frames - 1, t + hh);
      let len = 0;
      for (let u = from; u <= to; u++) buf[len++] = mag[u * bins + k] as number;
      hMed[t * bins + k] = median(buf, len);
    }
  }
  // Along frequency, per frame.
  for (let t = 0; t < frames; t++) {
    const row = t * bins;
    for (let k = 0; k < bins; k++) {
      const from = Math.max(0, k - ph);
      const to = Math.min(bins - 1, k + ph);
      let len = 0;
      for (let u = from; u <= to; u++) buf[len++] = mag[row + u] as number;
      pMed[row + k] = median(buf, len);
    }
  }

  const hRe = new Float64Array(size);
  const hIm = new Float64Array(size);
  const pRe = new Float64Array(size);
  const pIm = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const h = (hMed[i] as number) ** power;
    const p = (pMed[i] as number) ** power;
    const total = h + p;
    // Where both filters are silent, split evenly so the parts still sum
    // to the input.
    const mh = total > 1e-20 ? h / total : 0.5;
    const re = spec.re[i] as number;
    const im = spec.im[i] as number;
    hRe[i] = re * mh;
    hIm[i] = im * mh;
    pRe[i] = re - re * mh;
    pIm[i] = im - im * mh;
  }
  return {
    harmonic: { ...spec, re: hRe, im: hIm },
    percussive: { ...spec, re: pRe, im: pIm },
  };
}

/**
 * Split a signal into its harmonic (sustained, pitched) and percussive
 * (transient) parts. Both outputs have the input's length and sum back to
 * it, up to floating-point error.
 *
 * @throws RangeError for a bad sample rate, frame size, hop, kernel, or
 *   power.
 *
 * @example
 * ```ts
 * import { hpss } from "musictheoryjs";
 * const sr = 8000;
 * const tone = Float64Array.from({ length: 4000 }, (_, i) =>
 *   Math.sin((2 * Math.PI * 500 * i) / sr)
 * );
 * const { harmonic, percussive } = hpss(tone, sr, { frameSize: 256 });
 * harmonic.length; // => 4000
 * const energy = (a) => a.reduce((s, v) => s + v * v, 0);
 * energy(harmonic) > 10 * energy(percussive); // => true
 * ```
 */
export function hpss(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: HpssOptions = {}
): HpssSignals {
  const parts = hpssSpectrogram(stft(samples, sampleRate, options), options);
  return {
    harmonic: istft(parts.harmonic),
    percussive: istft(parts.percussive),
  };
}
