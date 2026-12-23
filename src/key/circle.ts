/**
 * The circle of fifths: keys placed by their signatures.
 *
 * Every major key sits at a signed accidental count (sharps positive, flats
 * negative), and its relative minor shares that count. Moving one fifth up
 * adds a sharp (or removes a flat), so distances on the circle are
 * differences between signatures. Counts beyond ±7 are theoretical keys
 * (G♯ major needs eight sharps, one of them a double sharp); they are valid
 * here, and {@link practicalKey} gives the spelling musicians write instead.
 */

import {
  type RandomOptions,
  pick,
  randomInt,
  resolveRng,
} from "../collection/random.js";
import { mod } from "../math/index.js";
import { Note } from "../note/note.js";
import type { Step } from "../pitch/spelled.js";
import { Key, type KeyLike } from "./key.js";

/** A major key and its relative minor, which share a signature. */
export interface KeyPair {
  /** Signature: sharps positive, flats negative. */
  readonly count: number;
  readonly major: Key;
  readonly minor: Key;
}

/** One position on {@link circleOfFifths}. */
export interface CircleOfFifthsEntry extends KeyPair {
  /** 0 = C/A minor, then clockwise one fifth per position (0–11). */
  readonly position: number;
  /** The other practical spelling at this position (B/C♭, F♯/G♭, D♭/C♯),
   * or `null` where there is only one. */
  readonly enharmonic: KeyPair | null;
}

/** Steps of the letters in fifths order, starting from F. */
const FIFTHS_STEPS: readonly Step[] = [3, 0, 4, 1, 5, 2, 6];
/** Position of each letter (by step) on the line of fifths, C = 0. */
const STEP_FIFTHS: readonly number[] = [0, 2, 4, -1, 1, 3, 5];

/** The largest signature written in practice: seven sharps or flats. */
const PRACTICAL_LIMIT = 7;

function checkCount(count: number): void {
  if (!Number.isInteger(count)) {
    throw new RangeError(
      `key signature must be an integer count of sharps (positive) or flats (negative), got ${count}`
    );
  }
}

/** The note `fifths` perfect fifths from C on the line of fifths, octave 4. */
function noteAtFifths(fifths: number): Note {
  return Note.of({
    step: FIFTHS_STEPS[mod(fifths + 1, 7)] as Step,
    alteration: Math.floor((fifths + 1) / 7),
    octave: 4,
  });
}

/**
 * A key's signature as a signed count, computed from its tonic's place on
 * the line of fifths (no scale is built).
 */
function signatureCount(k: Key): number {
  const fifths = (STEP_FIFTHS[k.tonic.step] as number) + 7 * k.tonic.alteration;
  return k.mode === "major" ? fifths : fifths - 3;
}

function keyAt(count: number, mode: Key["mode"]): Key {
  return new Key(noteAtFifths(mode === "major" ? count : count + 3), mode);
}

/**
 * The major key and relative minor for a key signature: −3 (three flats) is
 * E♭ major and C minor. Counts beyond ±7 give theoretical keys (8 → G♯
 * major / E♯ minor).
 * @throws {RangeError} when `count` is not an integer.
 *
 * @example
 * ```ts
 * import { keyFromSignature } from "musictheoryjs";
 * keyFromSignature(-3).major.toString(); // => "Eb major"
 * keyFromSignature(-3).minor.toString(); // => "C minor"
 * keyFromSignature(2).minor.toString(); // => "B minor"
 * keyFromSignature(0).major.toString(); // => "C major"
 * keyFromSignature(8).major.toString(); // => "G# major"
 * keyFromSignature(-3).count; // => -3
 * ```
 */
export function keyFromSignature(count: number): KeyPair {
  checkCount(count);
  return { count, major: keyAt(count, "major"), minor: keyAt(count, "minor") };
}

/**
 * The signed signature count of a key — positive sharps, negative flats.
 * Unlike `Key.signature`, this does not build the scale, so it is cheap.
 *
 * @example
 * ```ts
 * import { keySignatureCount } from "musictheoryjs";
 * keySignatureCount("Eb major"); // => -3
 * keySignatureCount("f# minor"); // => 3
 * keySignatureCount("G# major"); // => 8
 * ```
 */
export function keySignatureCount(k: KeyLike): number {
  return signatureCount(Key.from(k));
}

/**
 * True when a key needs more than seven sharps or flats, so its signature
 * would contain double accidentals: G♯ major (eight sharps), F♭ major
 * (eight flats), A♯ major. C♯ major and A♯ minor (seven sharps) are not.
 *
 * @example
 * ```ts
 * import { isTheoreticalKey } from "musictheoryjs";
 * isTheoreticalKey("G# major"); // => true
 * isTheoreticalKey("C# major"); // => false
 * isTheoreticalKey("Fb major"); // => true
 * isTheoreticalKey("a# minor"); // => false
 * ```
 */
export function isTheoreticalKey(k: KeyLike): boolean {
  return Math.abs(signatureCount(Key.from(k))) > PRACTICAL_LIMIT;
}

/**
 * The same-sounding key with the other spelling, when that spelling has a
 * practical signature (seven accidentals or fewer): C♯ major ↔ D♭ major,
 * F♯ major ↔ G♭ major, B major ↔ C♭ major. For a theoretical key it gives
 * the practical one (G♯ major → A♭ major). `null` when the only other
 * spellings are theoretical (C major's are B♯ and D♭♭ major).
 *
 * @example
 * ```ts
 * import { enharmonicKey } from "musictheoryjs";
 * enharmonicKey("C# major")?.toString(); // => "Db major"
 * enharmonicKey("Db major")?.toString(); // => "C# major"
 * enharmonicKey("F# major")?.toString(); // => "Gb major"
 * enharmonicKey("G# major")?.toString(); // => "Ab major"
 * enharmonicKey("eb minor")?.toString(); // => "D# minor"
 * enharmonicKey("C major"); // => null
 * ```
 */
export function enharmonicKey(k: KeyLike): Key | null {
  const theKey = Key.from(k);
  const count = signatureCount(theKey);
  // Same-sounding keys sit twelve fifths apart on the line of fifths; take
  // the one nearest zero that is practical and not the key itself.
  let best: number | null = null;
  const lowest = Math.ceil((-PRACTICAL_LIMIT - count) / 12);
  const highest = Math.floor((PRACTICAL_LIMIT - count) / 12);
  for (let shift = lowest; shift <= highest; shift++) {
    if (shift === 0) continue;
    const candidate = count + 12 * shift;
    if (best === null || Math.abs(candidate) < Math.abs(best)) {
      best = candidate;
    }
  }
  return best === null ? null : keyAt(best, theKey.mode);
}

/**
 * The key as musicians would write it: itself when its signature has seven
 * accidentals or fewer, otherwise its practical enharmonic (G♯ major → A♭
 * major, D♭ minor → C♯ minor).
 *
 * @example
 * ```ts
 * import { practicalKey } from "musictheoryjs";
 * practicalKey("G# major").toString(); // => "Ab major"
 * practicalKey("db minor").toString(); // => "C# minor"
 * practicalKey("F# major").toString(); // => "F# major"
 * ```
 */
export function practicalKey(k: KeyLike): Key {
  const theKey = Key.from(k);
  if (Math.abs(signatureCount(theKey)) <= PRACTICAL_LIMIT) return theKey;
  return enharmonicKey(theKey) as Key;
}

/**
 * The twelve positions of the circle of fifths, starting at C major / A
 * minor and moving clockwise (one more sharp, or one fewer flat, each step):
 * C, G, D, A, E, B, F♯, D♭, A♭, E♭, B♭, F. Each position carries its
 * signature, major key, relative minor, and the other practical spelling
 * where one exists (B/C♭, F♯/G♭, D♭/C♯). Pass `direction:
 * "counterclockwise"` for the circle of fourths (C, F, B♭, …).
 *
 * @example
 * ```ts
 * import { circleOfFifths } from "musictheoryjs";
 * circleOfFifths().map((p) => p.major.tonic.toString({ octave: false })); // => ["C","G","D","A","E","B","F#","Db","Ab","Eb","Bb","F"]
 * circleOfFifths().map((p) => p.count); // => [0, 1, 2, 3, 4, 5, 6, -5, -4, -3, -2, -1]
 * circleOfFifths()[3].minor.toString(); // => "F# minor"
 * circleOfFifths()[6].enharmonic?.major.toString(); // => "Gb major"
 * circleOfFifths()[0].enharmonic; // => null
 * circleOfFifths({ direction: "counterclockwise" }).slice(0, 4).map((p) => p.major.toString()); // => ["C major","F major","Bb major","Eb major"]
 * ```
 */
export function circleOfFifths(
  options: { direction?: "clockwise" | "counterclockwise" } = {}
): CircleOfFifthsEntry[] {
  const clockwise = (options.direction ?? "clockwise") === "clockwise";
  const entries: CircleOfFifthsEntry[] = [];
  for (let i = 0; i < 12; i++) {
    const position = clockwise ? i : mod(-i, 12);
    // Positions 0–6 read as sharps (F♯ at 6), 7–11 as flats (D♭ at 7).
    const count = position <= 6 ? position : position - 12;
    const alternate = count > 0 ? count - 12 : count + 12;
    entries.push({
      position,
      ...keyFromSignature(count),
      enharmonic:
        count !== 0 && Math.abs(alternate) <= PRACTICAL_LIMIT
          ? keyFromSignature(alternate)
          : null,
    });
  }
  return entries;
}

/** A key's neighbours on the circle of fifths. */
export interface KeyNeighbors {
  /** One fifth up, same mode (G major for C major). */
  readonly dominant: Key;
  /** One fifth down, same mode (F major for C major). */
  readonly subdominant: Key;
  /** Same signature, other mode (A minor for C major). */
  readonly relative: Key;
  /** Same tonic, other mode (C minor for C major). */
  readonly parallel: Key;
}

/**
 * The keys next to a key on the circle: its dominant and subdominant keys
 * (same mode), its relative, and its parallel.
 *
 * @example
 * ```ts
 * import { neighborKeys } from "musictheoryjs";
 * neighborKeys("C major").dominant.toString(); // => "G major"
 * neighborKeys("C major").subdominant.toString(); // => "F major"
 * neighborKeys("C major").relative.toString(); // => "A minor"
 * neighborKeys("e minor").dominant.toString(); // => "B minor"
 * neighborKeys("e minor").parallel.toString(); // => "E major"
 * ```
 */
export function neighborKeys(k: KeyLike): KeyNeighbors {
  const theKey = Key.from(k);
  const count = signatureCount(theKey);
  return {
    dominant: keyAt(count + 1, theKey.mode),
    subdominant: keyAt(count - 1, theKey.mode),
    relative: theKey.relative(),
    parallel: theKey.parallel(),
  };
}

/**
 * The shortest signed number of steps around the circle of fifths from one
 * key's signature to another's: positive clockwise (toward the sharps),
 * negative counterclockwise. Relative keys are 0 apart, enharmonic keys too
 * (C♯ major to D♭ major), and the answer is always between −5 and 6.
 *
 * @example
 * ```ts
 * import { keyDistance } from "musictheoryjs";
 * keyDistance("C major", "G major"); // => 1
 * keyDistance("C major", "F major"); // => -1
 * keyDistance("C major", "A minor"); // => 0
 * keyDistance("C major", "C minor"); // => -3
 * keyDistance("B major", "Db major"); // => 2
 * keyDistance("C major", "F# major"); // => 6
 * ```
 */
export function keyDistance(from: KeyLike, to: KeyLike): number {
  const diff = signatureCount(Key.from(to)) - signatureCount(Key.from(from));
  // Fold into (-6, 6]: the tritone is reported clockwise.
  return 6 - mod(6 - diff, 12);
}

/**
 * The five closely related keys: those whose signatures differ from the
 * key's by at most one accidental — the relative key, the dominant and
 * subdominant keys, and their relatives. Ordered relative, dominant,
 * dominant's relative, subdominant, subdominant's relative.
 *
 * @example
 * ```ts
 * import { closelyRelatedKeys } from "musictheoryjs";
 * closelyRelatedKeys("C major").map(String); // => ["A minor","G major","E minor","F major","D minor"]
 * closelyRelatedKeys("a minor").map(String); // => ["C major","E minor","G major","D minor","F major"]
 * ```
 */
export function closelyRelatedKeys(k: KeyLike): Key[] {
  const theKey = Key.from(k);
  const count = signatureCount(theKey);
  const other = theKey.mode === "major" ? "minor" : "major";
  return [
    keyAt(count, other),
    keyAt(count + 1, theKey.mode),
    keyAt(count + 1, other),
    keyAt(count - 1, theKey.mode),
    keyAt(count - 1, other),
  ];
}

/** Options for {@link randomKey}. */
export interface RandomKeyOptions extends RandomOptions {
  /** The most sharps or flats the key may have. Default 7. */
  readonly maxAccidentals?: number;
  /** Modes to choose from. Default both. */
  readonly modes?: readonly Key["mode"][];
}

/**
 * A random key with at most `maxAccidentals` sharps or flats, reproducible
 * from a seed. Every signature from −max to +max is equally likely, so
 * enharmonic pairs at the edges (C♯ and D♭ major) both occur.
 * @throws {RangeError} when `maxAccidentals` is not an integer from 0 to 7,
 *   or `modes` is empty.
 *
 * @example
 * ```ts
 * import { randomKey, keySignatureCount } from "musictheoryjs";
 * randomKey({ seed: 12 }).toString() === randomKey({ seed: 12 }).toString(); // => true
 * Math.abs(keySignatureCount(randomKey({ maxAccidentals: 2, seed: 3 }))) <= 2; // => true
 * randomKey({ maxAccidentals: 0, modes: ["minor"] }).toString(); // => "A minor"
 * ```
 */
export function randomKey(options: RandomKeyOptions = {}): Key {
  const max = options.maxAccidentals ?? PRACTICAL_LIMIT;
  if (!Number.isInteger(max) || max < 0 || max > PRACTICAL_LIMIT) {
    throw new RangeError(
      `maxAccidentals must be an integer from 0 to ${PRACTICAL_LIMIT}, got ${max}`
    );
  }
  const rng = resolveRng(options);
  const count = randomInt(-max, max, rng);
  return keyAt(count, pick(options.modes ?? ["major", "minor"], rng));
}
