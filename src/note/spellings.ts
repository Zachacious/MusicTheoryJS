/**
 * Enharmonic spellings: every way to write one sounding pitch on the staff.
 *
 * A pitch can take any of the seven letters, as long as the accidental
 * needed to reach it stays within a limit. The octave number follows the
 * letter, so the spellings of middle C are C4, B#3, and Dbb4: B#3 sits in
 * octave 3 because octaves are counted from C.
 */

import { STEP_SEMITONES, type Step, chroma } from "../pitch/spelled.js";
import { Note, type NoteInput, type NoteLike } from "./note.js";

/**
 * Every spelling of a note's pitch, most common first: the natural (if any),
 * then single sharps and flats, then doubles, sharps before flats at each
 * level. Octave numbers are kept correct for each letter (B#3 = C4 = Dbb4).
 *
 * @param options.maxAlteration - The most accidentals allowed on a spelling.
 *   Default 2 (double sharps and flats); 1 gives only plain sharps and flats.
 * @throws {RangeError} when `maxAlteration` is not a non-negative integer.
 *
 * @example
 * ```ts
 * import { noteSpellings } from "musictheoryjs";
 * noteSpellings("C4").map(String); // => ["C4", "B#3", "Dbb4"]
 * noteSpellings("C#4").map(String); // => ["C#4", "Db4", "B##3"]
 * noteSpellings("G#4").map(String); // => ["G#4", "Ab4"]
 * noteSpellings("E4").map(String); // => ["E4", "Fb4", "D##4"]
 * noteSpellings("C#4", { maxAlteration: 1 }).map(String); // => ["C#4", "Db4"]
 * ```
 */
export function noteSpellings(
  note: NoteInput,
  options: { maxAlteration?: number } = {}
): Note[] {
  const maxAlteration = options.maxAlteration ?? 2;
  if (!Number.isInteger(maxAlteration) || maxAlteration < 0) {
    throw new RangeError(
      `maxAlteration must be a non-negative integer, got ${maxAlteration}`
    );
  }
  const target = chroma(Note.from(note));
  const found: Note[] = [];
  for (let step = 0; step < 7; step++) {
    const natural = STEP_SEMITONES[step] as number;
    // The octave whose copy of this letter lies nearest the target.
    const octave = Math.round((target - natural) / 12);
    const alteration = target - natural - 12 * octave;
    if (Math.abs(alteration) > maxAlteration) continue;
    found.push(Note.of({ step: step as Step, alteration, octave }));
  }
  return found.sort(
    (a, b) =>
      Math.abs(a.alteration) - Math.abs(b.alteration) ||
      b.alteration - a.alteration
  );
}

/**
 * Every enharmonic spelling of a note other than the note itself, most
 * common first — see {@link noteSpellings}.
 *
 * @example
 * ```ts
 * import { enharmonicSpellings } from "musictheoryjs";
 * enharmonicSpellings("F#4").map(String); // => ["Gb4", "E##4"]
 * enharmonicSpellings("B#3").map(String); // => ["C4", "Dbb4"]
 * ```
 */
export function enharmonicSpellings(
  note: NoteInput,
  options: { maxAlteration?: number } = {}
): Note[] {
  const self = Note.from(note);
  return noteSpellings(self, options).filter(
    (n) => n.step !== self.step || n.alteration !== self.alteration
  );
}
