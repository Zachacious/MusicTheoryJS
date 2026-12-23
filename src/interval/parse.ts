/**
 * Interval names and numeric intervals — the other two ways in.
 *
 * Interval names round-trip with {@link intervalName}: `"P5"`, `"m3"`, `"A4"`,
 * `"dd7"`, and descending forms like `"-M2"` all parse back to the interval
 * that produced them. Bare semitone counts map to conventional spellings
 * (7 → P5, 3 → m3), so callers who think chromatically never have to name a
 * quality; only the tritone is ambiguous, settled by a sharp/flat preference.
 */

import {
  type Interval,
  type Quality,
  interval,
  intervalQuality,
  makeInterval,
} from "./interval.js";

/** Anything the ergonomic layer accepts as an interval: a spelled
 * {@link Interval}, a name like `"P5"`, or a bare semitone count. */
export type IntervalLike = Interval | string | number;

const NAME_PATTERN = /^\s*(-)?(P|M|m|A+|d+)(\d+)\s*$/;

/**
 * Successful parses, keyed by the exact input string. Intervals are immutable
 * value objects, so handing the same instance to every caller is safe; the
 * entries are frozen so a caller cannot corrupt the cache for everyone else.
 *
 * Interval vocabulary is tiny in practice (a few dozen names), but the key is
 * caller-supplied, so the map is bounded and dropped wholesale when it fills
 * rather than growing without limit on adversarial input.
 */
const PARSE_CACHE = new Map<string, Interval>();
const PARSE_CACHE_LIMIT = 512;

function remember(name: string, iv: Interval): Interval {
  if (PARSE_CACHE.size >= PARSE_CACHE_LIMIT) PARSE_CACHE.clear();
  const frozen = Object.freeze(iv);
  PARSE_CACHE.set(name, frozen);
  return frozen;
}

/**
 * Parse an interval name (`"P5"`, `"m3"`, `"-M2"`, `"AA4"`, `"dd7"`), or
 * return `null` when the string is not a valid interval. Stacked `A`/`d`
 * letters mean doubly (triply, …) augmented or diminished.
 *
 * @example
 * ```ts
 * import { tryParseInterval } from "musictheoryjs";
 * tryParseInterval("P5"); // => { steps: 4, semitones: 7 }
 * tryParseInterval("M5"); // => null
 * ```
 */
export function tryParseInterval(name: string): Interval | null {
  const hit = PARSE_CACHE.get(name);
  if (hit) return hit;
  const match = NAME_PATTERN.exec(name);
  if (!match) return null;
  const [, sign, qualityRaw = "", numberRaw = ""] = match;
  const quality = qualityRaw[0] as Quality;
  const count = qualityRaw.length;
  try {
    const iv = interval(Number(numberRaw), quality, count);
    // `|| 0` keeps a negated unison at 0, never -0.
    return remember(
      name,
      sign ? makeInterval(-iv.steps || 0, -iv.semitones || 0) : iv
    );
  } catch {
    // Well-formed but impossible, e.g. "M5": no major fifth exists.
    return null;
  }
}

/**
 * Parse an interval name into an {@link Interval}.
 * @throws {SyntaxError} when the string is malformed.
 * @throws {RangeError} when the quality is invalid for the interval number
 *   (e.g. `"M5"` — there is no major fifth).
 *
 * @example
 * ```ts
 * import { parseInterval, intervalName } from "musictheoryjs";
 * parseInterval("m3"); // => { steps: 2, semitones: 3 }
 * parseInterval("-M2"); // => { steps: -1, semitones: -2 }
 * intervalName(parseInterval("dd7")); // => "dd7"
 * parseInterval("M5"); // => throws "invalid for a perfect interval"
 * ```
 */
export function parseInterval(name: string): Interval {
  const hit = PARSE_CACHE.get(name);
  if (hit) return hit;
  const match = NAME_PATTERN.exec(name);
  if (!match) {
    throw new SyntaxError(`invalid interval name: "${name}"`);
  }
  const [, sign, qualityRaw = "", numberRaw = ""] = match;
  // Left uncaught: a well-formed but impossible name ("M5") must still raise
  // the RangeError from `interval`, not be silently cached as a miss.
  const iv = interval(
    Number(numberRaw),
    qualityRaw[0] as Quality,
    qualityRaw.length
  );
  return remember(
    name,
    sign ? makeInterval(-iv.steps || 0, -iv.semitones || 0) : iv
  );
}

/** Diatonic steps for each pitch class under the conventional spelling. Only
 * the tritone (6 semitones) differs between the two preferences. */
const SHARP_STEPS: readonly number[] = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
const FLAT_STEPS: readonly number[] = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];

/**
 * The conventionally spelled interval for a semitone count: 0 → P1, 3 → m3,
 * 7 → P5, 12 → P8, 14 → M9, negative counts descend. Six semitones is the one
 * genuine ambiguity: `"sharp"` (the default) reads it as A4, `"flat"` as d5.
 * @throws {RangeError} when `semitones` is not an integer.
 *
 * @example
 * ```ts
 * import { intervalFromSemitones, intervalName } from "musictheoryjs";
 * intervalName(intervalFromSemitones(7)); // => "P5"
 * intervalName(intervalFromSemitones(6)); // => "A4"
 * intervalName(intervalFromSemitones(6, "flat")); // => "d5"
 * intervalName(intervalFromSemitones(-3)); // => "-m3"
 * ```
 */
export function intervalFromSemitones(
  semitones: number,
  prefer: "sharp" | "flat" = "sharp"
): Interval {
  if (!Number.isInteger(semitones)) {
    throw new RangeError(`semitone count must be an integer, got ${semitones}`);
  }
  const magnitude = Math.abs(semitones);
  const octaves = Math.floor(magnitude / 12);
  const pc = magnitude % 12;
  const table = prefer === "flat" ? FLAT_STEPS : SHARP_STEPS;
  const steps = (table[pc] as number) + 7 * octaves;
  // Rebuild from the magnitude so an input of -0 yields plain zeros.
  return semitones < 0
    ? makeInterval(-steps, -magnitude)
    : makeInterval(steps, magnitude);
}

/** How far a quality sits from the plain one: 0 for P/M/m, else the A/d count. */
function alterationLevel(x: Interval): number {
  const { quality, count } = intervalQuality(x);
  return quality === "A" || quality === "d" ? count : 0;
}

/**
 * Every spelling of a semitone count as an interval, most common first: 6 →
 * A4 and d5, 3 → m3 and A2, 0 → P1 and d2. Plain qualities (perfect, major,
 * minor) come first, then single augmented/diminished, then doubles; ties
 * list the smaller interval number first. Negative counts give descending
 * intervals (without the unison spellings, which have no direction);
 * counts past an octave give compound ones.
 *
 * @param options.maxAlteration - The most stacked augmentations or
 *   diminutions to include. Default 1 (A and d); 2 adds AA and dd.
 * @throws {RangeError} when `semitones` is not an integer or `maxAlteration`
 *   is negative.
 *
 * @example
 * ```ts
 * import { intervalSpellings, intervalName } from "musictheoryjs";
 * intervalSpellings(6).map(intervalName); // => ["A4", "d5"]
 * intervalSpellings(3).map(intervalName); // => ["m3", "A2"]
 * intervalSpellings(7).map(intervalName); // => ["P5", "d6"]
 * intervalSpellings(-4).map(intervalName); // => ["-M3", "-d4"]
 * intervalSpellings(6, { maxAlteration: 2 }).map(intervalName); // => ["A4", "d5", "AA3", "dd6"]
 * intervalSpellings(6).map(String); // => ["A4", "d5"]
 * ```
 */
export function intervalSpellings(
  semitones: number,
  options: { maxAlteration?: number } = {}
): Interval[] {
  if (!Number.isInteger(semitones)) {
    throw new RangeError(`semitone count must be an integer, got ${semitones}`);
  }
  const maxAlteration = options.maxAlteration ?? 1;
  if (!Number.isInteger(maxAlteration) || maxAlteration < 0) {
    throw new RangeError(
      `maxAlteration must be a non-negative integer, got ${maxAlteration}`
    );
  }
  const magnitude = Math.abs(semitones);
  const sign = semitones < 0 ? -1 : 1;
  // Each alteration level moves a spelling at most one letter from the
  // conventional one, so a window of maxAlteration + 1 letters each side
  // covers every candidate.
  const centre =
    (SHARP_STEPS[magnitude % 12] as number) + 7 * Math.floor(magnitude / 12);
  const found: { iv: Interval; level: number }[] = [];
  // A descending interval needs at least one letter of motion: a unison has
  // no direction, so {steps: 0, semitones: -1} would read as d1, not -A1.
  const lowest = sign < 0 ? 1 : 0;
  for (
    let steps = Math.max(lowest, centre - maxAlteration - 1);
    steps <= centre + maxAlteration + 1;
    steps++
  ) {
    const candidate = makeInterval(steps, magnitude);
    const level = alterationLevel(candidate);
    if (level > maxAlteration) continue;
    found.push({
      iv: sign < 0 ? makeInterval(-steps, -magnitude) : candidate,
      level,
    });
  }
  // Stable sort keeps ascending interval numbers within a level.
  found.sort((a, b) => a.level - b.level);
  return found.map((f) => f.iv);
}

/**
 * Normalise any {@link IntervalLike} to an {@link Interval}: intervals pass
 * through, names are parsed, numbers are read as semitone counts.
 *
 * @example
 * ```ts
 * import { asInterval } from "musictheoryjs";
 * asInterval("P4"); // => { steps: 3, semitones: 5 }
 * asInterval(5); // => { steps: 3, semitones: 5 }
 * ```
 */
export function asInterval(input: IntervalLike): Interval {
  if (typeof input === "string") return parseInterval(input);
  if (typeof input === "number") return intervalFromSemitones(input);
  return input;
}
