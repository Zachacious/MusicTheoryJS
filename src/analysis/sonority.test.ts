import { describe, expect, test } from "bun:test";
import { detectSonority } from "./sonority.js";

describe("detectSonority", () => {
  test("set-class names apply in any transposition or inversion", () => {
    expect(detectSonority(["C4", "F#4", "B4"]).names).toEqual([
      "Viennese trichord",
    ]);
    expect(detectSonority(["D4", "G#4", "C#5"]).names).toEqual([
      "Viennese trichord",
    ]);
    // the inversion of 0,1,6 is 0,5,6 — the same set class
    expect(detectSonority(["C4", "F4", "F#4"]).names).toEqual([
      "Viennese trichord",
    ]);
    expect(detectSonority(["G3", "C4", "C#4", "D4"]).names).toEqual([
      "dream chord",
    ]);
    expect(
      detectSonority(["C4", "E4", "G4", "F#4", "A#4", "C#5"]).names
    ).toEqual(["Petrushka chord"]);
    expect(
      detectSonority(["C4", "F#4", "Bb4", "E5", "A5", "D6"]).names
    ).toEqual(["mystic chord"]);
    expect(
      detectSonority(["C4", "D4", "E4", "F#4", "G#4", "A#4"]).names
    ).toEqual(["whole-tone collection"]);
    expect(
      detectSonority(["C4", "Db4", "Eb4", "E4", "F#4", "G4", "A4", "Bb4"]).names
    ).toEqual(["octatonic collection"]);
    expect(
      detectSonority(["C4", "D4", "E4", "F4", "G4", "A4", "B4"]).names
    ).toEqual(["diatonic collection"]);
  });

  test("voicing names need the exact spacing", () => {
    expect(detectSonority(["E3", "A3", "D4", "G4", "B4"]).names[0]).toBe(
      "So What chord"
    );
    // same notes, different spacing: still the pentatonic collection, not So What
    expect(detectSonority(["E3", "G3", "A3", "B3", "D4"]).names).toEqual([
      "pentatonic collection",
    ]);
    expect(detectSonority(["F3", "B3", "D#4", "G#4"]).names).toEqual([
      "Tristan chord",
    ]);
    expect(detectSonority(["C4", "G#4", "B4", "E5", "A5"]).names).toEqual([
      "Farben chord",
    ]);
    expect(detectSonority(["C4", "D4", "E4", "G4"]).names).toEqual([
      "mu chord",
    ]);
  });

  test("tone clusters, including around the octave", () => {
    expect(detectSonority(["C4", "C#4", "D4"]).names).toEqual(["tone cluster"]);
    expect(detectSonority(["B3", "C4", "C#4", "D4", "D#4"]).names).toEqual([
      "tone cluster",
    ]);
    expect(detectSonority(["A#3", "B3", "C4"]).names).toEqual(["tone cluster"]);
    expect(detectSonority(["C4", "D4", "E4"]).names).toEqual([]);
  });

  test("Forte name and prime form always come back", () => {
    const triad = detectSonority(["C4", "E4", "G4"]);
    expect(triad.forte).toBe("3-11");
    expect(triad.primeForm).toEqual([0, 3, 7]);
    expect(triad.names).toEqual([]);
    expect(detectSonority([60, 61]).forte).toBe("2-1");
    expect(detectSonority(["C4"]).forte).toBe("1-1");
  });

  test("errors", () => {
    expect(() => detectSonority([])).toThrow("at least one note");
    expect(() => detectSonority(["C4", "nope"])).toThrow();
  });
});
