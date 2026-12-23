/**
 * Note names in other naming systems: German (H for B, B for B♭, Fis, Es)
 * and fixed-do solfège as used in Romance-language countries (Do, Ré, Sol♯,
 * Si♭). For movable-do syllables relative to a key, see `solfege` in the
 * key module.
 */

import type { SpelledPitch, Step } from "../pitch/spelled.js";
import { Note, type NoteInput } from "./note.js";

/** A note-naming system. */
export type NoteNameSystem = "english" | "german" | "solfege";

/** Options for {@link formatNoteIn}. */
export interface NoteNameOptions {
  /** Include the octave number. Default true. */
  readonly octave?: boolean;
  /** Solfège only: `♯`/`♭` instead of `#`/`b`. Default false. */
  readonly unicodeAccidentals?: boolean;
}

const ENGLISH = ["C", "D", "E", "F", "G", "A", "B"] as const;
const SOLFEGE = ["Do", "Re", "Mi", "Fa", "Sol", "La", "Si"] as const;

function germanName(step: Step, alteration: number): string {
  if (step === 6) {
    // B natural is H; B flat is B; further flats build on H (Heses).
    if (alteration === 0) return "H";
    if (alteration === -1) return "B";
    if (alteration > 0) return `H${"is".repeat(alteration)}`;
    return `H${"es".repeat(-alteration)}`;
  }
  const letter = ENGLISH[step] as string;
  if (alteration >= 0) return `${letter}${"is".repeat(alteration)}`;
  // E and A drop the e: Es, As (and Eses, Asas).
  if (step === 2) return `Es${"es".repeat(-alteration - 1)}`;
  if (step === 5) return `As${"as".repeat(-alteration - 1)}`;
  return `${letter}${"es".repeat(-alteration)}`;
}

function accidentalText(alteration: number, unicode: boolean): string {
  if (alteration > 0) return (unicode ? "♯" : "#").repeat(alteration);
  if (alteration < 0) return (unicode ? "♭" : "b").repeat(-alteration);
  return "";
}

/**
 * A note's name in a naming system: `"english"` (`F#4`), `"german"`
 * (`Fis4`; `H` is B and `B` is B♭), or `"solfege"`, fixed-do as in French,
 * Italian, and Spanish (`Fa#4`, `Si♭`).
 *
 * @example
 * ```ts
 * import { formatNoteIn } from "musictheoryjs";
 * formatNoteIn("Bb3", "german"); // => "B3"
 * formatNoteIn("B3", "german"); // => "H3"
 * formatNoteIn("F#4", "german", { octave: false }); // => "Fis"
 * formatNoteIn("Eb4", "german", { octave: false }); // => "Es"
 * formatNoteIn("Ab4", "german", { octave: false }); // => "As"
 * formatNoteIn("G#4", "solfege"); // => "Sol#4"
 * formatNoteIn("Bb4", "solfege", { octave: false, unicodeAccidentals: true }); // => "Si♭"
 * ```
 */
export function formatNoteIn(
  input: NoteInput,
  system: NoteNameSystem,
  options: NoteNameOptions = {}
): string {
  const note = Note.from(input);
  const octave = options.octave === false ? "" : String(note.octave);
  switch (system) {
    case "english":
      return note.toString({
        octave: options.octave !== false,
        ...(options.unicodeAccidentals ? { unicodeAccidentals: true } : {}),
      });
    case "german":
      return `${germanName(note.step, note.alteration)}${octave}`;
    case "solfege":
      return `${SOLFEGE[note.step] as string}${accidentalText(note.alteration, options.unicodeAccidentals ?? false)}${octave}`;
    default:
      throw new RangeError(`unknown note-name system: "${String(system)}"`);
  }
}

let germanTable: Map<string, SpelledPitch> | null = null;

function germanLookup(): Map<string, SpelledPitch> {
  if (germanTable === null) {
    germanTable = new Map();
    for (let step = 0; step < 7; step++) {
      for (let alteration = -2; alteration <= 2; alteration++) {
        germanTable.set(germanName(step as Step, alteration).toLowerCase(), {
          step: step as Step,
          alteration,
          octave: 4,
        });
      }
    }
    // Common alternative spellings.
    germanTable.set("es", { step: 2, alteration: -1, octave: 4 });
    germanTable.set("bes", { step: 6, alteration: -2, octave: 4 });
  }
  return germanTable;
}

const SOLFEGE_STEPS: Readonly<Record<string, Step>> = {
  do: 0,
  ut: 0,
  re: 1,
  ré: 1,
  mi: 2,
  fa: 3,
  sol: 4,
  so: 4,
  la: 5,
  si: 6,
  ti: 6,
};

/**
 * Read a note name written in a naming system (see {@link formatNoteIn}).
 * Case doesn't matter; the octave defaults to 4.
 * @throws {SyntaxError} when the name is not a note in that system.
 *
 * @example
 * ```ts
 * import { parseNoteIn } from "musictheoryjs";
 * parseNoteIn("H3", "german").toString(); // => "B3"
 * parseNoteIn("B", "german").toString(); // => "Bb4"
 * parseNoteIn("fis", "german").toString(); // => "F#4"
 * parseNoteIn("Sol#5", "solfege").toString(); // => "G#5"
 * parseNoteIn("Ré♭", "solfege").toString(); // => "Db4"
 * parseNoteIn("Hx", "german"); // => throws "not a german note name"
 * ```
 */
export function parseNoteIn(name: string, system: NoteNameSystem): Note {
  const fail = (): never => {
    throw new SyntaxError(`"${name}" is not a ${system} note name`);
  };
  const match = /^\s*(.*?)(-?\d+)?\s*$/u.exec(name);
  const body = (match?.[1] ?? "").trim();
  const octave = match?.[2] === undefined ? 4 : Number(match[2]);
  if (body === "") return fail();
  if (system === "english") return Note.from(`${body}${octave}`);
  if (system === "german") {
    const pitch = germanLookup().get(body.toLowerCase());
    return pitch === undefined ? fail() : Note.of({ ...pitch, octave });
  }
  if (system === "solfege") {
    const m = /^([a-zé]+?)(#{1,2}|x|♯{1,2}|b{1,2}|♭{1,2})?$/iu.exec(body);
    const step = m ? SOLFEGE_STEPS[(m[1] as string).toLowerCase()] : undefined;
    if (m === null || step === undefined) return fail();
    const acc = m[2] ?? "";
    const alteration =
      acc === "x" ? 2 : /[#♯]/u.test(acc) ? [...acc].length : -[...acc].length;
    return Note.of({ step, alteration, octave });
  }
  throw new RangeError(`unknown note-name system: "${String(system)}"`);
}
