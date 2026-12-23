/**
 * Nashville number charts: chords written as scale degrees of the key, so a
 * chart transposes by changing one letter at the top.
 *
 * A number is an optional accidental, a degree 1–7, a chord-symbol suffix,
 * and an optional slash bass: `1`, `4`, `6m`, `2m7`, `b7`, `5sus4`, `5/7`.
 * Degrees and accidentals are measured against the major scale on the key's
 * tonic, and the tonic is always 1 — so in A minor the chords read `1m`,
 * `4m`, `5`, `b3`, `b6`, `b7`. A slash bass is a degree of the key too:
 * `5/7` in C major is G with B in the bass.
 *
 * Suffixes come from the chord dictionary, the same ones chord symbols use
 * (`m`, `7`, `maj7`, `m7b5`, `dim`, `sus4`, `-7`, `ø`, …).
 */

import { detectQuality } from "../chord/analysis.js";
import { Chord, type ChordLike } from "../chord/chord.js";
import { normalizeChordQuality } from "../chord/parse.js";
import { CHORD_SUFFIXES, type ChordQuality } from "../chord/templates.js";
import { transpose } from "../interval/interval.js";
import { mod } from "../math/index.js";
import { Note, type NoteInput, type NoteLike } from "../note/note.js";
import { tryParseNote } from "../pitch/parse.js";
import { STEP_SEMITONES } from "../pitch/spelled.js";
import { Key, type KeyLike } from "./key.js";

/** A scale degree of the key's major scale, with an accidental. */
export interface NashvilleDegree {
  /** 1–7. */
  readonly degree: number;
  /** Accidental against the major scale: `b7` → -1, `#4` → 1. */
  readonly alteration: number;
}

/** A parsed Nashville number. */
export interface NashvilleNumber extends NashvilleDegree {
  /** Canonical spelling, e.g. `"2m7"`, `"b7"`, `"5/7"`. */
  readonly symbol: string;
  /** Canonical chord quality. */
  readonly quality: ChordQuality;
  /** The slash bass as a degree of the key, or `null`. */
  readonly bass: NashvilleDegree | null;
}

/** A Nashville number resolved in a key. */
export interface NashvilleChord {
  readonly number: NashvilleNumber;
  /** The chord, root in octave 4, carrying the slash bass when there is
   * one (`5/7` in C is `G/B`). */
  readonly chord: Chord;
  /** The slash bass note (octave 3), or `null` when there is none — the
   * same note as `chord.bass`. */
  readonly bass: Note | null;
}

/** A chord to chart: a chord on its own, or a chord with a separate bass. */
export type NashvilleInput =
  | ChordLike
  | { readonly chord: ChordLike; readonly bass?: NoteInput };

const NUMBER_PATTERN = /^([#b♯♭]*)([1-7])(.*)$/u;
const BASS_PATTERN = /^([#b♯♭]*)([1-7])$/u;

function accidentalCount(prefix: string): number {
  let n = 0;
  for (const ch of prefix) n += ch === "#" || ch === "♯" ? 1 : -1;
  return n;
}

function accidentalText(alteration: number): string {
  return alteration > 0 ? "#".repeat(alteration) : "b".repeat(-alteration);
}

function degreeText(d: NashvilleDegree): string {
  return `${accidentalText(d.alteration)}${d.degree}`;
}

function suffixOf(quality: ChordQuality): string {
  return CHORD_SUFFIXES[quality] ?? quality;
}

function build(
  degree: number,
  alteration: number,
  quality: ChordQuality,
  bass: NashvilleDegree | null
): NashvilleNumber {
  const head = `${accidentalText(alteration)}${degree}${suffixOf(quality)}`;
  return {
    symbol: bass === null ? head : `${head}/${degreeText(bass)}`,
    degree,
    alteration,
    quality,
    bass,
  };
}

/** Parse a head (no slash bass); `null` when it is not a number. */
function parseHead(input: string): NashvilleNumber | null {
  const m = NUMBER_PATTERN.exec(input);
  if (m === null) return null;
  const [, prefix = "", degree = "", suffix = ""] = m;
  // A prefix mixing sharps and flats ("#b4") is not a spelling anyone writes.
  if (/[#♯]/u.test(prefix) && /[b♭]/u.test(prefix)) return null;
  const quality = suffix === "" ? "maj" : normalizeChordQuality(suffix);
  if (quality === null) return null;
  return build(Number(degree), accidentalCount(prefix), quality, null);
}

/**
 * Parse one Nashville number, or return `null` when the input is not one.
 *
 * @example
 * ```ts
 * import { tryParseNashvilleNumber } from "musictheoryjs";
 * tryParseNashvilleNumber("2m7")?.quality; // => "min7"
 * tryParseNashvilleNumber("8"); // => null
 * tryParseNashvilleNumber("5zz"); // => null
 * ```
 */
export function tryParseNashvilleNumber(input: string): NashvilleNumber | null {
  const trimmed = input.trim();
  // The whole token first, so suffixes containing "/" ("16/9") still parse.
  const whole = parseHead(trimmed);
  if (whole !== null) return whole;
  const slash = trimmed.lastIndexOf("/");
  if (slash === -1) return null;
  const head = parseHead(trimmed.slice(0, slash));
  const bassMatch = BASS_PATTERN.exec(trimmed.slice(slash + 1));
  if (head === null || bassMatch === null) return null;
  const [, prefix = "", degree = ""] = bassMatch;
  if (/[#♯]/u.test(prefix) && /[b♭]/u.test(prefix)) return null;
  return build(head.degree, head.alteration, head.quality, {
    degree: Number(degree),
    alteration: accidentalCount(prefix),
  });
}

/**
 * Parse one Nashville number — key-independent. The `symbol` field is the
 * canonical spelling, so parsing and {@link formatNashvilleNumber}
 * round-trip.
 * @throws {SyntaxError} when the input is not a Nashville number.
 *
 * @example
 * ```ts
 * import { parseNashvilleNumber } from "musictheoryjs";
 * parseNashvilleNumber("b7").alteration; // => -1
 * parseNashvilleNumber("6m").quality; // => "min"
 * parseNashvilleNumber("5/7").bass; // => { degree: 7, alteration: 0 }
 * parseNashvilleNumber("2-7").symbol; // => "2m7"
 * parseNashvilleNumber("♭3").symbol; // => "b3"
 * parseNashvilleNumber("9"); // => throws "invalid Nashville number"
 * ```
 */
export function parseNashvilleNumber(input: string): NashvilleNumber {
  const parsed = tryParseNashvilleNumber(input);
  if (parsed === null) {
    throw new SyntaxError(
      `invalid Nashville number: "${input}" (expected forms like "1", "6m", "2m7", "b7", or "5/7")`
    );
  }
  return parsed;
}

/**
 * The canonical spelling of a Nashville number built or edited in code.
 *
 * @example
 * ```ts
 * import { formatNashvilleNumber } from "musictheoryjs";
 * formatNashvilleNumber({ degree: 5, alteration: 0, quality: "dom7", bass: { degree: 7, alteration: 0 } }); // => "57/7"
 * formatNashvilleNumber({ degree: 7, alteration: -1, quality: "maj", bass: null }); // => "b7"
 * ```
 */
export function formatNashvilleNumber(
  n: Omit<NashvilleNumber, "symbol"> & { readonly symbol?: string }
): string {
  return build(n.degree, n.alteration, n.quality, n.bass).symbol;
}

/** The note on a degree of the major scale of `tonic`, with an accidental. */
function noteOnDegree(tonic: Note, d: NashvilleDegree, octave: number): Note {
  if (!Number.isInteger(d.degree) || d.degree < 1 || d.degree > 7) {
    throw new RangeError(`Nashville degree must be 1–7, got ${d.degree}`);
  }
  const pitch = transpose(tonic, {
    steps: d.degree - 1,
    semitones: (STEP_SEMITONES[d.degree - 1] as number) + d.alteration,
  });
  return Note.of({ step: pitch.step, alteration: pitch.alteration, octave });
}

/** A note's degree (and accidental) against the major scale of `tonic`. */
function degreeOfNote(tonic: Note, note: Note): NashvilleDegree {
  const offset = mod(note.step - tonic.step, 7);
  const expected = mod(
    tonic.pitchClass + (STEP_SEMITONES[offset] as number),
    12
  );
  // Fold into -6..5 so B♭ in C reads as ♭7, not as a far-off sharp.
  const alteration = mod(note.pitchClass - expected + 6, 12) - 6;
  return { degree: offset + 1, alteration };
}

/**
 * Resolve a Nashville number in a key: the chord (root in octave 4) and the
 * slash bass, if any (octave 3).
 *
 * @example
 * ```ts
 * import { nashvilleToChord } from "musictheoryjs";
 * nashvilleToChord("2m7", "C major").chord.toString(); // => "Dm7"
 * nashvilleToChord("b7", "G major").chord.toString(); // => "F"
 * nashvilleToChord("5/7", "C major").bass?.toString(); // => "B3"
 * nashvilleToChord("5/7", "C major").chord.toString(); // => "G/B"
 * nashvilleToChord("1m", "A minor").chord.toString(); // => "Am"
 * nashvilleToChord("b3", "A minor").chord.toString(); // => "C"
 * ```
 */
export function nashvilleToChord(
  input: string | NashvilleNumber,
  k: KeyLike
): NashvilleChord {
  const number =
    typeof input === "string" ? parseNashvilleNumber(input) : input;
  const tonic = Key.from(k).tonic;
  const root = noteOnDegree(tonic, number, 4);
  const bass =
    number.bass === null ? null : noteOnDegree(tonic, number.bass, 3);
  const chord = Chord.of(root, number.quality);
  return {
    number,
    chord: bass === null ? chord : chord.withBass(bass),
    bass,
  };
}

/** A chord symbol with a slash bass ("G/B"), split; `null` when not one. */
function splitSlash(symbol: string): { chord: string; bass: Note } | null {
  const slash = symbol.lastIndexOf("/");
  if (slash === -1) return null;
  const bass = tryParseNote(symbol.slice(slash + 1).trim());
  if (bass === null) return null;
  return { chord: symbol.slice(0, slash), bass: Note.of(bass) };
}

/** Read a chart entry into a chord and an optional bass note. */
function readInput(input: NashvilleInput): { chord: Chord; bass: Note | null } {
  if (typeof input === "string") {
    const split = splitSlash(input);
    // "C6/9" has a slash but no bass note after it; such symbols fall
    // through to the chord parser whole.
    if (split !== null)
      return { chord: Chord.from(split.chord), bass: split.bass };
    return { chord: Chord.from(input), bass: null };
  }
  if (typeof input === "object" && input !== null && "chord" in input) {
    return {
      chord: Chord.from(input.chord),
      bass: input.bass === undefined ? null : Note.from(input.bass),
    };
  }
  const chord = Chord.from(input);
  // A chord that carries its own bass note (a slash chord) keeps it.
  const own = (chord as { readonly bass?: unknown }).bass;
  return { chord, bass: own instanceof Note ? own : null };
}

/**
 * The Nashville number of a chord in a key. Chord symbols with a slash bass
 * (`"G/B"`) and `{ chord, bass }` objects give slash numbers.
 * @throws {RangeError} when the chord's quality is not in the chord
 *   dictionary.
 *
 * @example
 * ```ts
 * import { chordToNashville } from "musictheoryjs";
 * chordToNashville("Dm7", "C major").symbol; // => "2m7"
 * chordToNashville("Bb", "C major").symbol; // => "b7"
 * chordToNashville("G/B", "C major").symbol; // => "5/7"
 * chordToNashville({ chord: "F", bass: "A" }, "C major").symbol; // => "4/6"
 * chordToNashville("E7", "A minor").symbol; // => "57"
 * ```
 */
export function chordToNashville(
  input: NashvilleInput,
  k: KeyLike
): NashvilleNumber {
  const { chord, bass } = readInput(input);
  const tonic = Key.from(k).tonic;
  const quality =
    chord.quality ?? detectQuality(chord.intervals.map((iv) => iv.semitones));
  if (quality === undefined) {
    throw new RangeError(
      `cannot chart ${chord.toString()}: its quality is not in the chord dictionary`
    );
  }
  const root = degreeOfNote(tonic, chord.root);
  return build(
    root.degree,
    root.alteration,
    quality,
    bass === null ? null : degreeOfNote(tonic, bass)
  );
}

/**
 * Write a progression as a Nashville number chart, space-separated.
 *
 * @example
 * ```ts
 * import { formatNashville } from "musictheoryjs";
 * formatNashville(["C", "F", "G/B", "Am", "Dm7", "Bb"], "C major"); // => "1 4 5/7 6m 2m7 b7"
 * formatNashville(["Am", "Dm", "E7", "C", "G"], "A minor"); // => "1m 4m 57 b3 b7"
 * ```
 */
export function formatNashville(
  chords: readonly NashvilleInput[],
  k: KeyLike
): string {
  const theKey = Key.from(k);
  return chords.map((c) => chordToNashville(c, theKey).symbol).join(" ");
}

/**
 * Parse a Nashville number chart into chords in a key. Numbers may be
 * separated by spaces, commas, or bar lines (`|`).
 * @throws {SyntaxError} naming the first token that is not a number.
 *
 * @example
 * ```ts
 * import { parseNashville } from "musictheoryjs";
 * const chart = parseNashville("1 4 5/7 6m 2m7 b7", "C major");
 * chart.map((c) => c.chord.toString()); // => ["C","F","G/B","Am","Dm7","Bb"]
 * chart[2].bass?.toString(); // => "B3"
 * parseNashville("1 | 4 | 5 | 1", "D major").map((c) => c.chord.toString()); // => ["D","G","A","D"]
 * parseNashville("1 x", "C major"); // => throws "invalid Nashville number"
 * ```
 */
export function parseNashville(chart: string, k: KeyLike): NashvilleChord[] {
  const theKey = Key.from(k);
  return chart
    .split(/[\s,|]+/u)
    .filter((t) => t.length > 0)
    .map((t) => nashvilleToChord(t, theKey));
}
