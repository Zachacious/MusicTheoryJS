import { describe, expect, test } from "bun:test";
import { seededRandom } from "../collection/random.js";
import { intervalName } from "./interval.js";
import { randomInterval } from "./random.js";

describe("randomInterval", () => {
  test("default pool: m2 to P8, both tritone spellings, ascending", () => {
    const rng = seededRandom(1);
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++)
      seen.add(intervalName(randomInterval({ rng })));
    expect([...seen].sort()).toEqual(
      "A4 M2 M3 M6 M7 P4 P5 P8 d5 m2 m3 m6 m7".split(" ")
    );
  });

  test("compound and direction", () => {
    const rng = seededRandom(2);
    let compound = 0;
    let down = 0;
    for (let i = 0; i < 300; i++) {
      const iv = randomInterval({ rng, compound: true, direction: "either" });
      if (Math.abs(iv.steps) >= 8) compound++;
      if (iv.steps < 0) down++;
      expect(Math.abs(iv.steps)).toBeLessThanOrEqual(14);
    }
    expect(compound).toBeGreaterThan(50);
    expect(down).toBeGreaterThan(100);
    expect(down).toBeLessThan(200);
    for (let i = 0; i < 20; i++) {
      expect(
        randomInterval({ rng, direction: "descending" }).steps
      ).toBeLessThan(0);
    }
  });

  test("custom pool accepts names, numbers, and intervals", () => {
    const rng = seededRandom(3);
    for (let i = 0; i < 30; i++) {
      const name = intervalName(
        randomInterval({ rng, from: ["P4", 7, { steps: 2, semitones: 3 }] })
      );
      expect(["P4", "P5", "m3"]).toContain(name);
    }
    expect(
      intervalName(randomInterval({ from: ["P1"], direction: "descending" }))
    ).toBe("P1");
    expect(() => randomInterval({ from: [] })).toThrow(RangeError);
  });

  test("reproducible from a seed", () => {
    const names = (seed: number) => {
      const rng = seededRandom(seed);
      return Array.from({ length: 10 }, () =>
        intervalName(randomInterval({ rng }))
      );
    };
    expect(names(42)).toEqual(names(42));
  });
});
