/**
 * Reproducible randomness for exercises, ear trainers, and generative
 * material.
 *
 * Every random helper in the library takes an `rng` — any function
 * returning a number in `[0, 1)` — or a `seed`, from which
 * {@link seededRandom} builds one. The same seed always produces the same
 * sequence, on every platform, so a quiz or a generated melody can be
 * replayed from a number. With neither, `Math.random` is used.
 */

/** Where a random helper draws its numbers from. */
export interface RandomOptions {
  /** A generator returning numbers in `[0, 1)`. Takes precedence over
   * `seed`; pass one generator to several calls to draw a sequence. */
  readonly rng?: () => number;
  /** Seed for a fresh {@link seededRandom} generator. */
  readonly seed?: number | string;
}

/** 32-bit FNV-1a hash of a string, for turning text seeds into numbers. */
function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A seeded pseudo-random generator (mulberry32): returns a function that
 * yields numbers in `[0, 1)`, the same sequence for the same seed. Integer
 * seeds are used directly; strings and fractional numbers are hashed. Not
 * for cryptography.
 * @throws {TypeError} when the seed is not a finite number or a string.
 *
 * @example
 * ```ts
 * import { seededRandom } from "musictheoryjs";
 * const a = seededRandom(42);
 * const b = seededRandom(42);
 * a() === b(); // => true
 * const r = seededRandom("lesson 3")();
 * r >= 0 && r < 1; // => true
 * ```
 */
export function seededRandom(seed: number | string): () => number {
  let state: number;
  if (typeof seed === "string") {
    state = hashString(seed);
  } else if (typeof seed === "number" && Number.isFinite(seed)) {
    state = Number.isInteger(seed) ? seed >>> 0 : hashString(String(seed));
  } else {
    throw new TypeError(
      `seed must be a finite number or a string, got ${String(seed)}`
    );
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The generator described by {@link RandomOptions}: `rng` when given,
 * otherwise a {@link seededRandom} generator for `seed`, otherwise
 * `Math.random`. Useful for writing your own random helpers that accept the
 * same options as the library's.
 * @throws {TypeError} when `rng` is not a function.
 *
 * @example
 * ```ts
 * import { resolveRng } from "musictheoryjs";
 * resolveRng({ rng: () => 0.25 })(); // => 0.25
 * resolveRng({ seed: 1 })() === resolveRng({ seed: 1 })(); // => true
 * resolveRng() === Math.random; // => true
 * ```
 */
export function resolveRng(options: RandomOptions = {}): () => number {
  if (options.rng !== undefined) {
    if (typeof options.rng !== "function") {
      throw new TypeError(
        "rng must be a function returning a number in [0, 1)"
      );
    }
    return options.rng;
  }
  if (options.seed !== undefined) return seededRandom(options.seed);
  return Math.random;
}

/**
 * A random integer from `min` to `max`, inclusive at both ends.
 * @throws {RangeError} when the bounds are not integers or `min > max`.
 *
 * @example
 * ```ts
 * import { randomInt, seededRandom } from "musictheoryjs";
 * randomInt(1, 6, () => 0); // => 1
 * randomInt(1, 6, () => 0.999); // => 6
 * const roll = randomInt(1, 6, seededRandom(7));
 * roll >= 1 && roll <= 6; // => true
 * ```
 */
export function randomInt(
  min: number,
  max: number,
  rng: () => number = Math.random
): number {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) {
    throw new RangeError(
      `randomInt needs integer bounds with min <= max, got ${min} and ${max}`
    );
  }
  return min + Math.floor(rng() * (max - min + 1));
}

/**
 * One item chosen at random.
 * @throws {RangeError} when the list is empty.
 *
 * @example
 * ```ts
 * import { pick } from "musictheoryjs";
 * pick(["a", "b", "c"], () => 0); // => "a"
 * pick(["a", "b", "c"], () => 0.5); // => "b"
 * pick([], () => 0); // => throws "empty"
 * ```
 */
export function pick<T>(
  items: readonly T[],
  rng: () => number = Math.random
): T {
  if (items.length === 0) {
    throw new RangeError("cannot pick from an empty list");
  }
  return items[Math.floor(rng() * items.length)] as T;
}
