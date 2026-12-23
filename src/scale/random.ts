/**
 * Random notes, chords, and scales for ear trainers and exercises,
 * reproducible from a seed — see `seededRandom` in the collection module.
 *
 * Every picker takes `seed` (a fresh generator per call) or `rng` (a shared
 * generator, so successive calls continue one sequence). Chord qualities and
 * scale templates come from the live dictionaries, so types registered at
 * runtime can be drawn too.
 */

import { Chord } from "../chord/chord.js";
import { CHORD_QUALITIES, type ChordQuality } from "../chord/templates.js";
import { type RandomOptions, pick, resolveRng } from "../collection/random.js";
import { type TagQuery, matchesTags } from "../collection/tags.js";
import {
  type EnharmonicPreference,
  Note,
  type NoteInput,
  type NoteLike,
} from "../note/note.js";
import { noteRange } from "../note/range.js";
import { scaleChord } from "./harmony.js";
import { scaleRange } from "./range.js";
import { Scale, type ScaleLike } from "./scale.js";
import { scaleTags } from "./tags.js";
import {
  SCALE_DEFINITIONS,
  type ScaleName,
  scaleTemplate,
} from "./templates.js";

/** The twelve roots as chord charts usually spell them. */
const COMMON_ROOTS = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "F#",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];

/** Options for {@link randomNote} and {@link randomNotes}. */
export interface RandomNoteOptions extends RandomOptions {
  /** Lowest note, inclusive. Default `"C4"`. */
  readonly low?: NoteInput;
  /** Highest note, inclusive. Default `"B4"`. */
  readonly high?: NoteInput;
  /** Only notes of this scale, spelled as the scale spells them. */
  readonly scale?: ScaleLike;
  /** Spelling for black keys when no scale is given. Default `"sharp"`. */
  readonly prefer?: EnharmonicPreference;
}

function noteCandidates(options: RandomNoteOptions): Note[] {
  const low = Note.from(options.low ?? "C4");
  const high = Note.from(options.high ?? "B4");
  if (low.compareTo(high) > 0) {
    throw new RangeError(
      `random note range is empty: low ${low.toString()} is above high ${high.toString()}`
    );
  }
  const candidates =
    options.scale !== undefined
      ? scaleRange(options.scale, low, high)
      : noteRange(low, high, { prefer: options.prefer ?? "sharp" });
  if (candidates.length === 0) {
    throw new RangeError(
      `no scale notes between ${low.toString()} and ${high.toString()}`
    );
  }
  return candidates;
}

/**
 * A random note between `low` and `high` (inclusive), optionally limited to
 * a scale.
 * @throws {RangeError} when the range is empty or holds no scale notes.
 *
 * @example
 * ```ts
 * import { randomNote, scaleContains } from "musictheoryjs";
 * randomNote({ seed: 9 }).toString() === randomNote({ seed: 9 }).toString(); // => true
 * randomNote({ low: "C4", high: "C4" }).toString(); // => "C4"
 * scaleContains("D major", randomNote({ scale: "D major", seed: 2 })); // => true
 * randomNote({ low: "C#4", high: "C#4", prefer: "flat" }).toString(); // => "Db4"
 * ```
 */
export function randomNote(options: RandomNoteOptions = {}): Note {
  return pick(noteCandidates(options), resolveRng(options));
}

/**
 * `count` random notes drawn from one generator, so the whole list is
 * reproducible from a single seed. Notes may repeat.
 * @throws {RangeError} when `count` is not a non-negative integer, or the
 *   range is empty.
 *
 * @example
 * ```ts
 * import { randomNotes } from "musictheoryjs";
 * randomNotes(4, { scale: "C major", seed: 1 }).length; // => 4
 * randomNotes(4, { seed: "quiz" }).map(String).join() === randomNotes(4, { seed: "quiz" }).map(String).join(); // => true
 * ```
 */
export function randomNotes(
  count: number,
  options: RandomNoteOptions = {}
): Note[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(
      `note count must be a non-negative integer, got ${count}`
    );
  }
  const candidates = noteCandidates(options);
  const rng = resolveRng(options);
  return Array.from({ length: count }, () => pick(candidates, rng));
}

/** Options for {@link randomChord}. */
export interface RandomChordOptions extends RandomOptions {
  /** Roots to choose from. Default: the twelve roots spelled as charts
   * usually write them (C, D♭, D, E♭, E, F, F♯, G, A♭, A, B♭, B). */
  readonly roots?: readonly NoteInput[];
  /** Octave for string roots without one. Default 4. */
  readonly octave?: number;
  /** Qualities to choose from. Default: every quality in the chord
   * dictionary. */
  readonly qualities?: readonly ChordQuality[];
  /** Draw a diatonic chord of this scale instead (random degree). */
  readonly scale?: ScaleLike;
  /** With `scale`, build seventh chords rather than triads. */
  readonly seventh?: boolean;
}

function rootAt(root: NoteInput, octave: number): Note {
  if (typeof root === "string" && !/\d/.test(root)) {
    return Note.from(root).withOctave(octave);
  }
  return Note.from(root);
}

/**
 * A random chord: a random root and quality, or with `scale`, a random
 * diatonic chord of that scale.
 * @throws {RangeError} when `roots` or `qualities` is empty, or a quality
 *   is unknown.
 *
 * @example
 * ```ts
 * import { randomChord } from "musictheoryjs";
 * randomChord({ seed: 4 }).toString() === randomChord({ seed: 4 }).toString(); // => true
 * randomChord({ roots: ["G"], qualities: ["dom7"] }).toString(); // => "G7"
 * ["C","Dm","Em","F","G","Am","Bdim"].includes(randomChord({ scale: "C major", seed: 8 }).toString()); // => true
 * randomChord({ roots: ["A"], qualities: ["min"], octave: 3 }).root.toString(); // => "A3"
 * ```
 */
export function randomChord(options: RandomChordOptions = {}): Chord {
  const rng = resolveRng(options);
  if (options.scale !== undefined) {
    const theScale = Scale.from(options.scale);
    const degree = 1 + Math.floor(rng() * theScale.size);
    return scaleChord(
      theScale,
      degree,
      options.seventh === undefined ? {} : { seventh: options.seventh }
    );
  }
  const root = rootAt(
    pick(options.roots ?? COMMON_ROOTS, rng),
    options.octave ?? 4
  );
  const quality = pick(options.qualities ?? CHORD_QUALITIES, rng);
  return Chord.of(root, quality);
}

/** Options for {@link randomScale}. */
export interface RandomScaleOptions extends RandomOptions {
  /** Tonics to choose from. Default: the same twelve as
   * {@link randomChord}. */
  readonly tonics?: readonly NoteInput[];
  /** Octave for string tonics without one. Default 4. */
  readonly octave?: number;
  /** Templates to choose from. Default: every scale in the dictionary. */
  readonly names?: readonly ScaleName[];
  /** Limit the default pool to scales matching this tag query. */
  readonly tags?: TagQuery;
}

/**
 * A random scale: a random tonic and template, optionally limited to given
 * names or to a tag query (`tags: "pentatonic"`).
 * @throws {RangeError} when no template or tonic is left to choose from.
 *
 * @example
 * ```ts
 * import { randomScale, scaleTags } from "musictheoryjs";
 * randomScale({ seed: 5 }).noteNames().join() === randomScale({ seed: 5 }).noteNames().join(); // => true
 * randomScale({ tonics: ["D"], names: ["dorian"] }).noteNames(); // => ["D4","E4","F4","G4","A4","B4","C5"]
 * scaleTags(randomScale({ tags: "pentatonic", seed: 1 }).name ?? "").includes("pentatonic"); // => true
 * ```
 */
export function randomScale(options: RandomScaleOptions = {}): Scale {
  const rng = resolveRng(options);
  const names =
    options.names ??
    SCALE_DEFINITIONS.filter(
      (def) =>
        options.tags === undefined ||
        matchesTags(scaleTags(def.name), options.tags)
    ).map((def) => def.name);
  if (names.length === 0) {
    throw new RangeError("no scale templates match the given names or tags");
  }
  const tonic = rootAt(
    pick(options.tonics ?? COMMON_ROOTS, rng),
    options.octave ?? 4
  );
  const name = pick(names, rng);
  return new Scale(tonic, scaleTemplate(name), name);
}
