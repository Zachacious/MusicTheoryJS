/**
 * A small synthesiser that renders a note stream to samples — for previews,
 * test signals, and checking a transcription by ear. Oscillators are sine,
 * triangle, band-limited sawtooth and square (PolyBLEP), or any set of
 * harmonic partials, shaped by a linear ADSR envelope.
 */

import type { NoteStreamInput } from "../analysis/types.js";
import { type TempoPoint, sequenceSeconds } from "../sequence/convert.js";
import { asNoteStream } from "../sequence/stream.js";
import type { TuningLike } from "../tuning/registry.js";
import { TET12, frequencyOfNote } from "../tuning/tuning.js";
import { checkSampleRate } from "./internal.js";

/** A built-in oscillator shape. */
export type Waveform = "sine" | "triangle" | "sawtooth" | "square";

/** Options for {@link renderStream}. */
export interface RenderOptions {
  /** Output sample rate. Default 44100. */
  sampleRate?: number;
  /** Treat event times as quarter-note beats at this tempo — a BPM or a
   * tempo map — and convert them to seconds exactly. Omit when the stream
   * is already in seconds. */
  tempo?: number | readonly TempoPoint[];
  /** Oscillator: a built-in shape, or the amplitudes of harmonics 1, 2, 3, …
   * for an additive tone. Default `"sine"`. */
  waveform?: Waveform | readonly number[];
  /** Attack time in seconds. Default 0.005. */
  attack?: number;
  /** Decay time in seconds. Default 0.05. */
  decay?: number;
  /** Sustain level, 0–1. Default 0.8. */
  sustain?: number;
  /** Release time in seconds, sounding after each note ends. Default 0.05. */
  release?: number;
  /** Peak level of a velocity-127 note. Default 0.25. */
  gain?: number;
  /** Velocity for events that have none. Default 100. */
  velocity?: number;
  /** Tuning for each note's frequency. Default 12-TET. */
  tuning?: TuningLike;
  /** Frequency of A4 in Hz. Default 440. */
  referenceA4?: number;
  /** Total length in seconds. Default: until the last release ends. */
  duration?: number;
}

/** PolyBLEP residual for a unit step at phase 0, phase increment `dt`. */
function blep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function nonNegative(name: string, value: number): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new RangeError(`${name} must be a non-negative number, got ${value}`);
  }
  return value;
}

/**
 * Render a note stream to mono samples. Each note's frequency comes from
 * its pitch under `tuning` (12-TET by default) with A4 at `referenceA4`;
 * its level is `gain × velocity / 127`. Notes overlap freely and are summed
 * without limiting, so keep `gain` low for dense chords. Without `tempo`,
 * event times are seconds; with it, they are quarter-note beats.
 * @throws {RangeError} for a bad sample rate, envelope time, or level.
 *
 * @example
 * ```ts
 * import { renderStream, melody, trackPitch } from "musictheoryjs";
 * const audio = renderStream(melody(["A4", "E5"], "q"), { tempo: 120, sampleRate: 22050 });
 * audio.length; // => 23153
 * Math.round(trackPitch(audio.subarray(2000, 6096), 22050)[0].frequency); // => 440
 * Math.round(trackPitch(audio.subarray(13000, 17096), 22050)[0].frequency); // => 659
 * ```
 */
export function renderStream(
  stream: NoteStreamInput,
  options: RenderOptions = {}
): Float32Array {
  const sr = options.sampleRate ?? 44100;
  checkSampleRate(sr);
  const attack = nonNegative("attack", options.attack ?? 0.005);
  const decay = nonNegative("decay", options.decay ?? 0.05);
  const sustain = nonNegative("sustain", options.sustain ?? 0.8);
  const release = nonNegative("release", options.release ?? 0.05);
  const gain = nonNegative("gain", options.gain ?? 0.25);
  const defaultVelocity = nonNegative("velocity", options.velocity ?? 100);
  const a4 = options.referenceA4 ?? 440;
  if (!(a4 > 0)) {
    throw new RangeError(`referenceA4 must be positive, got ${a4}`);
  }
  if (sustain > 1) {
    throw new RangeError(`sustain must be at most 1, got ${sustain}`);
  }
  const waveform = options.waveform ?? "sine";
  const events =
    options.tempo === undefined
      ? asNoteStream(stream)
      : sequenceSeconds(stream, options.tempo);

  let end = 0;
  for (const e of events) {
    if (e.start < 0) {
      throw new RangeError(`events cannot start before 0 (got ${e.start})`);
    }
    end = Math.max(end, e.start + e.duration + release);
  }
  const total =
    options.duration === undefined
      ? Math.ceil(end * sr)
      : Math.round(nonNegative("duration", options.duration) * sr);
  const out = new Float32Array(total);
  const tuning = options.tuning ?? TET12;
  const anchor = { frequency: a4 };

  for (const e of events) {
    const freq = frequencyOfNote(e.pitch, tuning, anchor);
    const dt = freq / sr;
    if (dt >= 0.5) continue; // above Nyquist: silent
    const level = (gain * (e.velocity ?? defaultVelocity)) / 127;
    const first = Math.round(e.start * sr);
    const holdEnd = Math.round((e.start + e.duration) * sr);
    const last = Math.min(total, holdEnd + Math.round(release * sr));
    const attackN = attack * sr;
    const decayN = decay * sr;
    const releaseN = release * sr;
    // Envelope level at the moment of release, for a smooth fall.
    const envAt = (n: number): number => {
      if (n < attackN) return n / attackN;
      if (n < attackN + decayN) {
        return 1 - ((1 - sustain) * (n - attackN)) / decayN;
      }
      return sustain;
    };
    const releaseFrom = envAt(holdEnd - first);
    const partials = typeof waveform === "string" ? null : waveform;
    let phase = 0;
    for (let i = first; i < last; i++) {
      const n = i - first;
      const env =
        i < holdEnd
          ? envAt(n)
          : releaseN === 0
            ? 0
            : releaseFrom * (1 - (i - holdEnd) / releaseN);
      let v: number;
      if (partials !== null) {
        v = 0;
        for (let h = 0; h < partials.length; h++) {
          if ((h + 1) * dt >= 0.5) break;
          v +=
            (partials[h] as number) * Math.sin(2 * Math.PI * (h + 1) * phase);
        }
      } else if (waveform === "sine") {
        v = Math.sin(2 * Math.PI * phase);
      } else if (waveform === "triangle") {
        v =
          phase < 0.25
            ? 4 * phase
            : phase < 0.75
              ? 2 - 4 * phase
              : 4 * phase - 4;
      } else if (waveform === "sawtooth") {
        v = 2 * phase - 1 - blep(phase, dt);
      } else {
        v = (phase < 0.5 ? 1 : -1) + blep(phase, dt);
        const shifted = phase + 0.5 - Math.floor(phase + 0.5);
        v -= blep(shifted, dt);
      }
      out[i] = (out[i] as number) + v * env * level;
      phase += dt;
      if (phase >= 1) phase -= 1;
    }
  }
  return out;
}
