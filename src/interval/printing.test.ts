import { describe, expect, test } from "bun:test";
import { Chord } from "../chord/chord.js";
import { Note } from "../note/note.js";
import { Scale } from "../scale/scale.js";
import { MAJOR_THIRD, PERFECT_FIFTH } from "./constants.js";
import {
  addIntervals,
  augmentInterval,
  diminishInterval,
  interval,
  intervalBetween,
  intervalFifths,
  intervalName,
  invertInterval,
  isPerfect,
  makeInterval,
  negateInterval,
  simplifyInterval,
  subtractIntervals,
} from "./interval.js";
import {
  intervalFromSemitones,
  intervalSpellings,
  parseInterval,
  tryParseInterval,
} from "./parse.js";

describe("intervals print their name", () => {
  test("every constructor yields a printable interval", () => {
    const m3 = parseInterval("m3");
    const cases: [unknown, string][] = [
      [interval(3, "M"), "M3"],
      [m3, "m3"],
      [tryParseInterval("-P5"), "-P5"],
      [intervalFromSemitones(6, "flat"), "d5"],
      [intervalFromSemitones(-3), "-m3"],
      [intervalBetween(Note.from("C4"), Note.from("G4")), "P5"],
      [negateInterval(m3), "-m3"],
      [addIntervals(m3, MAJOR_THIRD), "P5"],
      [subtractIntervals(PERFECT_FIFTH, m3), "M3"],
      [simplifyInterval(parseInterval("M10")), "M3"],
      [invertInterval(m3), "M6"],
      [intervalFifths(2), "M9"],
      [makeInterval(3, 6), "A4"],
      [MAJOR_THIRD, "M3"],
    ];
    for (const [iv, name] of cases) {
      expect(String(iv)).toBe(name);
      expect(`${iv}`).toBe(name);
    }
  });

  test("intervals from notes, chords and scales print too", () => {
    expect(Note.from("C4").intervalTo("Eb4").toString()).toBe("m3");
    expect(Chord.from("Cmaj7").intervals.map(String)).toEqual([
      "P1",
      "M3",
      "P5",
      "M7",
    ]);
    expect(Scale.from("C4", "lydian").intervals.map(String)[3]).toBe("A4");
  });

  test("equality, keys, and JSON match a plain object", () => {
    const iv = parseInterval("M3");
    expect(iv).toEqual({ steps: 2, semitones: 4 });
    expect({ steps: 2, semitones: 4 }).toEqual(iv);
    expect(Object.keys(iv)).toEqual(["steps", "semitones"]);
    expect(JSON.stringify(iv)).toBe('{"steps":2,"semitones":4}');
    expect({ ...iv }).toEqual({ steps: 2, semitones: 4 });
    // Plain literals are still accepted everywhere an interval is.
    expect(intervalName({ steps: 4, semitones: 7 })).toBe("P5");
  });

  test("makeInterval validates its inputs", () => {
    expect(() => makeInterval(1.5, 2)).toThrow(RangeError);
    expect(() => makeInterval(1, Number.NaN)).toThrow("must be integers");
  });
});

describe("augment, diminish, isPerfect", () => {
  const aug = (n: string) => intervalName(augmentInterval(parseInterval(n)));
  const dim = (n: string) => intervalName(diminishInterval(parseInterval(n)));

  test("augmenting walks d → m → M → A and d → P → A", () => {
    expect(aug("d3")).toBe("m3");
    expect(aug("m3")).toBe("M3");
    expect(aug("M3")).toBe("A3");
    expect(aug("A3")).toBe("AA3");
    expect(aug("d5")).toBe("P5");
    expect(aug("P5")).toBe("A5");
    expect(aug("P1")).toBe("A1");
    expect(aug("M9")).toBe("A9");
  });

  test("diminishing reverses it", () => {
    expect(dim("A3")).toBe("M3");
    expect(dim("M3")).toBe("m3");
    expect(dim("m3")).toBe("d3");
    expect(dim("P5")).toBe("d5");
    expect(dim("d5")).toBe("dd5");
    expect(dim("P4")).toBe("d4");
    expect(dim("M7")).toBe("m7");
  });

  test("descending intervals keep their direction", () => {
    expect(aug("-M3")).toBe("-A3");
    expect(dim("-P5")).toBe("-d5");
    expect(dim("-m2")).toBe("-d2");
  });

  test("round trips", () => {
    for (const name of ["P1", "m2", "M6", "A4", "d7", "P8", "-m3", "M10"]) {
      const iv = parseInterval(name);
      expect(diminishInterval(augmentInterval(iv))).toEqual(iv);
    }
  });

  test("isPerfect is about quality", () => {
    for (const n of ["P1", "P4", "P5", "P8", "P11", "P12", "-P5"]) {
      expect(isPerfect(parseInterval(n))).toBe(true);
    }
    for (const n of ["A4", "d5", "M3", "m6", "A1", "d8", "M2"]) {
      expect(isPerfect(parseInterval(n))).toBe(false);
    }
  });
});

describe("intervalSpellings", () => {
  const names = (n: number, max?: number) =>
    intervalSpellings(n, max === undefined ? {} : { maxAlteration: max }).map(
      intervalName
    );

  test("every semitone count within an octave", () => {
    expect(names(0)).toEqual(["P1", "d2"]);
    expect(names(1)).toEqual(["m2", "A1"]);
    expect(names(2)).toEqual(["M2", "d3"]);
    expect(names(3)).toEqual(["m3", "A2"]);
    expect(names(4)).toEqual(["M3", "d4"]);
    expect(names(5)).toEqual(["P4", "A3"]);
    expect(names(6)).toEqual(["A4", "d5"]);
    expect(names(7)).toEqual(["P5", "d6"]);
    expect(names(8)).toEqual(["m6", "A5"]);
    expect(names(9)).toEqual(["M6", "d7"]);
    expect(names(10)).toEqual(["m7", "A6"]);
    expect(names(11)).toEqual(["M7", "d8"]);
    expect(names(12)).toEqual(["P8", "A7", "d9"]);
  });

  test("each spelling really spans the count", () => {
    for (let n = -24; n <= 24; n++) {
      for (const iv of intervalSpellings(n, { maxAlteration: 2 })) {
        expect(iv.semitones).toBe(n);
      }
    }
  });

  test("the first spelling matches intervalFromSemitones", () => {
    for (let n = 0; n <= 24; n++) {
      expect(intervalSpellings(n)[0]).toEqual(intervalFromSemitones(n));
    }
  });

  test("doubles, compounds, and descending", () => {
    expect(names(6, 2)).toEqual(["A4", "d5", "AA3", "dd6"]);
    expect(names(0, 0)).toEqual(["P1"]);
    expect(names(14)).toEqual(["M9", "d10"]);
    expect(names(-6)).toEqual(["-A4", "-d5"]);
    expect(names(-1)).toEqual(["-m2"]);
  });

  test("bad input", () => {
    expect(() => intervalSpellings(1.5)).toThrow(RangeError);
    expect(() => intervalSpellings(3, { maxAlteration: -1 })).toThrow(
      RangeError
    );
  });
});
