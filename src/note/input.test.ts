import { describe, expect, test } from "bun:test";
import { detectKey } from "../analysis/key.js";
import { pcsetOf } from "../analysis/pcset.js";
import { detectChord } from "../chord/analysis.js";
import { scalesContaining } from "../scale/detection.js";
import { Note } from "./note.js";

describe("MIDI numbers as notes", () => {
  test("Note.from and new Note take MIDI numbers", () => {
    expect(Note.from(60).toString()).toBe("C4");
    expect(new Note(61).toString()).toBe("C#4");
    expect(Note.from(21).toString()).toBe("A0");
    expect(Note.from(127).toString()).toBe("G9");
    expect(Note.from(0).toString()).toBe("C-1");
    expect(Note.from(60).midi).toBe(60);
  });

  test("numbers work wherever notes do", () => {
    expect(detectChord([60, 64, 67])?.toString()).toBe("C");
    expect(pcsetOf([60, 64, 67])).toBe(pcsetOf(["C4", "E4", "G4"]));
    expect(scalesContaining([60, 64, 67]).length).toBe(
      scalesContaining(["C4", "E4", "G4"]).length
    );
    expect(String(detectKey([60, 62, 64, 65, 67, 69, 71])[0]?.key)).toBe(
      String(detectKey(["C4", "D4", "E4", "F4", "G4", "A4", "B4"])[0]?.key)
    );
  });
});

describe("bad note input throws instead of printing garbage", () => {
  test("non-integer MIDI numbers", () => {
    expect(() => Note.from(60.5)).toThrow("must be an integer, got 60.5");
    expect(() => Note.from(Number.NaN)).toThrow(RangeError);
    expect(() => Note.from(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  test("malformed objects", () => {
    // biome-ignore lint/suspicious/noExplicitAny: deliberately wrong input
    const bad = (x: unknown) => () => new Note(x as any);
    expect(bad({})).toThrow("step must be an integer from 0 (C) to 6 (B)");
    expect(bad({ step: 7 })).toThrow(RangeError);
    expect(bad({ step: 1.5 })).toThrow(RangeError);
    expect(bad({ step: 0, octave: 4.5 })).toThrow("octave must be an integer");
    expect(bad({ step: 0, alteration: "x" })).toThrow(
      "alteration must be a number"
    );
    expect(bad(null)).toThrow(TypeError);
    expect(bad(undefined)).toThrow(TypeError);
    expect(bad(true)).toThrow(TypeError);
  });

  test("valid objects still work, defaults included", () => {
    expect(new Note({ step: 4 }).toString()).toBe("G4");
    expect(new Note({ step: 0, alteration: -1, octave: 5 }).toString()).toBe(
      "Cb5"
    );
  });
});
