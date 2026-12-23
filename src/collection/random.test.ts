import { describe, expect, test } from "bun:test";
import { pick, randomInt, resolveRng, seededRandom } from "./random.js";
import { matchesTags } from "./tags.js";

describe("seededRandom", () => {
  test("deterministic, in [0, 1), and seed-sensitive", () => {
    const a = seededRandom(123);
    const b = seededRandom(123);
    const c = seededRandom(124);
    const seqA = Array.from({ length: 1000 }, a);
    expect(Array.from({ length: 1000 }, b)).toEqual(seqA);
    expect(Array.from({ length: 1000 }, c)).not.toEqual(seqA);
    for (const x of seqA) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    // Roughly uniform: each tenth gets a fair share.
    const buckets = new Array(10).fill(0);
    for (const x of seqA) buckets[Math.floor(x * 10)]++;
    for (const n of buckets) expect(n).toBeGreaterThan(60);
  });

  test("pinned values so a seed means the same thing in every release", () => {
    const r = seededRandom(1);
    expect([r(), r(), r()].map((x) => x.toFixed(6))).toEqual([
      "0.627074",
      "0.002736",
      "0.527447",
    ]);
  });

  test("string and fractional seeds", () => {
    expect(seededRandom("abc")()).toBe(seededRandom("abc")());
    expect(seededRandom("abc")()).not.toBe(seededRandom("abd")());
    expect(seededRandom(0.5)()).toBe(seededRandom(0.5)());
    expect(() => seededRandom(Number.NaN)).toThrow(TypeError);
    expect(() => seededRandom(undefined as unknown as number)).toThrow(
      TypeError
    );
  });
});

describe("randomInt, pick, resolveRng", () => {
  test("randomInt is inclusive", () => {
    const rng = seededRandom(4);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(randomInt(-2, 2, rng));
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
    expect(() => randomInt(3, 1)).toThrow(RangeError);
    expect(() => randomInt(0.5, 1)).toThrow(RangeError);
  });

  test("pick", () => {
    expect(pick([1, 2, 3], () => 0.99)).toBe(3);
    expect(() => pick([])).toThrow(RangeError);
  });

  test("resolveRng", () => {
    const fn = () => 0.5;
    expect(resolveRng({ rng: fn, seed: 1 })).toBe(fn);
    expect(resolveRng({})).toBe(Math.random);
    expect(() => resolveRng({ rng: 3 as unknown as () => number })).toThrow(
      TypeError
    );
  });
});

describe("matchesTags", () => {
  const tags = ["a", "b", "c"];
  test("forms", () => {
    expect(matchesTags(tags, "a")).toBe(true);
    expect(matchesTags(tags, "z")).toBe(false);
    expect(matchesTags(tags, ["a", "c"])).toBe(true);
    expect(matchesTags(tags, ["a", "z"])).toBe(false);
    expect(matchesTags(tags, [])).toBe(true);
    expect(matchesTags(tags, { any: ["z", "b"] })).toBe(true);
    expect(matchesTags(tags, { any: ["z"] })).toBe(false);
    expect(matchesTags(tags, { any: [] })).toBe(true);
    expect(matchesTags(tags, { none: ["c"] })).toBe(false);
    expect(matchesTags(tags, { all: ["a"], any: ["b"], none: ["z"] })).toBe(
      true
    );
    expect(() => matchesTags(tags, 3 as unknown as string)).toThrow(TypeError);
  });
});
