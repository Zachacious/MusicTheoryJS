/**
 * Naming sonorities that are not (only) chords: set classes with
 * established names (the Viennese trichord, the mystic chord), famous
 * voicings (the So What chord, the Tristan chord), and tone clusters.
 * Every set also gets its Forte name, the standard label for a pitch-class
 * set with no other name.
 */

import { Note, type NoteInput } from "../note/note.js";
import { pcsetMask, pcsetPrimeForm, pcsetSize } from "../pitch/pcset.js";
import { chroma, pitchClass as pitchClassOf } from "../pitch/spelled.js";
import { forteName } from "./forte.js";

/** What {@link detectSonority} knows about a set of notes. */
export interface Sonority {
  /** Forte set-class name, e.g. `"3-5"`. */
  readonly forte: string;
  /** Prime form (Rahn), pitch classes from 0. */
  readonly primeForm: readonly number[];
  /** Established names that apply, most specific first; empty when none. */
  readonly names: readonly string[];
}

/** Names that belong to a whole set class (any transposition or
 * inversion), keyed by an example member so the Forte name is computed,
 * not typed in. */
const SET_CLASS_NAMES: readonly (readonly [string, readonly number[]])[] = [
  ["Viennese trichord", [0, 1, 6]],
  ["dream chord", [7, 0, 1, 2]],
  ["Petrushka chord", [0, 4, 7, 6, 10, 1]],
  ["mystic chord", [0, 6, 10, 4, 9, 2]],
  ["whole-tone collection", [0, 2, 4, 6, 8, 10]],
  ["octatonic collection", [0, 1, 3, 4, 6, 7, 9, 10]],
  ["hexatonic collection", [0, 1, 4, 5, 8, 9]],
  ["pentatonic collection", [0, 2, 4, 7, 9]],
  ["diatonic collection", [0, 2, 4, 5, 7, 9, 11]],
  ["aggregate", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
];

/** Names that belong to one voicing: semitones above the lowest note. */
const VOICING_NAMES: readonly (readonly [string, readonly number[]])[] = [
  ["So What chord", [0, 5, 10, 15, 19]],
  ["Tristan chord", [0, 6, 10, 15]],
  ["Farben chord", [0, 8, 11, 16, 21]],
  ["mu chord", [0, 2, 4, 7]],
];

let setClassByForte: Map<string, string[]> | null = null;

function setClassNames(): Map<string, string[]> {
  if (setClassByForte === null) {
    setClassByForte = new Map();
    for (const [name, pcs] of SET_CLASS_NAMES) {
      const key = forteName(pcsetMask(pcs));
      const list = setClassByForte.get(key) ?? [];
      list.push(name);
      setClassByForte.set(key, list);
    }
  }
  return setClassByForte;
}

/** True when the pitch classes form one unbroken chromatic run (circularly)
 * of three or more. */
function isChromaticCluster(mask: number): boolean {
  const size = pcsetSize(mask);
  if (size < 3 || size === 12) return false;
  for (let start = 0; start < 12; start++) {
    let run = 0;
    while (run < size && mask & (1 << ((start + run) % 12))) run++;
    if (run === size) return true;
  }
  return false;
}

/**
 * Name a set of notes as a sonority: its Forte set class and prime form,
 * plus any established names. Set-class names (the Viennese trichord, the
 * dream chord, the Petrushka chord, the mystic chord, the whole-tone and
 * octatonic collections, …) apply in any transposition or inversion;
 * voicing names (the So What chord, the Tristan chord, the Farben chord,
 * the mu chord) need the exact spacing above the lowest note. Three or more
 * adjacent semitones are a tone cluster.
 *
 * For readings as chords, see `detectChords`.
 *
 * @throws {RangeError} when given no notes.
 *
 * @example
 * ```ts
 * import { detectSonority } from "musictheoryjs";
 * detectSonority(["C4", "F#4", "B4"]).names; // => ["Viennese trichord"]
 * detectSonority(["E3", "A3", "D4", "G4", "B4"]).names; // => ["So What chord", "pentatonic collection"]
 * detectSonority(["C4", "C#4", "D4"]).names; // => ["tone cluster"]
 * detectSonority(["C4", "E4", "G4"]).forte; // => "3-11"
 * ```
 */
export function detectSonority(notes: ReadonlyArray<NoteInput>): Sonority {
  if (notes.length === 0) {
    throw new RangeError("detectSonority needs at least one note");
  }
  const parsed = notes.map((n) => Note.from(n));
  const mask = pcsetMask(parsed.map(pitchClassOf));
  const forte = forteName(mask);
  const names: string[] = [];

  const sorted = [...parsed].sort((a, b) => chroma(a) - chroma(b));
  const lowest = chroma(sorted[0] as Note);
  const spacing = [...new Set(sorted.map((n) => chroma(n) - lowest))];
  for (const [name, voicing] of VOICING_NAMES) {
    if (
      voicing.length === spacing.length &&
      voicing.every((v, i) => v === spacing[i])
    ) {
      names.push(name);
    }
  }
  if (isChromaticCluster(mask)) names.push("tone cluster");
  for (const name of setClassNames().get(forte) ?? []) names.push(name);

  return { forte, primeForm: pcsetPrimeForm(mask), names };
}
