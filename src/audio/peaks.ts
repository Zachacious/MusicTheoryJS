/**
 * Spectral peak picking: the sinusoidal components of a frame, each with a
 * frequency refined between FFT bins. The front end for salience-based
 * melody extraction and tuning detection, where whole-bin frequencies (several
 * Hz apart) are far too coarse.
 */

import { peakPicker } from "./internal.js";

/** One sinusoidal peak of a spectrum. */
export interface SpectralPeak {
  /** Frequency in Hz, interpolated between bins. */
  readonly frequency: number;
  /** Estimated amplitude of the sinusoid (a full-scale sine reads ~1). */
  readonly magnitude: number;
}

/** Options for {@link spectralPeaks}. */
export interface SpectralPeakOptions {
  /** Zero-padding factor applied before the FFT. Default 4. */
  padding?: number;
  /** Ignore peaks more than this many dB below the frame's strongest.
   * Default 60. */
  range?: number;
  /** Ignore peaks below this frequency in Hz. Default 20. */
  minFrequency?: number;
  /** Ignore peaks above this frequency in Hz. Default 5000. */
  maxFrequency?: number;
  /** Keep at most this many peaks, strongest first. Default 100. */
  maxPeaks?: number;
}

/**
 * The sinusoidal peaks of one frame, strongest first: Hann-windowed,
 * zero-padded FFT, local maxima within `range` dB of the strongest, each
 * refined by parabolic interpolation of the dB spectrum. Frequencies land
 * within a fraction of a hertz of a stationary sine's true frequency.
 *
 * @example
 * ```ts
 * import { spectralPeaks } from "musictheoryjs";
 * const sr = 22050;
 * const frame = Float64Array.from({ length: 2048 }, (_, i) =>
 *   Math.sin((2 * Math.PI * 441.3 * i) / sr) + 0.5 * Math.sin((2 * Math.PI * 882.6 * i) / sr)
 * );
 * const peaks = spectralPeaks(frame, sr);
 * peaks.length; // => 2
 * peaks[0].frequency; // => ~441.3
 * peaks[1].magnitude; // => ~0.5
 * ```
 */
export function spectralPeaks(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: SpectralPeakOptions = {}
): SpectralPeak[] {
  if (!(sampleRate > 0)) {
    throw new RangeError(`sample rate must be positive, got ${sampleRate}`);
  }
  if (samples.length === 0) return [];
  return peakPicker(samples.length, sampleRate, options)(samples, 0);
}
