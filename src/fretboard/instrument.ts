/**
 * Fretted instruments as plain data: open-string pitches, a fret count, and a
 * capo. Strings are indexed from 0 in physical order, starting with the
 * string that is lowest on a standard guitar (string 6, low E) and ending
 * with the highest (string 1, high E). Re-entrant tunings keep that physical
 * order, so ukulele index 0 is its high G string.
 *
 * Fret numbers are counted from the capo: with a capo on fret 3, fret 0 is
 * the capoed open string and fret 2 is the fifth fret of the neck.
 */

import { Note, type NoteInput, type NoteLike } from "../note/note.js";

/** Anything accepted as one open-string pitch. */
export type StringPitchInput = NoteInput;

/** A fretted instrument: open-string pitches, frets, and capo. */
export interface FrettedInstrument {
  /** Display name, e.g. `"guitar"` or `"custom"`. */
  readonly name: string;
  /** Open-string pitches without the capo, in physical order (index 0 is
   * the string nearest the player's chin). */
  readonly strings: readonly Note[];
  /** Number of frets on the neck. */
  readonly frets: number;
  /** Capo fret on the neck; `0` for no capo. */
  readonly capo: number;
  /** Per string, the neck fret where the string starts. `0` for full-length
   * strings; `5` for the banjo's short fifth string, whose first fret is
   * neck fret 6. */
  readonly startFrets: readonly number[];
}

/** A plain description of an instrument, for {@link fretted}. */
export interface FrettedSpec {
  readonly name?: string;
  /** Open-string pitches in physical order, as an array or a
   * space-separated string such as `"D2 A2 D3 G3 A3 D4"`. */
  readonly strings: readonly StringPitchInput[] | string;
  readonly frets?: number;
  readonly capo?: number;
  readonly startFrets?: readonly number[];
}

/** A place on the fretboard. `string` is the 0-based physical index and
 * `fret` counts from the capo (`0` is open). */
export interface FretPosition {
  readonly string: number;
  readonly fret: number;
  readonly note: Note;
}

/** Names of the built-in tunings in {@link FRETTED_TUNINGS}. */
export type FrettedPreset =
  | "guitar"
  | "guitar-drop-d"
  | "guitar-dadgad"
  | "guitar-open-g"
  | "guitar-open-d"
  | "guitar-7-string"
  | "bass"
  | "bass-5-string"
  | "ukulele"
  | "ukulele-baritone"
  | "mandolin"
  | "banjo";

/** A built-in tuning as plain data. */
export interface FrettedTuning {
  readonly strings: readonly string[];
  readonly frets: number;
  readonly startFrets?: readonly number[];
}

/**
 * The built-in tunings, open strings in physical order. Mandolin courses
 * count as single strings. The banjo is the five-string banjo in open G,
 * with its short fifth string first.
 *
 * @example
 * ```ts
 * import { FRETTED_TUNINGS } from "musictheoryjs/fretboard";
 * FRETTED_TUNINGS["guitar-drop-d"].strings.join(" "); // => "D2 A2 D3 G3 B3 E4"
 * FRETTED_TUNINGS.ukulele.strings.join(" "); // => "G4 C4 E4 A4"
 * ```
 */
export const FRETTED_TUNINGS: Readonly<Record<FrettedPreset, FrettedTuning>> = {
  guitar: { strings: ["E2", "A2", "D3", "G3", "B3", "E4"], frets: 22 },
  "guitar-drop-d": {
    strings: ["D2", "A2", "D3", "G3", "B3", "E4"],
    frets: 22,
  },
  "guitar-dadgad": {
    strings: ["D2", "A2", "D3", "G3", "A3", "D4"],
    frets: 22,
  },
  "guitar-open-g": {
    strings: ["D2", "G2", "D3", "G3", "B3", "D4"],
    frets: 22,
  },
  "guitar-open-d": {
    strings: ["D2", "A2", "D3", "F#3", "A3", "D4"],
    frets: 22,
  },
  "guitar-7-string": {
    strings: ["B1", "E2", "A2", "D3", "G3", "B3", "E4"],
    frets: 24,
  },
  bass: { strings: ["E1", "A1", "D2", "G2"], frets: 20 },
  "bass-5-string": { strings: ["B0", "E1", "A1", "D2", "G2"], frets: 24 },
  ukulele: { strings: ["G4", "C4", "E4", "A4"], frets: 18 },
  "ukulele-baritone": { strings: ["D3", "G3", "B3", "E4"], frets: 19 },
  mandolin: { strings: ["G3", "D4", "A4", "E5"], frets: 20 },
  banjo: {
    strings: ["G4", "D3", "G3", "B3", "D4"],
    frets: 22,
    startFrets: [5, 0, 0, 0, 0],
  },
};

function isPreset(name: string): name is FrettedPreset {
  return Object.hasOwn(FRETTED_TUNINGS, name);
}

function checkFretCount(frets: number): void {
  if (!Number.isInteger(frets) || frets < 1) {
    throw new RangeError(`fret count must be a positive integer, got ${frets}`);
  }
}

function checkCapo(capo: number, frets: number): void {
  if (!Number.isInteger(capo) || capo < 0 || capo >= frets) {
    throw new RangeError(
      `capo must be an integer from 0 to ${frets - 1}, got ${capo}`
    );
  }
}

function parseStrings(
  input: readonly StringPitchInput[] | string
): readonly Note[] {
  const list =
    typeof input === "string"
      ? input.split(/\s+/).filter((s) => s !== "")
      : input;
  if (list.length === 0) {
    throw new RangeError("a fretted instrument needs at least one string");
  }
  return list.map((p) => {
    if (typeof p === "string" && !/\d/.test(p)) {
      throw new RangeError(`open string "${p}" needs an octave, e.g. "${p}2"`);
    }
    return Note.from(p);
  });
}

/**
 * Build a {@link FrettedInstrument} from a preset name, an array of open
 * strings, a {@link FrettedSpec}, or an existing instrument. `options.capo`
 * and `options.frets` override the input's values.
 * @throws {RangeError} for an unknown preset, no strings, an open string
 *   without an octave, or a fret count or capo out of range.
 *
 * @example
 * ```ts
 * import { fretted } from "musictheoryjs/fretboard";
 * fretted("guitar").strings.map(String); // => ["E2","A2","D3","G3","B3","E4"]
 * fretted(["C2", "G2", "D3", "A3"]).frets; // => 22
 * fretted("guitar", { capo: 2 }).capo; // => 2
 * fretted("lute"); // => throws "unknown fretted preset"
 * ```
 */
export function fretted(
  input:
    | FrettedPreset
    | FrettedInstrument
    | FrettedSpec
    | readonly StringPitchInput[],
  options: { capo?: number; frets?: number; name?: string } = {}
): FrettedInstrument {
  let name: string;
  let strings: readonly Note[];
  let frets: number;
  let capo: number;
  let startFrets: readonly number[] | undefined;
  if (typeof input === "string") {
    if (!isPreset(input)) {
      throw new RangeError(`unknown fretted preset "${input}"`);
    }
    const t = FRETTED_TUNINGS[input];
    name = input;
    strings = parseStrings(t.strings);
    frets = t.frets;
    capo = 0;
    startFrets = t.startFrets;
  } else if (Array.isArray(input)) {
    name = "custom";
    strings = parseStrings(input as readonly StringPitchInput[]);
    frets = 22;
    capo = 0;
  } else {
    const spec = input as FrettedSpec;
    name = spec.name ?? "custom";
    strings = parseStrings(spec.strings);
    frets = spec.frets ?? 22;
    capo = spec.capo ?? 0;
    startFrets = spec.startFrets;
  }
  if (options.frets !== undefined) frets = options.frets;
  if (options.capo !== undefined) capo = options.capo;
  if (options.name !== undefined) name = options.name;
  checkFretCount(frets);
  checkCapo(capo, frets);
  const starts = startFrets ?? strings.map(() => 0);
  if (starts.length !== strings.length) {
    throw new RangeError(
      `startFrets has ${starts.length} entries for ${strings.length} strings`
    );
  }
  for (const s of starts) {
    if (!Number.isInteger(s) || s < 0 || s >= frets) {
      throw new RangeError(
        `start fret must be from 0 to ${frets - 1}, got ${s}`
      );
    }
  }
  return { name, strings, frets, capo, startFrets: starts };
}

/** Accept a preset name wherever an instrument is expected. */
export type FrettedLike =
  | FrettedPreset
  | FrettedInstrument
  | FrettedSpec
  | readonly StringPitchInput[];

/** @internal Normalise an instrument argument. */
export function asFretted(input: FrettedLike | undefined): FrettedInstrument {
  if (input === undefined) return fretted("guitar");
  if (
    typeof input === "object" &&
    !Array.isArray(input) &&
    "startFrets" in input &&
    "capo" in input &&
    Array.isArray((input as FrettedInstrument).strings) &&
    (input as FrettedInstrument).strings.every((s) => s instanceof Note)
  ) {
    return input as FrettedInstrument;
  }
  return fretted(input);
}

/** @internal The highest fret playable above the capo. */
export function topFret(inst: FrettedInstrument): number {
  return inst.frets - inst.capo;
}

/** @internal The lowest fretted (non-open) fret on a string, counted from
 * the capo; frets below it do not exist on that string. */
export function firstFret(inst: FrettedInstrument, string: number): number {
  const start = (inst.startFrets[string] as number) - inst.capo;
  return start > 0 ? start + 1 : 1;
}

/** @internal MIDI number of a string with the capo applied, at fret 0. */
export function openMidi(inst: FrettedInstrument, string: number): number {
  return (inst.strings[string] as Note).midi + inst.capo;
}

/** @internal MIDI number at (string, fret), assuming the place exists. */
export function midiAt(
  inst: FrettedInstrument,
  string: number,
  fret: number
): number {
  if (fret === 0) return openMidi(inst, string);
  const start = Math.max(0, (inst.startFrets[string] as number) - inst.capo);
  return openMidi(inst, string) + fret - start;
}

function checkString(inst: FrettedInstrument, string: number): void {
  if (
    !Number.isInteger(string) ||
    string < 0 ||
    string >= inst.strings.length
  ) {
    throw new RangeError(
      `string index must be from 0 to ${inst.strings.length - 1}, got ${string}`
    );
  }
}

/**
 * The open strings as they sound, capo included, in physical order.
 *
 * @example
 * ```ts
 * import { fretted, openStrings } from "musictheoryjs/fretboard";
 * openStrings(fretted("guitar", { capo: 2 })).map(String); // => ["F#2","B2","E3","A3","C#4","F#4"]
 * ```
 */
export function openStrings(instrument: FrettedLike): Note[] {
  const inst = asFretted(instrument);
  return inst.strings.map((s, i) =>
    inst.capo === 0 ? s : Note.fromMidi(openMidi(inst, i))
  );
}

/**
 * The note at a string and fret (fret counted from the capo). Spelled with
 * sharps unless `prefer` is `"flat"`; an open string without a capo keeps
 * the tuning's own spelling.
 * @throws {RangeError} when the string or fret does not exist.
 *
 * @example
 * ```ts
 * import { fretNote } from "musictheoryjs/fretboard";
 * fretNote("guitar", 5, 3).toString(); // => "G4"
 * fretNote("guitar", 1, 1, "flat").toString(); // => "Bb2"
 * fretNote("banjo", 0, 7).toString(); // => "A4"
 * fretNote("banjo", 0, 3); // => throws "below the start"
 * fretNote("guitar", 6, 0); // => throws "string index"
 * ```
 */
export function fretNote(
  instrument: FrettedLike,
  string: number,
  fret: number,
  prefer: "sharp" | "flat" = "sharp"
): Note {
  const inst = asFretted(instrument);
  checkString(inst, string);
  const top = topFret(inst);
  if (!Number.isInteger(fret) || fret < 0 || fret > top) {
    throw new RangeError(
      `fret must be an integer from 0 to ${top}, got ${fret}`
    );
  }
  if (fret !== 0 && fret < firstFret(inst, string)) {
    throw new RangeError(
      `fret ${fret} is below the start of string ${string} (first fret ${firstFret(inst, string)})`
    );
  }
  if (fret === 0 && inst.capo === 0) return inst.strings[string] as Note;
  return Note.fromMidi(midiAt(inst, string, fret), prefer);
}

/** @internal Spell a MIDI number with a given pitch's letter and accidental. */
export function spellAs(midi: number, like: Note): Note {
  const octave = Math.round((midi - like.midi) / 12) + like.octave;
  return new Note({ step: like.step, alteration: like.alteration, octave });
}

/**
 * Every place a note can be played, ordered by string then fret. A note
 * with an octave (`"G3"`) matches that pitch only; a bare pitch class
 * (`"G"`), or `options.pitchClass`, matches every octave. Positions keep
 * the input's spelling.
 * @throws {RangeError} when `maxFret` is negative or not an integer.
 *
 * @example
 * ```ts
 * import { fretPositions } from "musictheoryjs/fretboard";
 * fretPositions("guitar", "E4").map((p) => [p.string, p.fret]); // => [[1,19],[2,14],[3,9],[4,5],[5,0]]
 * fretPositions("guitar", "E4", { maxFret: 9 }).length; // => 3
 * fretPositions("ukulele", "C", { maxFret: 5 }).map((p) => p.note.toString()); // => ["C5","C4","C5"]
 * ```
 */
export function fretPositions(
  instrument: FrettedLike,
  pitch: NoteInput,
  options: { pitchClass?: boolean; maxFret?: number; minFret?: number } = {}
): FretPosition[] {
  const inst = asFretted(instrument);
  const top = Math.min(options.maxFret ?? topFret(inst), topFret(inst));
  if (!Number.isInteger(top) || top < 0) {
    throw new RangeError(`maxFret must be a non-negative integer, got ${top}`);
  }
  const minFret = options.minFret ?? 0;
  const byClass =
    options.pitchClass === true ||
    (typeof pitch === "string" && !/\d/.test(pitch)) ||
    (typeof pitch === "object" &&
      !(pitch instanceof Note) &&
      (pitch as NoteLike).octave === undefined);
  const target = Note.from(pitch);
  const out: FretPosition[] = [];
  for (let s = 0; s < inst.strings.length; s++) {
    const first = firstFret(inst, s);
    for (let f = minFret; f <= top; f++) {
      if (f !== 0 && f < first) continue;
      const m = midiAt(inst, s, f);
      const hit = byClass
        ? (((m - target.midi) % 12) + 12) % 12 === 0
        : m === target.midi;
      if (hit) out.push({ string: s, fret: f, note: spellAs(m, target) });
    }
  }
  return out;
}
