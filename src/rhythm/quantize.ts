/**
 * Grid quantization for the MIDI (ticks) and analysis (seconds) layers.
 *
 * The grid is any {@link DurationLike} — `"16"` snaps to sixteenths, `"8t"`
 * to eighth-note triplets. Starts snap to the nearest grid line; durations
 * are left alone unless asked for, and never quantize to nothing.
 */

import type { NoteEventInput } from "../analysis/types.js";
import type { MidiFile, MidiNote, MidiTrack } from "../midi/types.js";
import { type DurationLike, durationSeconds, wholeNotes } from "./duration.js";

/** Snap to the nearest multiple of `grid`; durations get a one-grid floor. */
function snap(value: number, grid: number, min = false): number {
  const snapped = Math.round(value / grid) * grid;
  return min ? Math.max(grid, snapped) : snapped;
}

/** The exact (possibly fractional) tick length of a grid duration — kept
 * unrounded so grid lines never drift on non-divisible PPQs. */
function gridTicks(grid: DurationLike, ppq: number): number {
  return wholeNotes(grid) * 4 * ppq;
}

/**
 * Snap a tick to the nearest grid line, as a whole tick.
 *
 * @example
 * ```ts
 * import { quantizeTick } from "musictheoryjs";
 * quantizeTick(933, "16"); // => 960
 * quantizeTick(500, "8t"); // => 480
 * quantizeTick(70, "4", 96); // => 96
 * ```
 */
export function quantizeTick(
  tick: number,
  grid: DurationLike,
  ppq = 480
): number {
  return Math.round(snap(tick, gridTicks(grid, ppq)));
}

/**
 * Snap a time in seconds to the nearest grid line at a given tempo (`bpm`
 * counts quarter notes).
 *
 * @example
 * ```ts
 * import { quantizeSeconds } from "musictheoryjs";
 * quantizeSeconds(0.26, "16", 120); // => 0.25
 * quantizeSeconds(1.13, "4", 60); // => 1
 * ```
 */
export function quantizeSeconds(
  time: number,
  grid: DurationLike,
  bpm: number
): number {
  return snap(time, durationSeconds(grid, bpm));
}

/**
 * Quantize a note stream (seconds, as the analysis layer uses) to a grid.
 * Starts snap to the nearest grid line; pass `durations: true` to also snap
 * durations (to the nearest grid multiple, never below one grid). Events are
 * otherwise returned unchanged.
 *
 * @example
 * ```ts
 * import { quantizeStream } from "musictheoryjs";
 * const played = [
 *   { pitch: "C4", start: 0.03, duration: 0.61 },
 *   { pitch: "E4", start: 0.52, duration: 0.24 },
 * ];
 * quantizeStream(played, "8", 120).map((e) => e.start); // => [0, 0.5]
 * quantizeStream(played, "8", 120)[0].duration; // => 0.61
 * quantizeStream(played, "8", 120, { durations: true })[0].duration; // => 0.5
 * ```
 */
export function quantizeStream<T extends NoteEventInput>(
  stream: readonly T[],
  grid: DurationLike,
  bpm: number,
  options: { durations?: boolean } = {}
): T[] {
  const step = durationSeconds(grid, bpm);
  return stream.map((event) => ({
    ...event,
    start: snap(event.start, step),
    duration: options.durations
      ? snap(event.duration, step, true)
      : event.duration,
  }));
}

/**
 * Quantize every note of a MIDI file to a grid, in ticks at the file's PPQ.
 * Starts snap to the nearest grid line; pass `durations: true` to also snap
 * durations (never below one grid). Program changes, controllers (the
 * sustain pedal among them), lyrics, markers, and key signatures move to the
 * grid with the notes, so a pedal stays with the chord it holds; tempo and
 * time-signature maps, which define the grid, are kept as they are.
 *
 * @example
 * ```ts
 * import { quantizeMidi } from "musictheoryjs";
 * const file = {
 *   format: 0,
 *   ppq: 480,
 *   tracks: [
 *     { notes: [{ note: 60, start: 37, duration: 431, velocity: 96, channel: 0 }] },
 *   ],
 * };
 * quantizeMidi(file, "8").tracks[0].notes[0].start; // => 0
 * quantizeMidi(file, "8").tracks[0].notes[0].duration; // => 431
 * quantizeMidi(file, "8", { durations: true }).tracks[0].notes[0].duration; // => 480
 * ```
 */
export function quantizeMidi(
  file: MidiFile,
  grid: DurationLike,
  options: { durations?: boolean } = {}
): MidiFile {
  const step = gridTicks(grid, file.ppq);
  const at = <E extends { readonly tick: number }>(
    events: readonly E[] | undefined
  ): { events?: E[] } =>
    events === undefined
      ? {}
      : {
          events: events.map((e) => ({
            ...e,
            tick: Math.round(snap(e.tick, step)),
          })),
        };
  const tracks: MidiTrack[] = file.tracks.map((track) => ({
    ...track,
    ...(track.programs && { programs: at(track.programs).events }),
    ...(track.controllers && { controllers: at(track.controllers).events }),
    ...(track.lyrics && { lyrics: at(track.lyrics).events }),
    notes: track.notes.map(
      (n): MidiNote => ({
        ...n,
        start: Math.round(snap(n.start, step)),
        duration: options.durations
          ? Math.round(snap(n.duration, step, true))
          : n.duration,
      })
    ),
  }));
  return {
    ...file,
    ...(file.markers && { markers: at(file.markers).events }),
    ...(file.keySignatures && { keySignatures: at(file.keySignatures).events }),
    tracks,
  };
}

/** Validate a beat grid: at least two finite, strictly increasing times. */
function checkBeatGrid(beats: readonly number[]): void {
  if (beats.length < 2) {
    throw new RangeError(
      `a beat grid needs at least two beat times, got ${beats.length}`
    );
  }
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i] as number;
    if (!Number.isFinite(b)) {
      throw new RangeError(`beat time ${i} is not a finite number`);
    }
    if (i > 0 && !(b > (beats[i - 1] as number))) {
      throw new RangeError(
        `beat times must strictly increase (beat ${i} is ${b} after ${beats[i - 1]})`
      );
    }
  }
}

/** Fractional beat index of `time` on a validated grid. */
function positionOnGrid(time: number, beats: readonly number[]): number {
  const n = beats.length;
  const first = beats[0] as number;
  const last = beats[n - 1] as number;
  if (time < first) {
    return (time - first) / ((beats[1] as number) - first);
  }
  if (time >= last) {
    return n - 1 + (time - last) / (last - (beats[n - 2] as number));
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((beats[mid] as number) <= time) lo = mid;
    else hi = mid;
  }
  const a = beats[lo] as number;
  return lo + (time - a) / ((beats[hi] as number) - a);
}

/**
 * The position of a time (seconds) on a beat grid given as beat times in
 * seconds, as a fractional beat index: `0` at the first beat, `1` at the
 * second, and linear in between, so a drifting tempo is followed exactly.
 * Times outside the grid extrapolate from the nearest beat interval.
 *
 * @throws RangeError when the grid has fewer than two beats or its times do
 *   not strictly increase.
 *
 * @example
 * ```ts
 * import { beatPositionAt } from "musictheoryjs";
 * const beats = [1, 1.5, 2, 3]; // the last beat is twice as long
 * beatPositionAt(1.25, beats); // => 0.5
 * beatPositionAt(2.5, beats); // => 2.5
 * beatPositionAt(0.5, beats); // => -1
 * beatPositionAt(1, [2]); // => throws "at least two"
 * ```
 */
export function beatPositionAt(time: number, beats: readonly number[]): number {
  if (typeof time !== "number" || !Array.isArray(beats)) {
    throw new TypeError(
      "expected a time in seconds and an array of beat times"
    );
  }
  checkBeatGrid(beats);
  return positionOnGrid(time, beats);
}

/** Options for {@link quantizeToBeats}. */
export interface BeatQuantizeOptions {
  /** Grid lines per detected beat: 4 snaps to sixteenths of a quarter beat. Default 4. */
  readonly subdivisions?: number;
  /**
   * Snap note ends to the grid too, so durations become whole grid steps
   * (never below one). Default true; `false` keeps each duration as
   * measured on the beat grid.
   */
  readonly durations?: boolean;
  /**
   * Quarter notes per detected beat: 1 when the beats are quarters, 1.5
   * for dotted-quarter beats in 6/8, 0.5 for eighth-note beats. Default 1.
   */
  readonly beatLength?: number;
}

/**
 * Quantize a seconds-timed note stream to a detected beat grid, returning a
 * beat-timed stream (quarter-note beats, like the sequence module) ready
 * for notation. Each time is placed on the grid by linear interpolation
 * between the surrounding beat times — so tempo drift in the performance is
 * absorbed — then snapped to `subdivisions` steps per beat. Beat 0 is the
 * first beat time; notes before it come out at negative positions.
 *
 * @throws RangeError for a grid of fewer than two strictly increasing beat
 *   times, a non-integer or non-positive `subdivisions`, or a non-positive
 *   `beatLength`.
 *
 * @example
 * ```ts
 * import { quantizeToBeats } from "musictheoryjs";
 * const beats = [0.5, 1.0, 1.52, 2.06, 2.6]; // a slightly slowing pulse
 * const played = [
 *   { pitch: "C4", start: 0.52, duration: 0.46 },
 *   { pitch: "E4", start: 1.27, duration: 0.24 },
 *   { pitch: "G4", start: 1.53, duration: 1.06 },
 * ];
 * const notes = quantizeToBeats(played, beats);
 * notes.map((e) => e.start); // => [0, 1.5, 2]
 * notes.map((e) => e.duration); // => [1, 0.5, 2]
 * quantizeToBeats(played, beats, { beatLength: 1.5, subdivisions: 3 })[1].start; // => 2.5
 * ```
 */
export function quantizeToBeats<T extends NoteEventInput>(
  stream: readonly T[],
  beats: readonly number[],
  options: BeatQuantizeOptions = {}
): T[] {
  if (!Array.isArray(beats)) {
    throw new TypeError("beats must be an array of beat times in seconds");
  }
  checkBeatGrid(beats);
  const sub = options.subdivisions ?? 4;
  if (!Number.isInteger(sub) || sub < 1) {
    throw new RangeError(`subdivisions must be a positive integer, got ${sub}`);
  }
  const beatLength = options.beatLength ?? 1;
  if (!(beatLength > 0) || !Number.isFinite(beatLength)) {
    throw new RangeError(`beatLength must be positive, got ${beatLength}`);
  }
  const snapDurations = options.durations ?? true;
  // Grid steps are kept as integers until the final scaling, so equal
  // steps always produce identical (and, for dyadic lengths, exact) beats.
  return stream.map((event) => {
    const from = positionOnGrid(event.start, beats) * sub;
    const to =
      positionOnGrid(event.start + Math.max(0, event.duration), beats) * sub;
    const startStep = Math.round(from);
    const duration = snapDurations
      ? (Math.max(1, Math.round(to) - startStep) * beatLength) / sub
      : ((to - from) * beatLength) / sub;
    return {
      ...event,
      start: (startStep * beatLength) / sub,
      duration,
    };
  });
}
