/**
 * Channel and sample-rate conversion: downmix to mono, and band-limited
 * resampling with a Kaiser-windowed sinc kernel, so audio from any source can
 * be brought to the rate an analysis expects without aliasing.
 */

/** Samples as the audio functions accept them. */
/** A buffer of audio samples. */
export type Samples = Float32Array | Float64Array;

/**
 * Downmix channels to one by averaging them sample by sample. A single
 * buffer is copied. Channels of different lengths are averaged over the
 * longest, with missing samples counted as silence.
 * @throws {RangeError} when no channels are given.
 *
 * @example
 * ```ts
 * import { toMono } from "musictheoryjs";
 * const mono = toMono([new Float32Array([1, 0.5]), new Float32Array([0, 0.5])]);
 * Array.from(mono); // => [0.5, 0.5]
 * toMono([]); // => throws "at least one channel"
 * ```
 */
export function toMono(channels: Samples | readonly Samples[]): Float32Array {
  const list: readonly Samples[] = ArrayBuffer.isView(channels)
    ? [channels as Samples]
    : (channels as readonly Samples[]);
  if (list.length === 0) {
    throw new RangeError("toMono needs at least one channel");
  }
  let length = 0;
  for (const ch of list) length = Math.max(length, ch.length);
  const out = new Float32Array(length);
  if (list.length === 1) {
    out.set(list[0] as Samples);
    return out;
  }
  const sum = new Float64Array(length);
  for (const ch of list) {
    for (let i = 0; i < ch.length; i++) {
      sum[i] = (sum[i] as number) + (ch[i] as number);
    }
  }
  const n = list.length;
  for (let i = 0; i < length; i++) out[i] = (sum[i] as number) / n;
  return out;
}

/** Options for {@link resample}. */
export interface ResampleOptions {
  /** Kernel half-width in zero crossings; higher is sharper and slower.
   * Default 16. */
  zeroCrossings?: number;
  /** Cutoff as a fraction of the lower Nyquist frequency. Default 0.95. */
  rolloff?: number;
  /** Kaiser window shape parameter. Default 8.6 (about 90 dB stopband). */
  beta?: number;
}

/** Zeroth-order modified Bessel function of the first kind. */
function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  const q = (x * x) / 4;
  for (let k = 1; k < 50; k++) {
    term *= q / (k * k);
    sum += term;
    if (term < sum * 1e-16) break;
  }
  return sum;
}

/** Table resolution: kernel samples per zero crossing. */
const PHASES = 512;

/** One side of a Kaiser-windowed sinc, sampled `PHASES` times per crossing. */
function kernelTable(zeroCrossings: number, beta: number): Float64Array {
  const n = zeroCrossings * PHASES;
  const table = new Float64Array(n + 2);
  const norm = besselI0(beta);
  for (let i = 0; i <= n; i++) {
    const x = i / PHASES;
    const r = i / n;
    const sinc = i === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    table[i] = (sinc * besselI0(beta * Math.sqrt(1 - r * r))) / norm;
  }
  return table;
}

/**
 * Convert audio from one sample rate to another with a band-limited
 * (Kaiser-windowed sinc) interpolator. When downsampling, the kernel
 * stretches so content above the new Nyquist frequency is removed instead
 * of folding back as aliases. Output length is
 * `round(samples.length × to / from)`; samples beyond the input read as
 * silence.
 * @throws {RangeError} for a non-positive or non-finite rate.
 *
 * @example
 * ```ts
 * import { resample } from "musictheoryjs";
 * const tone = Float32Array.from({ length: 4410 }, (_, i) => Math.sin((2 * Math.PI * 441 * i) / 44100));
 * const down = resample(tone, 44100, 22050);
 * down.length; // => 2205
 * Math.abs(down[1000] - Math.sin((2 * Math.PI * 441 * 1000) / 22050)) < 1e-3; // => true
 * resample(tone, 44100, 0); // => throws "sample rate"
 * ```
 */
export function resample(
  samples: Samples,
  fromRate: number,
  toRate: number,
  options: ResampleOptions = {}
): Float32Array {
  for (const rate of [fromRate, toRate]) {
    if (!(rate > 0) || !Number.isFinite(rate)) {
      throw new RangeError(`sample rate must be positive, got ${rate}`);
    }
  }
  const zc = options.zeroCrossings ?? 16;
  if (!Number.isInteger(zc) || zc < 1) {
    throw new RangeError(`zeroCrossings must be a positive integer, got ${zc}`);
  }
  const rolloff = options.rolloff ?? 0.95;
  const beta = options.beta ?? 8.6;
  const ratio = toRate / fromRate;
  const outLength = Math.round(samples.length * ratio);
  const out = new Float32Array(outLength);
  if (fromRate === toRate) {
    out.set(samples.subarray(0, outLength));
    return out;
  }

  const table = kernelTable(zc, beta);
  // Cutoff relative to the input Nyquist; the kernel scales with it.
  const scale = Math.min(1, ratio) * rolloff;
  const reach = zc / scale; // kernel half-width in input samples
  const step = scale * PHASES; // table index per input sample of distance
  const tableEnd = zc * PHASES;
  const n = samples.length;

  for (let i = 0; i < outLength; i++) {
    const t = i / ratio;
    const first = Math.max(0, Math.ceil(t - reach));
    const last = Math.min(n - 1, Math.floor(t + reach));
    let acc = 0;
    for (let j = first; j <= last; j++) {
      const pos = Math.abs(t - j) * step;
      if (pos >= tableEnd) continue;
      const k = pos | 0;
      const frac = pos - k;
      const h0 = table[k] as number;
      const h = h0 + ((table[k + 1] as number) - h0) * frac;
      acc += (samples[j] as number) * h;
    }
    out[i] = acc * scale;
  }
  return out;
}
