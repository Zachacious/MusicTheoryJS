/**
 * Polyphonic transcription without a trained model. EXPERIMENTAL: reliable
 * on clean, harmonic material (synthesised or sampled piano, organ,
 * strings in isolation), much less so on real mixes with drums, reverb,
 * and inharmonic instruments.
 *
 * Each frame is analysed by iterative estimation and cancellation (after
 * Klapuri 2006): harmonic summation proposes fundamentals, the strongest is
 * accepted and its harmonics, capped by a smooth spectral envelope, are
 * removed from the spectrum, and the next is judged on what remains. Per
 * MIDI pitch the frame detections form an activation curve, and notes are
 * read off it with a minimum duration, gap bridging, and re-attack splits.
 */

import type { NoteEvent, NoteStream } from "../analysis/types.js";
import { type EnharmonicPreference, Note } from "../note/note.js";
import { nextPow2 } from "./fft.js";
import {
  checkSampleRate,
  estimateF0s,
  frameRms,
  harmonicSalience,
  peakPicker,
  pitchGrid,
} from "./internal.js";

/** Options for {@link transcribePolyphonic}. */
export interface PolyphonicOptions {
  /** Analysis frame size in samples. Default: the smallest power of two
   * covering 70 ms (4096 at 44.1 kHz, 2048 at 22.05 kHz). */
  frameSize?: number;
  /** Hop between frames in samples. Default: a quarter of the frame. */
  hop?: number;
  /** Lowest note frequency in Hz. Default 65 (about C2). */
  minFrequency?: number;
  /** Highest note frequency in Hz. Default 2100 (about C7). */
  maxFrequency?: number;
  /** Most notes detected per frame. Default 6. */
  maxPolyphony?: number;
  /** A candidate must reach this fraction of the frame's strongest
   * salience. Default 0.15. */
  threshold?: number;
  /** A note must reach this fraction of the loudest note sounding at the
   * same time; quieter detections are taken to be leftovers of shared
   * harmonics. Default 0.25. */
  minLevel?: number;
  /** Drop notes shorter than this many seconds. Default 0.08. */
  minNoteDuration?: number;
  /** Frames quieter than this RMS level are silent. Default 0.005. */
  silenceThreshold?: number;
  /** Frequency of A4 used to round pitches to notes. Default 440. */
  referenceA4?: number;
  /** Accidental preference when spelling notes. Default sharps. */
  prefer?: EnharmonicPreference;
}

/**
 * Transcribe overlapping notes — chords, a melody with accompaniment — to
 * a {@link NoteStream} (seconds), sorted by start then pitch. Velocity
 * reflects each note's strongest frame relative to the loudest note.
 * EXPERIMENTAL: see the module notes; expect octave confusions and missed
 * notes on dense or noisy material, and prefer {@link transcribeMelody}
 * for a single line.
 *
 * @example
 * ```ts
 * import { transcribePolyphonic, renderStream } from "musictheoryjs";
 * const chord = ["C4", "E4", "G4"].map((pitch) => ({ pitch, start: 0, duration: 0.5 }));
 * const audio = renderStream(chord, { sampleRate: 11025, waveform: [1, 0.5, 0.33, 0.25] });
 * const notes = transcribePolyphonic(audio, 11025);
 * notes.map((n) => n.pitch.toString()); // => ["C4", "E4", "G4"]
 * notes[0].duration > 0.35; // => true
 * ```
 */
export function transcribePolyphonic(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: PolyphonicOptions = {}
): NoteStream {
  checkSampleRate(sampleRate);
  const frameSize =
    options.frameSize ?? nextPow2(Math.round(sampleRate * 0.07));
  const hop = options.hop ?? frameSize >> 2;
  if (!Number.isInteger(frameSize) || frameSize < 64) {
    throw new RangeError(`frameSize must be an integer ≥ 64, got ${frameSize}`);
  }
  if (!Number.isInteger(hop) || hop < 1) {
    throw new RangeError(`hop must be a positive integer, got ${hop}`);
  }
  const a4 = options.referenceA4 ?? 440;
  if (!(a4 > 0)) {
    throw new RangeError(`referenceA4 must be positive, got ${a4}`);
  }
  const grid = pitchGrid(
    options.minFrequency ?? 65,
    options.maxFrequency ?? 2100,
    10
  );
  const maxPolyphony = options.maxPolyphony ?? 6;
  const threshold = options.threshold ?? 0.15;
  const gate = options.silenceThreshold ?? 0.005;
  const harmonics = 12;
  const pick = peakPicker(frameSize, sampleRate, {
    range: 50,
    minFrequency: grid.fmin * 0.9,
    maxFrequency: Math.min(6000, sampleRate / 2),
    maxPeaks: 80,
  });
  const params = { harmonics, alpha: 0.8, beta: 1 };
  const sal = new Float64Array(grid.bins);

  // Activation per MIDI pitch per frame.
  const frameCount =
    samples.length === 0 ? 0 : Math.floor((samples.length - 1) / hop) + 1;
  const activation = new Map<number, Float64Array>();
  for (let f = 0; f < frameCount; f++) {
    const start = f * hop - (frameSize >> 1);
    if (frameRms(samples, start, frameSize) < gate) continue;
    const peaks = pick(samples, start);
    if (peaks.length === 0) continue;
    harmonicSalience(peaks, grid, params, sal);
    let top = 0;
    for (let b = 0; b < sal.length; b++) top = Math.max(top, sal[b] as number);
    if (top <= 0) continue;
    for (const p of estimateF0s(
      peaks,
      sal,
      grid,
      top * threshold,
      maxPolyphony,
      harmonics,
      25,
      0.35
    )) {
      const midi = Math.round(69 + 12 * Math.log2(p.frequency / a4));
      let row = activation.get(midi);
      if (row === undefined) {
        row = new Float64Array(frameCount);
        activation.set(midi, row);
      }
      row[f] = Math.max(row[f] as number, p.weight);
    }
  }

  let loudest = 0;
  for (const row of activation.values()) {
    for (let f = 0; f < frameCount; f++) {
      loudest = Math.max(loudest, row[f] as number);
    }
  }
  if (loudest === 0) return [];
  const floor = 0.02 * loudest;
  const minLevel = options.minLevel ?? 0.25;
  const spf = hop / sampleRate;
  const minFrames = Math.max(
    1,
    Math.round((options.minNoteDuration ?? 0.08) / spf)
  );
  const maxGap = Math.max(1, Math.round(0.03 / spf));

  interface Raw {
    midi: number;
    from: number;
    to: number;
    peak: number;
  }
  const raw: Raw[] = [];
  for (const [midi, row] of activation) {
    let open: Raw | null = null;
    let quiet = 0;
    for (let f = 0; f <= frameCount; f++) {
      const v = f < frameCount ? (row[f] as number) : 0;
      if (v >= floor) {
        const prev = f > 0 ? (row[f - 1] as number) : 0;
        // A clear jump inside a sounding note is a re-attack.
        const reattack =
          open !== null &&
          quiet === 0 &&
          f - open.from >= minFrames &&
          prev > 0 &&
          v > 1.3 * prev;
        if (open !== null && (quiet > maxGap || reattack)) {
          raw.push(open);
          open = null;
        }
        if (open === null) open = { midi, from: f, to: f + 1, peak: v };
        else {
          open.to = f + 1;
          open.peak = Math.max(open.peak, v);
        }
        quiet = 0;
      } else if (open !== null) {
        quiet++;
        if (quiet > maxGap) {
          raw.push(open);
          open = null;
          quiet = 0;
        }
      }
    }
    if (open !== null) raw.push(open);
  }

  const long = raw.filter((n) => n.to - n.from >= minFrames);
  const kept = long.filter((n) => {
    let loudestWith = n.peak;
    for (const m of long) {
      if (m.from < n.to && n.from < m.to) {
        loudestWith = Math.max(loudestWith, m.peak);
      }
    }
    return n.peak >= minLevel * loudestWith;
  });
  // The loudest note sets velocity 127.
  const peak = Math.max(0, ...kept.map((n) => n.peak));
  const prefer = options.prefer ?? "sharp";
  return kept
    .sort((a, b) => a.from - b.from || a.midi - b.midi)
    .map(
      (n): NoteEvent => ({
        pitch: Note.fromMidi(n.midi, prefer),
        start: n.from * spf,
        duration: (n.to - n.from) * spf,
        velocity: Math.max(1, Math.round((n.peak / peak) * 127)),
      })
    );
}
