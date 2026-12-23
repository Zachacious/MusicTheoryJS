/**
 * Random intervals for ear training and exercises, reproducible from a
 * seed — see `seededRandom` in the collection module.
 */

import { type RandomOptions, pick, resolveRng } from "../collection/random.js";
import { type Interval, negateInterval } from "./interval.js";
import { type IntervalLike, asInterval, parseInterval } from "./parse.js";

const SIMPLE = "m2 M2 m3 M3 P4 A4 d5 P5 m6 M6 m7 M7 P8".split(" ");
const COMPOUND = "m9 M9 m10 M10 P11 A11 d12 P12 m13 M13 m14 M14 P15".split(" ");

/** Options for {@link randomInterval}. */
export interface RandomIntervalOptions extends RandomOptions {
  /** The intervals to choose from. Default: every simple interval from a
   * minor second to an octave, with the tritone as both A4 and d5. */
  readonly from?: readonly IntervalLike[];
  /** Add the compound intervals up to two octaves to the default pool. */
  readonly compound?: boolean;
  /** `"ascending"` (default), `"descending"`, or `"either"` at random. */
  readonly direction?: "ascending" | "descending" | "either";
}

/**
 * A random interval. Pass `seed` (or a shared `rng`) for a reproducible
 * choice; with a shared generator, each call continues the same sequence.
 * @throws {RangeError} when `from` is empty.
 *
 * @example
 * ```ts
 * import { randomInterval, intervalName } from "musictheoryjs";
 * intervalName(randomInterval({ seed: 3 })) === intervalName(randomInterval({ seed: 3 })); // => true
 * intervalName(randomInterval({ from: ["P5"], direction: "descending" })); // => "-P5"
 * intervalName(randomInterval({ from: ["m3", "M3"], rng: () => 0.9 })); // => "M3"
 * randomInterval({ compound: true, seed: 1 }).steps <= 14; // => true
 * ```
 */
export function randomInterval(options: RandomIntervalOptions = {}): Interval {
  const rng = resolveRng(options);
  const pool =
    options.from !== undefined
      ? options.from.map(asInterval)
      : (options.compound ? [...SIMPLE, ...COMPOUND] : SIMPLE).map(
          parseInterval
        );
  const chosen = pick(pool, rng);
  const direction = options.direction ?? "ascending";
  const down =
    direction === "descending" || (direction === "either" && rng() < 0.5);
  return down && chosen.steps > 0 ? negateInterval(chosen) : chosen;
}
