/**
 * The public `transpose`: any note in, any interval, a spelled {@link Note}
 * out. The library's own code uses the plain-data core in `interval.ts`,
 * which skips building a `Note` on every call.
 */

import { Note, type NoteInput } from "../note/note.js";
import type { SpelledPitch } from "../pitch/spelled.js";
import { transpose as transposePitch } from "./interval.js";
import { type IntervalLike, asInterval } from "./parse.js";

/**
 * Transpose a note by an interval, keeping the spelling correct: E♭ up a
 * perfect fifth is B♭, not A♯. The interval may be a name (`"P5"`,
 * `"-m3"`), an interval object, or a semitone count.
 *
 * Given a note name or a MIDI number, the result is a {@link Note}. Given a
 * pitch object — a `{step, alteration, octave}` or a `Note` — the result is
 * the plain spelled pitch, as it always has been; use `note.transpose()`
 * for a `Note` back.
 *
 * @example
 * ```ts
 * import { transpose, spelled, interval } from "musictheoryjs";
 * transpose("Eb4", "P5").toString(); // => "Bb4"
 * transpose("C#4", "M3").toString(); // => "E#4"
 * transpose("A4", "-m3").toString(); // => "F#4"
 * transpose(60, 7).toString(); // => "G4"
 * transpose(spelled(0, 0, 4), interval(5, "P")); // => { step: 4, alteration: 0, octave: 4 }
 * ```
 */
export function transpose(
  pitch: SpelledPitch,
  interval: IntervalLike
): SpelledPitch;
export function transpose(pitch: string | number, interval: IntervalLike): Note;
export function transpose(
  pitch: NoteInput | SpelledPitch,
  interval: IntervalLike
): Note | SpelledPitch {
  if (typeof pitch === "string" || typeof pitch === "number") {
    return Note.of(transposePitch(Note.from(pitch), asInterval(interval)));
  }
  return transposePitch(pitch as SpelledPitch, asInterval(interval));
}
