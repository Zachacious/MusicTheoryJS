/**
 * Standard MIDI File (SMF) types.
 *
 * The model is note-centric: rather than exposing raw note-on/note-off pairs,
 * a parsed file gives {@link MidiNote}s with a start tick and a duration. Times
 * are in MIDI ticks; divide by `ppq` to get quarter notes, and combine with a
 * tempo to get seconds (see the `convert` module).
 */

import type { TimeSignature } from "../rhythm/meter.js";

/** A note with tick timing, as read from or written to a MIDI file. */
export interface MidiNote {
  /** MIDI note number, 0–127 (middle C = 60). */
  readonly note: number;
  /** Start time in ticks from the beginning of the track. */
  readonly start: number;
  /** Duration in ticks. */
  readonly duration: number;
  /** Note-on velocity, 1–127. */
  readonly velocity: number;
  /** MIDI channel, 0–15. */
  readonly channel: number;
  /**
   * Pitch-bend offset in semitones in effect at the note's start, assuming
   * the General MIDI ±2-semitone bend range. Absent means centred (no bend).
   * Written as a pitch-bend event just before the note-on; see `retuneMidi`.
   */
  readonly bend?: number;
}

/** A program change (C0): from this tick on, the channel plays this
 * instrument. Programs are 0-based, 0–127; see `GM_PROGRAMS` for the
 * General MIDI names. */
export interface MidiProgramChange {
  readonly tick: number;
  /** MIDI channel, 0–15. */
  readonly channel: number;
  /** Program number, 0–127 (0 = Acoustic Grand Piano in General MIDI). */
  readonly program: number;
}

/** A control change (B0), such as the sustain pedal (controller 64) or
 * channel volume (controller 7). */
export interface MidiControlChange {
  readonly tick: number;
  /** MIDI channel, 0–15. */
  readonly channel: number;
  /** Controller number, 0–127. */
  readonly controller: number;
  /** Controller value, 0–127. */
  readonly value: number;
}

/** A text meta event at a tick: a marker (FF 06) or a lyric (FF 05). */
export interface MidiTextEvent {
  readonly tick: number;
  readonly text: string;
}

/** One track of a MIDI file. */
export interface MidiTrack {
  /** Track name from an FF 03 meta event, if present. */
  readonly name?: string;
  readonly notes: MidiNote[];
  /** Program changes in tick order, when the track has any. */
  readonly programs?: readonly MidiProgramChange[];
  /** Control changes in tick order, when the track has any. */
  readonly controllers?: readonly MidiControlChange[];
  /** Lyric (FF 05) events in tick order, when the track has any. */
  readonly lyrics?: readonly MidiTextEvent[];
}

/** A tempo change: from this tick on, this many microseconds per quarter. */
export interface MidiTempoEvent {
  readonly tick: number;
  /** Microseconds per quarter note (500000 = 120 BPM). */
  readonly tempo: number;
}

/** A time-signature change: from this tick on, this meter. */
export interface MidiTimeSignatureEvent {
  readonly tick: number;
  readonly timeSignature: TimeSignature;
}

/** A key-signature change (FF 59): from this tick on, this key. */
export interface MidiKeySignatureEvent {
  readonly tick: number;
  /** Key name as `Key.from` reads it: `"Eb major"`, `"C# minor"`. Only the
   * 30 keys a signature of up to seven sharps or flats can name are valid. */
  readonly key: string;
}

/** A parsed (or to-be-written) MIDI file. */
export interface MidiFile {
  /** SMF format: 0 (single track), 1 (simultaneous tracks), or 2 (independent). */
  readonly format: number;
  /** Pulses (ticks) per quarter note. */
  readonly ppq: number;
  readonly tracks: MidiTrack[];
  /** Tempo in microseconds per quarter note (500000 = 120 BPM) if the file set one. */
  readonly tempo?: number;
  /** Every FF 51 tempo event in tick order, when the file has any. Written
   * back in place of `tempo` when present. */
  readonly tempoMap?: readonly MidiTempoEvent[];
  /** Time signature from the first FF 58 meta event, if the file set one. */
  readonly timeSignature?: TimeSignature;
  /** Every FF 58 time-signature event in tick order, when the file has any.
   * Written back in place of `timeSignature` when present. */
  readonly timeSignatureMap?: readonly MidiTimeSignatureEvent[];
  /** Every FF 59 key-signature event in tick order, when the file has any.
   * Read from any track; written on the first. */
  readonly keySignatures?: readonly MidiKeySignatureEvent[];
  /** Every FF 06 marker in tick order, when the file has any. Read from any
   * track; written on the first. */
  readonly markers?: readonly MidiTextEvent[];
}
