/**
 * Capo suggestions: where to put a capo so a song's chords use the easiest
 * shapes. Each capo position is scored by the sum of the best shape score
 * of every distinct chord (see {@link chordShapes}), plus 0.25 per capo
 * fret so a lower capo wins a tie.
 */

import { Chord, type ChordLike } from "../chord/chord.js";
import { CHORD_SUFFIXES } from "../chord/templates.js";
import { type KeyLike, key as asKey } from "../key/key.js";
import { Note } from "../note/note.js";
import { type FrettedLike, asFretted, fretted } from "./instrument.js";
import {
  type ChordShape,
  type ChordShapeOptions,
  chordShapes,
} from "./shapes.js";

/** One chord of a {@link CapoSuggestion}. */
export interface CapoChord {
  /** The chord as written, e.g. `"Eb"`. */
  readonly chord: string;
  /** The shape played behind the capo, e.g. `"D"` at capo 1. */
  readonly shape: string;
  /** The easiest voicing of that shape (frets counted from the capo). */
  readonly voicing: ChordShape;
}

/** A capo position and the shapes it calls for. */
export interface CapoSuggestion {
  readonly capo: number;
  /** The key the shapes are in, when a key was given. */
  readonly shapeKey?: string;
  readonly chords: readonly CapoChord[];
  /** Total difficulty; lower is easier. */
  readonly score: number;
}

/** Options for {@link suggestCapo}. */
export interface CapoOptions
  extends Omit<ChordShapeOptions, "instrument" | "limit" | "bass"> {
  /** Default standard guitar. Any capo on it is replaced. */
  readonly instrument?: FrettedLike;
  /** Highest capo fret to try. Default 7. */
  readonly maxCapo?: number;
  /** The song's key, to report the shape key at each capo. */
  readonly key?: KeyLike;
}

// Shape names use the spellings guitarists read: sharps for C#, F#, flats
// for Eb, Ab, Bb.
const SHAPE_NAMES = [
  "C",
  "C#",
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

function shapeRoot(note: Note, down: number): string {
  const pc = (((note.midi - down) % 12) + 12) % 12;
  return SHAPE_NAMES[pc] as string;
}

function chordName(
  c: Chord,
  root: string,
  bass: Note | undefined,
  down: number
): string {
  const suffix =
    c.quality !== undefined ? CHORD_SUFFIXES[c.quality] : `(${c.toString()})`;
  const slash = bass !== undefined ? `/${shapeRoot(bass, down)}` : "";
  return `${root}${suffix}${slash}`;
}

/**
 * Rank capo positions for a set of chords, easiest first. Positions where
 * some chord has no playable shape are left out.
 * @throws {RangeError} when no chords are given or `maxCapo` is out of range.
 *
 * @example
 * ```ts
 * import { suggestCapo } from "musictheoryjs/fretboard";
 * const best = suggestCapo(["Eb", "Ab", "Bb", "Cm"], { key: "Eb major" });
 * [1, 3].includes(best[0]?.capo ?? -1); // => true
 * suggestCapo(["Eb", "Ab", "Bb"]).find((s) => s.capo === 1)?.chords.map((c) => c.shape); // => ["D","G","A"]
 * suggestCapo(["Eb"], { key: "Eb major" }).find((s) => s.capo === 3)?.shapeKey; // => "C major"
 * suggestCapo(["G", "C", "D"])[0]?.capo; // => 0
 * ```
 */
export function suggestCapo(
  chords: readonly ChordLike[],
  options: CapoOptions = {}
): CapoSuggestion[] {
  if (chords.length === 0) {
    throw new RangeError("suggestCapo needs at least one chord");
  }
  const base = asFretted(options.instrument);
  const maxCapo = options.maxCapo ?? 7;
  if (!Number.isInteger(maxCapo) || maxCapo < 0 || maxCapo >= base.frets) {
    throw new RangeError(
      `maxCapo must be an integer from 0 to ${base.frets - 1}, got ${maxCapo}`
    );
  }
  const unique: { label: string; chord: Chord }[] = [];
  for (const c of chords) {
    const parsed = Chord.from(c);
    const label = typeof c === "string" ? c : parsed.toString();
    if (!unique.some((u) => u.label === label)) {
      unique.push({ label, chord: parsed });
    }
  }
  const songKey = options.key !== undefined ? asKey(options.key) : undefined;
  const { maxCapo: _m, key: _k, instrument: _i, ...shapeOptions } = options;
  const out: CapoSuggestion[] = [];
  for (let capo = 0; capo <= maxCapo; capo++) {
    const inst = fretted(base, { capo });
    let score = 0.25 * capo;
    const placed: CapoChord[] = [];
    let playable = true;
    for (const { label, chord } of unique) {
      const best = chordShapes(chord, {
        ...shapeOptions,
        instrument: inst,
        limit: 1,
      })[0];
      if (best === undefined) {
        playable = false;
        break;
      }
      score += best.score;
      const bass = (chord as { bass?: Note }).bass;
      placed.push({
        chord: label,
        shape: chordName(
          chord,
          shapeRoot(chord.root, capo),
          bass instanceof Note ? bass : undefined,
          capo
        ),
        voicing: best,
      });
    }
    if (!playable) continue;
    const suggestion: CapoSuggestion = {
      capo,
      chords: placed,
      score: Math.round(score * 1000) / 1000,
      ...(songKey !== undefined
        ? { shapeKey: `${shapeRoot(songKey.tonic, capo)} ${songKey.mode}` }
        : {}),
    };
    out.push(suggestion);
  }
  return out.sort((a, b) => a.score - b.score || a.capo - b.capo);
}
