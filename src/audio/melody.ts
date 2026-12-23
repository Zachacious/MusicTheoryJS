/**
 * Predominant-melody extraction from a full mix, after Salamon & Gómez
 * (2012, "Melodia"), simplified.
 *
 * Each frame's spectral peaks vote, by harmonic summation, for the
 * fundamentals that could explain them on a 10-cent pitch grid. Salience
 * peaks are linked over time into pitch contours; contours that are weak
 * (the voicing decision), an octave away from a stronger overlapping
 * contour, or far from the running melody pitch are discarded; and in each
 * frame the strongest surviving contour is the melody. Unlike
 * {@link trackPitch}, which assumes one voice, this works when an
 * accompaniment sounds underneath.
 */

import type { NoteEvent, NoteStream } from "../analysis/types.js";
import { type EnharmonicPreference, Note } from "../note/note.js";
import { nextPow2 } from "./fft.js";
import {
  type PitchGrid,
  binFrequency,
  checkSampleRate,
  curvePeaks,
  frameRms,
  harmonicSalience,
  peakPicker,
  pitchGrid,
  refineF0,
  segmentRuns,
} from "./internal.js";

/** Options for {@link trackMelody} and {@link extractMelody}. */
export interface MelodyOptions {
  /** Analysis frame size in samples. Default: the smallest power of two
   * covering 46 ms (2048 at 44.1 kHz, 1024 at 22.05 kHz). */
  frameSize?: number;
  /** Hop between frames in samples. Default: 10 ms (441 at 44.1 kHz). */
  hop?: number;
  /** Lowest melody frequency in Hz. Default 55. */
  minFrequency?: number;
  /** Highest melody frequency in Hz. Default 1760. */
  maxFrequency?: number;
  /** Harmonics summed per pitch candidate. Default 20. */
  harmonics?: number;
  /** Harmonic weight decay. Default 0.8. */
  alpha?: number;
  /** Ignore spectral peaks this many dB below a frame's strongest.
   * Default 40. */
  range?: number;
  /** Voicing threshold, in standard deviations below the mean contour
   * salience; higher keeps more (and weaker) contours. Default 0.2. */
  voicing?: number;
  /** Frames quieter than this RMS level are unvoiced. Default 0.005. */
  silenceThreshold?: number;
}

/** One frame of a melody track. */
export interface MelodyFrame {
  /** Frame centre in seconds. */
  readonly time: number;
  /** Melody fundamental in Hz, or `null` where no melody sounds. */
  readonly frequency: number | null;
  /** Harmonic-summation salience of the melody pitch (0 when unvoiced). */
  readonly salience: number;
}

interface Contour {
  readonly frames: number[];
  readonly cents: number[];
  readonly salience: number[];
  total: number;
  mean: number; // mean salience
  pitch: number; // mean cents
  alive: boolean;
}

interface Analysis {
  readonly frames: MelodyFrame[];
  /** Contour index per frame, -1 where unvoiced. */
  readonly contourOf: number[];
  readonly hop: number;
}

function analyse(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: MelodyOptions
): Analysis {
  checkSampleRate(sampleRate);
  const frameSize =
    options.frameSize ?? nextPow2(Math.round(sampleRate * 0.046));
  const hop = options.hop ?? Math.max(1, Math.round(sampleRate * 0.01));
  if (!Number.isInteger(frameSize) || frameSize < 64) {
    throw new RangeError(`frameSize must be an integer ≥ 64, got ${frameSize}`);
  }
  if (!Number.isInteger(hop) || hop < 1) {
    throw new RangeError(`hop must be a positive integer, got ${hop}`);
  }
  const grid: PitchGrid = pitchGrid(
    options.minFrequency ?? 55,
    options.maxFrequency ?? 1760,
    10
  );
  const harmonics = options.harmonics ?? 20;
  const params = { harmonics, alpha: options.alpha ?? 0.8, beta: 1 };
  const gate = options.silenceThreshold ?? 0.005;
  const pick = peakPicker(frameSize, sampleRate, {
    range: options.range ?? 40,
    padding: 2,
    minFrequency: grid.fmin * 0.9,
    maxFrequency: 5000,
    maxPeaks: 60,
  });

  const frameCount =
    samples.length === 0 ? 0 : Math.floor((samples.length - 1) / hop) + 1;
  const sal = new Float64Array(grid.bins);
  const maxJump = 80; // cents per frame a contour may move
  const maxGap = Math.max(1, Math.round((0.05 * sampleRate) / hop));
  const minLength = Math.max(2, Math.round((0.05 * sampleRate) / hop));

  const contours: Contour[] = [];
  let active: Contour[] = [];

  for (let f = 0; f < frameCount; f++) {
    const start = f * hop - (frameSize >> 1);
    // Contours idle for longer than the gap allowance close.
    active = active.filter((c) => f - (c.frames.at(-1) as number) <= maxGap);
    if (frameRms(samples, start, frameSize) < gate) continue;
    const peaks = pick(samples, start);
    if (peaks.length === 0) continue;
    harmonicSalience(peaks, grid, params, sal);
    let top = 0;
    for (let b = 0; b < sal.length; b++) top = Math.max(top, sal[b] as number);
    if (top <= 0) continue;
    const candidates = curvePeaks(sal, top * 0.4, 5).map((p) => {
      const approx = binFrequency(grid, p.bin);
      const refined = refineF0(approx, peaks, harmonics, 30).frequency;
      return { cents: 1200 * Math.log2(refined / grid.fmin), value: p.value };
    });

    const taken = new Set<Contour>();
    for (const cand of candidates) {
      let best: Contour | null = null;
      let bestDist = maxJump;
      for (const c of active) {
        if (taken.has(c)) continue;
        const d = Math.abs((c.cents.at(-1) as number) - cand.cents);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      if (best === null) {
        best = {
          frames: [],
          cents: [],
          salience: [],
          total: 0,
          mean: 0,
          pitch: 0,
          alive: true,
        };
        contours.push(best);
        active.push(best);
      }
      best.frames.push(f);
      best.cents.push(cand.cents);
      best.salience.push(cand.value);
      taken.add(best);
    }
  }

  // Contour statistics; very short contours go.
  const kept: Contour[] = [];
  for (const c of contours) {
    if (c.frames.length < minLength) continue;
    let total = 0;
    let pitch = 0;
    for (let i = 0; i < c.frames.length; i++) {
      const s = c.salience[i] as number;
      total += s;
      pitch += (c.cents[i] as number) * s;
    }
    c.total = total;
    c.mean = total / c.frames.length;
    c.pitch = total > 0 ? pitch / total : 0;
    kept.push(c);
  }

  // Voicing: drop contours whose mean salience is well below the average.
  if (kept.length > 1) {
    const mu = kept.reduce((a, c) => a + c.mean, 0) / kept.length;
    const sd = Math.sqrt(
      kept.reduce((a, c) => a + (c.mean - mu) ** 2, 0) / kept.length
    );
    const threshold = mu - (options.voicing ?? 0.2) * sd;
    for (const c of kept) if (c.mean < threshold) c.alive = false;
  }

  // The running melody pitch: the most salient pitch of each frame,
  // averaged over a few seconds.
  const melodyMean = (): Float64Array => {
    // Per frame, the pitch of the most salient live contour sounding.
    const best = new Float64Array(frameCount).fill(-1);
    const bestSal = new Float64Array(frameCount);
    for (const c of kept) {
      if (!c.alive) continue;
      for (let i = 0; i < c.frames.length; i++) {
        const f = c.frames[i] as number;
        const v = c.salience[i] as number;
        if (v > (bestSal[f] as number)) {
          bestSal[f] = v;
          best[f] = c.cents[i] as number;
        }
      }
    }
    const num = new Float64Array(frameCount + 1);
    const den = new Float64Array(frameCount + 1);
    for (let f = 0; f < frameCount; f++) {
      if ((best[f] as number) < 0) continue;
      num[f + 1] = best[f] as number;
      den[f + 1] = 1;
    }
    for (let i = 1; i <= frameCount; i++) {
      num[i] = (num[i] as number) + (num[i - 1] as number);
      den[i] = (den[i] as number) + (den[i - 1] as number);
    }
    const half = Math.round((2.5 * sampleRate) / hop);
    const out = new Float64Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
      const lo = Math.max(0, i - half);
      const hi = Math.min(frameCount, i + half + 1);
      const d = (den[hi] as number) - (den[lo] as number);
      out[i] = d > 0 ? ((num[hi] as number) - (num[lo] as number)) / d : -1;
    }
    return out;
  };
  const spanMean = (mean: Float64Array, c: Contour): number => {
    let sum = 0;
    let n = 0;
    for (const f of c.frames) {
      const m = mean[f] as number;
      if (m >= 0) {
        sum += m;
        n++;
      }
    }
    return n === 0 ? c.pitch : sum / n;
  };

  // Octave duplicates: of two overlapping contours an octave apart, keep
  // the more salient.
  let mean = melodyMean();
  const live = kept.filter((c) => c.alive);
  for (let i = 0; i < live.length; i++) {
    const a = live[i] as Contour;
    for (let j = i + 1; j < live.length; j++) {
      const b = live[j] as Contour;
      if (!a.alive || !b.alive) continue;
      const lo = Math.max(a.frames[0] as number, b.frames[0] as number);
      const hi = Math.min(a.frames.at(-1) as number, b.frames.at(-1) as number);
      const overlap = hi - lo + 1;
      if (overlap <= 0.5 * Math.min(a.frames.length, b.frames.length)) continue;
      const gap = Math.abs(a.pitch - b.pitch);
      if (gap < 1200 - 50 || gap > 1200 + 50) continue;
      // Harmonic summation gives a ghost an octave off less salience than
      // the true pitch; only near-ties fall back to the melody pitch.
      const ratio = a.mean / b.mean;
      if (ratio > 1.1) b.alive = false;
      else if (ratio < 1 / 1.1) a.alive = false;
      else if (
        Math.abs(a.pitch - spanMean(mean, a)) >
        Math.abs(b.pitch - spanMean(mean, b))
      ) {
        a.alive = false;
      } else b.alive = false;
    }
  }
  // Pitch outliers: contours more than an octave from the melody pitch.
  mean = melodyMean();
  for (const c of kept) {
    if (c.alive && Math.abs(c.pitch - spanMean(mean, c)) > 1200) {
      c.alive = false;
    }
  }

  // Selection: per frame, the live contour with the most total salience.
  const contourOf = new Array<number>(frameCount).fill(-1);
  const frameIndex = new Array<number>(frameCount).fill(-1);
  for (let k = 0; k < kept.length; k++) {
    const c = kept[k] as Contour;
    if (!c.alive) continue;
    for (let i = 0; i < c.frames.length; i++) {
      const f = c.frames[i] as number;
      const current = contourOf[f] as number;
      if (current === -1 || (kept[current] as Contour).total < c.total) {
        contourOf[f] = k;
        frameIndex[f] = i;
      }
    }
  }

  const frames: MelodyFrame[] = [];
  for (let f = 0; f < frameCount; f++) {
    const k = contourOf[f] as number;
    const time = (f * hop) / sampleRate;
    if (k === -1) {
      frames.push({ time, frequency: null, salience: 0 });
      continue;
    }
    const c = kept[k] as Contour;
    const i = frameIndex[f] as number;
    frames.push({
      time,
      frequency: grid.fmin * 2 ** ((c.cents[i] as number) / 1200),
      salience: c.salience[i] as number,
    });
  }
  return { frames, contourOf, hop };
}

/**
 * The predominant melody of a mix as a pitch track: one frame every hop,
 * centred on `time`, with the melody's fundamental in Hz (`null` where the
 * melody is silent) and its salience. Frequencies are refined from the
 * spectral peaks, so they resolve well below the 10-cent grid. Suited to a
 * lead voice or instrument over an accompaniment; for a solo line,
 * {@link trackPitch} is simpler and faster.
 *
 * @example
 * ```ts
 * import { trackMelody } from "musictheoryjs";
 * const sr = 11025;
 * const tone = (f, a) => (i) => a * (Math.sin(2 * Math.PI * f * i / sr) + 0.5 * Math.sin(4 * Math.PI * f * i / sr));
 * const lead = tone(440, 0.5);
 * const bass = tone(110, 0.15);
 * const mix = Float64Array.from({ length: 5512 }, (_, i) => lead(i) + bass(i));
 * const track = trackMelody(mix, sr);
 * Math.round(track[25].frequency); // => 440
 * track[25].salience > 0; // => true
 * ```
 */
export function trackMelody(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: MelodyOptions = {}
): MelodyFrame[] {
  return analyse(samples, sampleRate, options).frames;
}

/** Options for {@link extractMelody}. */
export interface ExtractMelodyOptions extends MelodyOptions {
  /** Drop notes shorter than this many seconds. Default 0.08. */
  minNoteDuration?: number;
  /** Frequency of A4 used to round pitches to notes. Default 440 — pass
   * the `referenceA4` from {@link estimateTuning} for off-pitch recordings. */
  referenceA4?: number;
  /** Accidental preference when spelling notes. Default sharps. */
  prefer?: EnharmonicPreference;
}

/**
 * The predominant melody of a mix as notes (times in seconds), in the same
 * shape {@link transcribeMelody} returns. Frames from {@link trackMelody} are
 * rounded to semitones; a new note starts where the pitch changes, the
 * melody moves to another contour, or it falls silent; short wobbles inside
 * a contour (vibrato across a semitone boundary) are absorbed, and notes
 * shorter than `minNoteDuration` are dropped. Velocity reflects each note's
 * salience relative to the strongest note.
 *
 * @example
 * ```ts
 * import { extractMelody } from "musictheoryjs";
 * const sr = 11025;
 * const voice = (f) => (i) => Math.sin(2 * Math.PI * f * i / sr) + 0.5 * Math.sin(4 * Math.PI * f * i / sr);
 * const a4 = voice(440);
 * const c5 = voice(523.25);
 * const pad = voice(130.81);
 * const mix = Float64Array.from({ length: 8820 }, (_, i) => 0.5 * (i < 4410 ? a4(i) : c5(i)) + 0.15 * pad(i));
 * const notes = extractMelody(mix, sr);
 * notes.map((n) => n.pitch.toString()); // => ["A4", "C5"]
 * notes[1].start; // => ~0.4
 * ```
 */
export function extractMelody(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: ExtractMelodyOptions = {}
): NoteStream {
  const { frames, contourOf, hop } = analyse(samples, sampleRate, options);
  if (frames.length < 2) return [];
  const a4 = options.referenceA4 ?? 440;
  if (!(a4 > 0)) {
    throw new RangeError(`referenceA4 must be positive, got ${a4}`);
  }
  const spf = hop / sampleRate;
  const minFrames = Math.max(
    1,
    Math.round((options.minNoteDuration ?? 0.08) / spf)
  );
  const midi = frames.map((f) =>
    f.frequency === null
      ? null
      : Math.round(69 + 12 * Math.log2(f.frequency / a4))
  );
  const runs = segmentRuns(midi, contourOf, minFrames);
  const level = runs.map((r) => {
    let sum = 0;
    for (let i = r.from; i < r.to; i++) {
      sum += (frames[i] as MelodyFrame).salience;
    }
    return sum / (r.to - r.from);
  });
  const peak = Math.max(0, ...level);
  return runs.map(
    (r, i): NoteEvent => ({
      pitch: Note.fromMidi(r.midi, options.prefer ?? "sharp"),
      start: (frames[r.from] as MelodyFrame).time,
      duration: (r.to - r.from) * spf,
      velocity:
        peak === 0
          ? 1
          : Math.max(1, Math.round(((level[i] as number) / peak) * 127)),
    })
  );
}
