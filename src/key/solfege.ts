/**
 * Movable-do solfège: a note's syllable relative to a key, chromatic
 * syllables included (di, ra, me, fi, se, le, te).
 */

import { Note, type NoteInput } from "../note/note.js";
import { chroma } from "../pitch/spelled.js";
import { Key, type KeyLike } from "./key.js";

/** Syllables by degree (index 0 = do), for a lowered, natural, and raised
 * degree. */
const SYLLABLES: readonly (readonly [string, string, string])[] = [
  ["de", "do", "di"],
  ["ra", "re", "ri"],
  ["me", "mi", "mai"],
  ["fe", "fa", "fi"],
  ["se", "sol", "si"],
  ["le", "la", "li"],
  ["te", "ti", "tai"],
];

const MAJOR_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

/** Options for {@link solfege}. */
export interface SolfegeOptions {
  /**
   * How minor keys are sung: `"do"` (the tonic is do, so the minor third is
   * me — common in university theory) or `"la"` (the tonic is la, sung from
   * the relative major — the Kodály tradition). Default `"do"`.
   */
  readonly minor?: "do" | "la";
}

/**
 * A note's movable-do syllable in a key: do re mi fa sol la ti on the
 * scale, with the chromatic syllables for raised and lowered degrees (di,
 * ri, fi, si, li; ra, me, se, le, te). The note's spelling decides between
 * them, so in C major F♯ is fi and G♭ is se.
 *
 * @example
 * ```ts
 * import { solfege } from "musictheoryjs";
 * ["C4", "D4", "E4", "F4", "G4", "A4", "B4"].map((n) => solfege(n, "C major"));
 * // => ["do", "re", "mi", "fa", "sol", "la", "ti"]
 * solfege("F#4", "C major"); // => "fi"
 * solfege("Gb4", "C major"); // => "se"
 * solfege("C5", "A minor"); // => "me"
 * solfege("C5", "A minor", { minor: "la" }); // => "do"
 * solfege("A4", "A minor", { minor: "la" }); // => "la"
 * ```
 */
export function solfege(
  input: NoteInput,
  k: KeyLike,
  options: SolfegeOptions = {}
): string {
  const note = Note.from(input);
  const key = Key.from(k);
  let tonic = key.tonic;
  if (key.mode === "minor" && (options.minor ?? "do") === "la") {
    tonic = key.relative().tonic;
  }
  const degree = (((note.step - tonic.step) % 7) + 7) % 7;
  const semitones = (((chroma(note) - chroma(tonic)) % 12) + 12) % 12;
  let shift = semitones - (MAJOR_SEMITONES[degree] as number);
  if (shift > 6) shift -= 12;
  if (shift < -6) shift += 12;
  const row = SYLLABLES[degree] as readonly [string, string, string];
  if (shift >= -1 && shift <= 1) return row[shift + 1] as string;
  const base = row[1];
  return `${base}${shift > 0 ? "#".repeat(shift) : "b".repeat(-shift)}`;
}
