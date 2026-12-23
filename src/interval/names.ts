/**
 * Intervals in words, and how consonant they are — for teaching tools, ear
 * trainers, and anywhere an interval is shown to a person.
 */

import { type Interval, intervalNumber, intervalQuality } from "./interval.js";
import { type IntervalLike, asInterval } from "./parse.js";

const NUMBER_WORDS: Readonly<Record<number, string>> = {
  1: "unison",
  2: "second",
  3: "third",
  4: "fourth",
  5: "fifth",
  6: "sixth",
  7: "seventh",
  8: "octave",
  9: "ninth",
  10: "tenth",
  11: "eleventh",
  12: "twelfth",
  13: "thirteenth",
  14: "fourteenth",
  15: "double octave",
};

const QUALITY_WORDS: Readonly<Record<string, string>> = {
  P: "perfect",
  M: "major",
  m: "minor",
  A: "augmented",
  d: "diminished",
};

function ordinal(n: number): string {
  const suffix =
    n % 100 >= 11 && n % 100 <= 13
      ? "th"
      : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ??
        "th");
  return `${n}${suffix}`;
}

/**
 * An interval's name in words: `"perfect fifth"`, `"minor tenth"`,
 * `"doubly augmented fourth"`. Descending intervals say so.
 *
 * @example
 * ```ts
 * import { intervalLongName } from "musictheoryjs";
 * intervalLongName("P5"); // => "perfect fifth"
 * intervalLongName("m10"); // => "minor tenth"
 * intervalLongName("AA4"); // => "doubly augmented fourth"
 * intervalLongName("-M3"); // => "descending major third"
 * intervalLongName("P8"); // => "perfect octave"
 * ```
 */
export function intervalLongName(input: IntervalLike): string {
  const iv: Interval = asInterval(input);
  const { quality, count } = intervalQuality(iv);
  const number = intervalNumber(iv);
  const times =
    count === 2
      ? "doubly "
      : count === 3
        ? "triply "
        : count > 3
          ? `${count}× `
          : "";
  const name = `${times}${QUALITY_WORDS[quality] as string} ${NUMBER_WORDS[number] ?? ordinal(number)}`;
  return iv.steps < 0 ? `descending ${name}` : name;
}

/** How an interval sounds in common-practice harmony. */
export type Consonance =
  | "perfect-consonance"
  | "imperfect-consonance"
  | "dissonance";

/**
 * Classify an interval the way common-practice counterpoint does: unisons,
 * octaves, and perfect fifths (and their compounds) are perfect
 * consonances; major and minor thirds and sixths are imperfect consonances;
 * everything else — seconds, sevenths, the tritone, and any augmented or
 * diminished spelling — is a dissonance. The perfect fourth is a dissonance
 * above the bass and a perfect consonance between upper voices; pass
 * `{ upperVoices: true }` for the latter.
 *
 * Spelling counts: an augmented second is a dissonance even though it
 * sounds like a minor third.
 *
 * @example
 * ```ts
 * import { intervalConsonance } from "musictheoryjs";
 * intervalConsonance("P5"); // => "perfect-consonance"
 * intervalConsonance("m6"); // => "imperfect-consonance"
 * intervalConsonance("A2"); // => "dissonance"
 * intervalConsonance("P4"); // => "dissonance"
 * intervalConsonance("P4", { upperVoices: true }); // => "perfect-consonance"
 * intervalConsonance("M10"); // => "imperfect-consonance"
 * ```
 */
export function intervalConsonance(
  input: IntervalLike,
  options: { readonly upperVoices?: boolean } = {}
): Consonance {
  const iv = asInterval(input);
  const { quality } = intervalQuality(iv);
  const simple = ((Math.abs(intervalNumber(iv)) - 1) % 7) + 1;
  if (quality === "P") {
    if (simple === 4)
      return options.upperVoices ? "perfect-consonance" : "dissonance";
    return "perfect-consonance";
  }
  if ((quality === "M" || quality === "m") && (simple === 3 || simple === 6)) {
    return "imperfect-consonance";
  }
  return "dissonance";
}
