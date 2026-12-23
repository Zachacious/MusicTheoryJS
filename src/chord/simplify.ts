/**
 * Simplifying chords for players who want the shape, not the colour:
 * extended and altered chords down to their seventh chord, seventh chords
 * down to their triad.
 */

import type { Interval } from "../interval/interval.js";
import { Chord, type ChordLike } from "./chord.js";
import { type ChordQuality, chordTemplate } from "./templates.js";

/** Options for {@link simplifyChord}. */
export interface SimplifyOptions {
  /**
   * How far to go: `"seventh"` keeps the 7th (or 6th) and drops extensions
   * and alterations; `"triad"` keeps three tones. Without it, each call goes
   * one level down: an extended chord becomes its seventh chord, a seventh
   * chord its triad.
   */
  readonly to?: "seventh" | "triad";
  /** Keep a slash bass. Default false: beginner charts drop it. */
  readonly keepBass?: boolean;
}

const pcOf = (iv: Interval): number => ((iv.semitones % 12) + 12) % 12;
const stepClass = (iv: Interval): number => ((iv.steps % 7) + 7) % 7;

/** The chord's basic shape: third, fifth, and seventh (or sixth). */
function shape(intervals: readonly Interval[]): {
  third: "M" | "m" | "sus4" | "sus2" | "none";
  fifth: "P" | "d" | "A";
  seventh: "m" | "M" | "d" | "six" | "none";
  extended: boolean;
} {
  const find = (cls: number) => intervals.find((iv) => stepClass(iv) === cls);
  const t = find(2);
  const third = t
    ? pcOf(t) === 4
      ? "M"
      : "m"
    : find(3)
      ? "sus4"
      : find(1)
        ? "sus2"
        : "none";
  const f = find(4);
  const fifth = f ? (pcOf(f) === 6 ? "d" : pcOf(f) === 8 ? "A" : "P") : "P";
  const s = find(6);
  const sixth = intervals.find((iv) => stepClass(iv) === 5 && iv.steps < 7);
  const seventh = s
    ? pcOf(s) === 10
      ? "m"
      : pcOf(s) === 11
        ? "M"
        : "d"
    : sixth && pcOf(sixth) === 9
      ? "six"
      : "none";
  const alteredFifth = third === "M" && fifth !== "P" && seventh !== "none";
  const extended =
    alteredFifth ||
    intervals.some(
      (iv) =>
        iv.steps >= 7 ||
        (stepClass(iv) === 1 && third !== "sus2") ||
        (stepClass(iv) === 3 && third !== "sus4") ||
        (stepClass(iv) === 5 && seventh !== "six")
    );
  return { third, fifth, seventh, extended };
}

function triadQuality(s: ReturnType<typeof shape>): ChordQuality {
  if (s.third === "sus4") return "sus4";
  if (s.third === "sus2") return "sus2";
  if (s.third === "none") return "power";
  if (s.third === "m") return s.fifth === "d" ? "dim" : "min";
  return s.fifth === "A" && s.seventh === "none" ? "aug" : "maj";
}

function seventhQuality(s: ReturnType<typeof shape>): ChordQuality {
  const { third, fifth, seventh } = s;
  if (seventh === "none") return triadQuality(s);
  if (seventh === "six") return third === "m" ? "min6" : "maj6";
  if (third === "sus4" || third === "sus2") {
    return seventh === "M" ? "maj7sus4" : "dom7sus4";
  }
  if (third === "m") {
    if (fifth === "d") return seventh === "d" ? "dim7" : "min7b5";
    return seventh === "M" ? "minMaj7" : "min7";
  }
  if (third === "none") return seventh === "M" ? "maj7" : "dom7";
  return seventh === "M" ? "maj7" : "dom7";
}

/**
 * A simpler chord with the same function: extensions and alterations
 * dropped down to the seventh chord, or the seventh dropped down to the
 * triad. Diminished and half-diminished chords keep their flat fifth;
 * altered fifths elsewhere go back to perfect (C7#5 → C7), except a plain
 * augmented triad.
 *
 * @example
 * ```ts
 * import { simplifyChord } from "musictheoryjs";
 * simplifyChord("Cmaj9#11").toString(); // => "Cmaj7"
 * simplifyChord("Cmaj7").toString(); // => "C"
 * simplifyChord("G13b9", { to: "triad" }).toString(); // => "G"
 * simplifyChord("Bm7b5").toString(); // => "Bdim"
 * simplifyChord("Am7/G").toString(); // => "Am"
 * simplifyChord("C9/E", { keepBass: true }).toString(); // => "C7/E"
 * ```
 */
export function simplifyChord(
  input: ChordLike,
  options: SimplifyOptions = {}
): Chord {
  const chord = Chord.from(input);
  const s = shape(chord.intervals);
  const level =
    options.to ?? (s.extended || s.seventh === "none" ? "seventh" : "triad");
  let quality =
    level === "triad" || (s.seventh === "six" && !s.extended && !options.to)
      ? triadQuality(s)
      : seventhQuality(s);
  // A seventh chord asked to simplify "one level" with nothing to drop
  // other than its 7th still lands on the triad.
  if (
    !options.to &&
    !s.extended &&
    quality === seventhQuality(s) &&
    s.seventh !== "none"
  ) {
    quality = triadQuality(s);
  }
  const bass = options.keepBass ? chord.bass : undefined;
  return new Chord(chord.root, chordTemplate(quality), quality, bass);
}
