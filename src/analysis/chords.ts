/**
 * Harmonic analysis over time: which chord is sounding when.
 *
 * Given a {@link NoteStream}, these functions find the notes active at a moment
 * or within a span and identify the chord they form (via {@link detectChord}),
 * producing a chord timeline a client can display, re-harmonise, or label with
 * Roman numerals through a {@link Key}.
 */

import {
  type Chord,
  type DetectChordsOptions,
  detectChord,
} from "../chord/index.js";
import { Note } from "../note/note.js";
import type { NoteEventInput, NoteStreamInput } from "./types.js";

const END = (e: NoteEventInput) => e.start + e.duration;

/** The notes sounding at `time` (event active when `start <= time < end`). */
export function notesSoundingAt(stream: NoteStreamInput, time: number): Note[] {
  return stream
    .filter((e) => e.start <= time && time < END(e))
    .map((e) => Note.from(e.pitch));
}

/** The chord formed by the notes sounding at `time`, or `null` if none
 * matches. `options` are those of `detectChords` — pass the `key` when you
 * know it. */
export function detectChordAt(
  stream: NoteStreamInput,
  time: number,
  options: DetectChordsOptions = {}
): Chord | null {
  const notes = notesSoundingAt(stream, time);
  return notes.length === 0 ? null : detectChord(notes, options);
}

/** The distinct onset times in the stream, ascending. */
export function onsetTimes(stream: NoteStreamInput): number[] {
  return [...new Set(stream.map((e) => e.start))].sort((a, b) => a - b);
}

/** A chord identified over a time span. */
export interface ChordSpan {
  readonly start: number;
  readonly end: number;
  /** The detected chord, or `null` if the notes in the span form no known chord. */
  readonly chord: Chord | null;
}

/**
 * Split the stream at the given ascending `boundaries` and identify the chord
 * in each `[boundaries[i], boundaries[i+1])` span. A note counts toward a span
 * if it overlaps it at all. Pass {@link onsetTimes} for onset-based segmentation,
 * and the `key` in `options` when you know it.
 */
export function segmentChords(
  stream: NoteStreamInput,
  boundaries: readonly number[],
  options: DetectChordsOptions = {}
): ChordSpan[] {
  const spans: ChordSpan[] = [];
  const ascending = boundaries.every(
    (b, i) => i === 0 || b >= (boundaries[i - 1] as number)
  );
  if (!ascending) {
    for (let i = 0; i < boundaries.length - 1; i++) {
      const start = boundaries[i] as number;
      const end = boundaries[i + 1] as number;
      const notes = stream
        .filter((e) => e.start < end && END(e) > start)
        .map((e) => Note.from(e.pitch));
      spans.push({
        start,
        end,
        chord: notes.length === 0 ? null : detectChord(notes, options),
      });
    }
    return spans;
  }
  // One sweep over the events sorted by start, instead of filtering the
  // whole stream for every span (quadratic on long pieces). Each span still
  // lists its notes in stream order.
  const order = stream
    .map((_, i) => i)
    .sort(
      (a, b) =>
        (stream[a] as NoteEventInput).start -
        (stream[b] as NoteEventInput).start
    );
  const pitches = stream.map((e) => Note.from(e.pitch));
  let next = 0;
  let active: number[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i] as number;
    const end = boundaries[i + 1] as number;
    while (
      next < order.length &&
      (stream[order[next] as number] as NoteEventInput).start < end
    ) {
      active.push(order[next] as number);
      next++;
    }
    active = active.filter((j) => END(stream[j] as NoteEventInput) > start);
    const notes = active
      .filter((j) => (stream[j] as NoteEventInput).start < end)
      .sort((a, b) => a - b)
      .map((j) => pitches[j] as Note);
    spans.push({
      start,
      end,
      chord: notes.length === 0 ? null : detectChord(notes, options),
    });
  }
  return spans;
}
