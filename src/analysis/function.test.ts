import { describe, expect, test } from "bun:test";
import { Chord } from "../chord/chord.js";
import { Key } from "../key/key.js";
import { chordFunction, figuredRoman } from "./function.js";
import { analyzeHarmony } from "./harmony.js";

const C = "C major";
const roman = (c: string, k: string = C, next?: string) =>
  chordFunction(c, k, next === undefined ? {} : { next }).roman;
const kind = (c: string, k: string = C, next?: string) =>
  chordFunction(c, k, next === undefined ? {} : { next }).kind;

describe("figuredRoman", () => {
  test("triad inversions", () => {
    expect(figuredRoman("C", C)).toBe("I");
    expect(figuredRoman("C/E", C)).toBe("I6");
    expect(figuredRoman("C/G", C)).toBe("I64");
    expect(figuredRoman("Dm/F", C)).toBe("ii6");
  });

  test("seventh inversions", () => {
    expect(figuredRoman("G7", C)).toBe("V7");
    expect(figuredRoman("G7/B", C)).toBe("V65");
    expect(figuredRoman("G7/D", C)).toBe("V43");
    expect(figuredRoman("G7/F", C)).toBe("V42");
    expect(figuredRoman("Bm7b5/D", C)).toBe("viiø65");
    expect(figuredRoman("Bdim7/F", "C minor")).toContain("43");
  });

  test("basses outside the chord and extended chords", () => {
    expect(figuredRoman("C/D", C)).toBe("I/D");
    expect(figuredRoman("C9/E", C)).toContain("/E");
  });

  test("accepts chords and keys in any form", () => {
    expect(figuredRoman(Chord.from("C/E"), Key.major("C"))).toBe("I6");
  });
});

describe("chordFunction", () => {
  test("diatonic chords and their roles", () => {
    expect(chordFunction("C", C)).toEqual({
      roman: "I",
      kind: "diatonic",
      role: "tonic",
      explanation: "I: diatonic, tonic function",
    });
    expect(chordFunction("F", C).role).toBe("subdominant");
    expect(chordFunction("Dm7", C).role).toBe("subdominant");
    expect(chordFunction("G7", C).role).toBe("dominant");
    expect(chordFunction("Bdim", C).role).toBe("dominant");
    expect(chordFunction("Am", C).role).toBe("tonic");
  });

  test("minor keys accept natural, harmonic, and melodic chords", () => {
    expect(kind("E7", "A minor")).toBe("diatonic");
    expect(kind("Em", "A minor")).toBe("diatonic");
    expect(kind("D", "A minor")).toBe("diatonic");
    expect(kind("G", "A minor")).toBe("diatonic");
  });

  test("secondary dominants", () => {
    expect(roman("D7")).toBe("V7/V");
    expect(roman("E7")).toBe("V7/vi");
    expect(roman("A7")).toBe("V7/ii");
    expect(roman("B7")).toBe("V7/iii");
    expect(roman("C7")).toBe("V7/IV");
    expect(roman("D")).toBe("V/V");
    expect(roman("D7/F#")).toBe("V65/V");
    const f = chordFunction("D7", C, { next: "G" });
    expect(f.target).toBe("V");
    expect(f.explanation).toBe(
      "V7/V: a secondary dominant, the V7 of V, resolving to it"
    );
    // nothing points at the diminished vii
    expect(kind("F#7")).not.toBe("secondary-dominant");
  });

  test("secondary leading-tone chords", () => {
    expect(roman("F#dim7")).toBe("vii°7/V");
    expect(roman("C#dim7")).toBe("vii°7/ii");
    expect(roman("F#m7b5")).toBe("viiø7/V");
    expect(roman("F#dim")).toBe("vii°/V");
    expect(chordFunction("F#dim7", C).target).toBe("V");
  });

  test("tritone substitutes", () => {
    expect(roman("Db7", C, "C")).toBe("subV7");
    expect(roman("Db7")).toBe("subV7");
    expect(roman("Ab7", C, "G7")).not.toBe("subV7/V");
    expect(roman("Eb7", C, "D7")).toBe("subV7/ii");
    expect(chordFunction("Db7", C).target).toBe("I");
    expect(chordFunction("Db7", "C minor").target).toBe("i");
  });

  test("the Neapolitan", () => {
    expect(roman("Db")).toBe("N");
    expect(roman("Db/F")).toBe("N6");
    expect(roman("Bb/D", "A minor")).toBe("N6");
    expect(kind("Db/F")).toBe("neapolitan");
  });

  test("augmented sixths, spelled or implied", () => {
    expect(roman("AbGer+6")).toBe("Ger+6");
    expect(roman("AbFr+6")).toBe("Fr+6");
    expect(roman("AbIt+6")).toBe("It+6");
    expect(roman("Ab7", C, "G")).toBe("Ger+6");
    expect(chordFunction("Ab7", C, { next: "G" }).explanation).toContain(
      "written as Ab7"
    );
    expect(roman("Ab7b5", C, "G")).toBe("Fr+6");
    expect(roman("Ab7no5", C, "G")).toBe("It+6");
    expect(roman("FGer+6", "A minor")).toBe("Ger+6");
  });

  test("borrowed chords name their source", () => {
    expect(chordFunction("Bb", C)).toEqual({
      roman: "bVII",
      kind: "borrowed",
      role: "dominant",
      source: "the parallel minor",
      explanation: "bVII: borrowed from the parallel minor",
    });
    expect(chordFunction("Fm", C).source).toBe("the parallel minor");
    expect(chordFunction("Ab", C).source).toBe("the parallel minor");
    expect(chordFunction("Eb", C).source).toBe("the parallel minor");
    expect(chordFunction("Cmaj7#11", C).source).toBe("Lydian");
    // a Picardy third, unless it moves on to iv
    expect(chordFunction("A", "A minor").source).toBe("the parallel major");
    expect(roman("A", "A minor", "Dm")).toBe("V/iv");
  });

  test("chromatic leftovers", () => {
    expect(kind("Gb7")).toBe("chromatic");
    expect(chordFunction("Gb7", C).explanation).toContain("chromatic");
  });
});

describe("analyzeHarmony with functions", () => {
  test("labels a I – V7/V – V7 – I progression", () => {
    const at = (start: number, pitches: string[]) =>
      pitches.map((pitch) => ({ pitch, start, duration: 1 }));
    const stream = [
      ...at(0, ["C4", "E4", "G4"]),
      ...at(1, ["D4", "F#4", "A4", "C5"]),
      ...at(2, ["G3", "B3", "D4", "F4"]),
      ...at(3, ["C4", "E4", "G4"]),
    ];
    const { timeline } = analyzeHarmony(stream, { key: "C major" });
    expect(timeline.map((s) => s.function?.kind)).toEqual([
      "diatonic",
      "secondary-dominant",
      "diatonic",
      "diatonic",
    ]);
  });

  test("a rest has no function", () => {
    const stream = [
      { pitch: "C4", start: 0, duration: 1 },
      { pitch: "E4", start: 0, duration: 1 },
      { pitch: "G4", start: 0, duration: 1 },
      { pitch: "C4", start: 2, duration: 1 },
      { pitch: "E4", start: 2, duration: 1 },
      { pitch: "G4", start: 2, duration: 1 },
    ];
    const { timeline } = analyzeHarmony(stream, {
      key: "C major",
      boundaries: [0, 1, 2, 3],
    });
    expect(timeline[1]?.function).toBeNull();
  });
});

describe("analyzeHarmony edge cases", () => {
  test("an empty stream has no key to analyse in", () => {
    const result = analyzeHarmony([]);
    expect(result.timeline).toEqual([]);
    expect(result.cadences).toEqual([]);
  });
});

describe("analyzeHarmony reads chords in its key", () => {
  test("C E G A is Am7/C when the key is A minor", () => {
    const at = (start: number, pitches: string[]) =>
      pitches.map((pitch) => ({ pitch, start, duration: 1 }));
    const stream = [...at(0, ["C4", "E4", "G4", "A4"])];
    expect(
      analyzeHarmony(stream, { key: "A minor" }).timeline[0]?.chord?.toString()
    ).toBe("Am7/C");
    expect(
      analyzeHarmony(stream, { key: "C major" }).timeline[0]?.chord?.toString()
    ).toBe("C6");
  });
});
