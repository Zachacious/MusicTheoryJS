import { describe, expect, test } from "bun:test";
import { Note } from "./note.js";
import { enharmonicSpellings, noteSpellings } from "./spellings.js";

const names = (n: string, max?: number) =>
  noteSpellings(n, max === undefined ? {} : { maxAlteration: max }).map(String);

describe("noteSpellings", () => {
  test("octave numbers follow the letter", () => {
    expect(names("C4")).toEqual(["C4", "B#3", "Dbb4"]);
    expect(names("B3")).toEqual(["B3", "Cb4", "A##3"]);
    expect(names("Cb4")).toEqual(["B3", "Cb4", "A##3"]);
    expect(names("B#3")).toEqual(["C4", "B#3", "Dbb4"]);
  });

  test("black keys", () => {
    expect(names("C#4")).toEqual(["C#4", "Db4", "B##3"]);
    expect(names("Eb4")).toEqual(["D#4", "Eb4", "Fbb4"]);
    expect(names("G#4")).toEqual(["G#4", "Ab4"]);
  });

  test("every spelling sounds the same pitch", () => {
    for (let midi = 21; midi <= 108; midi++) {
      const note = Note.fromMidi(midi);
      const all = noteSpellings(note, { maxAlteration: 3 });
      for (const s of all) expect(s.midi).toBe(midi);
      // Distinct letters only: one spelling per letter.
      expect(new Set(all.map((s) => s.step)).size).toBe(all.length);
      // White keys have 3 spellings within doubles, black keys 2 or 3.
      expect(noteSpellings(note).length).toBeGreaterThanOrEqual(2);
    }
  });

  test("maxAlteration limits the accidentals", () => {
    expect(names("C4", 0)).toEqual(["C4"]);
    expect(names("C#4", 0)).toEqual([]);
    expect(names("C#4", 1)).toEqual(["C#4", "Db4"]);
    expect(names("D4", 3)).toEqual(["D4", "C##4", "Ebb4", "B###3", "Fbbb4"]);
    expect(() => noteSpellings("C4", { maxAlteration: 1.5 })).toThrow(
      RangeError
    );
  });

  test("enharmonicSpellings leaves the note out", () => {
    expect(enharmonicSpellings("C4").map(String)).toEqual(["B#3", "Dbb4"]);
    expect(enharmonicSpellings("Db4").map(String)).toEqual(["C#4", "B##3"]);
    expect(enharmonicSpellings("G#4").map(String)).toEqual(["Ab4"]);
  });
});
