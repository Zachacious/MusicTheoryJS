import { describe, expect, test } from "bun:test";
import { intervalName } from "../interval/interval.js";
import { Note } from "../note/note.js";
import { scaleDegree, scaleDegreeOf } from "./scale.js";
import {
  noteDegreeInScales,
  parseScaleDegree,
  scalesWithDegrees,
} from "./search.js";
import { SCALE_DEFINITIONS } from "./templates.js";

describe("parseScaleDegree", () => {
  test("degrees against the major scale", () => {
    const cases: [string, string][] = [
      ["1", "P1"],
      ["b2", "m2"],
      ["2", "M2"],
      ["#2", "A2"],
      ["b3", "m3"],
      ["3", "M3"],
      ["4", "P4"],
      ["#4", "A4"],
      ["b5", "d5"],
      ["5", "P5"],
      ["#5", "A5"],
      ["b6", "m6"],
      ["6", "M6"],
      ["bb7", "d7"],
      ["b7", "m7"],
      ["7", "M7"],
      ["8", "P1"],
      ["b9", "m2"],
      ["#11", "A4"],
      ["b13", "m6"],
      ["♭3", "m3"],
      ["♯4", "A4"],
    ];
    for (const [degree, name] of cases) {
      expect(intervalName(parseScaleDegree(degree))).toBe(name);
    }
  });

  test("interval names and intervals pass through", () => {
    expect(intervalName(parseScaleDegree("A4"))).toBe("A4");
    expect(parseScaleDegree({ steps: 2, semitones: 3 })).toEqual({
      steps: 2,
      semitones: 3,
    });
  });

  test("bad input", () => {
    for (const bad of ["", "x", "0", "b", "#b4", "M5"]) {
      expect(() => parseScaleDegree(bad)).toThrow(SyntaxError);
    }
  });
});

describe("scalesWithDegrees", () => {
  test("every result really contains the degrees", () => {
    const found = scalesWithDegrees(["b3", "#4"]);
    expect(found.length).toBeGreaterThan(5);
    for (const name of found) {
      const def = SCALE_DEFINITIONS.find((d) => d.name === name);
      const pcs = def?.intervals.map((iv) => iv.semitones % 12) ?? [];
      expect(pcs).toContain(3);
      expect(pcs).toContain(6);
    }
  });

  test("pitch-class matching by default, spelling with exact", () => {
    expect(scalesWithDegrees(["#4"], { tags: "diatonic" })).toEqual([
      "lydian",
      "locrian",
    ]);
    expect(
      scalesWithDegrees(["#4"], { tags: "diatonic", exact: true })
    ).toEqual(["lydian"]);
    expect(
      scalesWithDegrees(["b5"], { tags: "diatonic", exact: true })
    ).toEqual(["locrian"]);
    expect(scalesWithDegrees(["b3"]).includes("lydians2")).toBe(true);
    expect(
      scalesWithDegrees(["b3"], { exact: true }).includes("lydians2")
    ).toBe(false);
  });

  test("without excludes degrees", () => {
    expect(
      scalesWithDegrees(["3", "b7"], { without: ["4"], tags: "diatonic" })
    ).toEqual([]);
    expect(scalesWithDegrees(["3", "b7"], { tags: "diatonic" })).toEqual([
      "mixolydian",
    ]);
    expect(
      scalesWithDegrees(["b3"], { without: ["6", "b6"], tags: "pentatonic" })
    ).toContain("minorPentatonic");
  });

  test("no degrees matches every scale", () => {
    expect(scalesWithDegrees([]).length).toBe(SCALE_DEFINITIONS.length);
  });
});

describe("noteDegreeInScales", () => {
  test("degree, interval, and spelling per scale", () => {
    const hits = noteDegreeInScales("F#4", "D4", { tags: "diatonic" });
    expect(hits.map((h) => `${h.name}:${h.degree}`)).toEqual([
      "major:3",
      "lydian:3",
      "mixolydian:3",
    ]);
    expect(intervalName(hits[0]?.interval ?? { steps: 0, semitones: 0 })).toBe(
      "M3"
    );
    expect(hits[0]?.note.toString()).toBe("F#4");
  });

  test("octave and register do not matter", () => {
    expect(noteDegreeInScales("G2", "C5", { tags: "diatonic" }).length).toBe(6);
  });

  test("enharmonic spellings match unless exact", () => {
    const loose = noteDegreeInScales("Gb", "C", { tags: "diatonic" });
    expect(loose.map((h) => `${h.name}:${h.degree}:${h.note}`)).toEqual([
      "lydian:4:F#4",
      "locrian:5:Gb4",
    ]);
    const exact = noteDegreeInScales("Gb", "C", {
      tags: "diatonic",
      exact: true,
    });
    expect(exact.map((h) => h.name)).toEqual(["locrian"]);
  });

  test("tonic is degree 1 everywhere", () => {
    const hits = noteDegreeInScales("A", "A");
    expect(hits.length).toBe(SCALE_DEFINITIONS.length);
    for (const h of hits) expect(h.degree).toBe(1);
  });
});

describe("scaleDegree in both directions", () => {
  test("note lookup (the 3.2 crash)", () => {
    expect(scaleDegree("C major", "E")).toBe(3);
    expect(scaleDegree("C major", "E7")).toBe(3);
    expect(scaleDegree("C major", Note.from("B2"))).toBe(7);
    expect(scaleDegree("C major", { step: 4 })).toBe(5);
    expect(scaleDegree("C major", "Eb")).toBeNull();
    expect(scaleDegree("Bb major", "A")).toBe(7);
    // Matched by pitch class, like Scale.degreeOf: A# sounds as the tonic.
    expect(scaleDegree("Bb major", "A#")).toBe(1);
    expect(scaleDegreeOf("G major", "F#")).toBe(7);
  });

  test("numbers are still degrees", () => {
    expect(scaleDegree("C4 major", 3).toString()).toBe("E4");
    expect(scaleDegree("C4 major", 0).toString()).toBe("B3");
    expect(() => scaleDegree("C major", 2.5)).toThrow(RangeError);
    expect(() => scaleDegree("C major", Number.NaN)).toThrow(RangeError);
  });
});
