import { describe, expect, test } from "bun:test";
import { addChordType, resetChordTypes } from "../chord/templates.js";
import { seededRandom } from "../collection/random.js";
import { randomChord, randomNote, randomNotes, randomScale } from "./random.js";
import { Scale } from "./scale.js";
import { scaleTags } from "./tags.js";

describe("randomNote", () => {
  test("same seed, same note; shared rng continues a sequence", () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(randomNote({ seed }).toString()).toBe(
        randomNote({ seed }).toString()
      );
    }
    const a = seededRandom(1);
    const b = seededRandom(1);
    const seqA = Array.from({ length: 8 }, () =>
      randomNote({ rng: a }).toString()
    );
    const seqB = Array.from({ length: 8 }, () =>
      randomNote({ rng: b }).toString()
    );
    expect(seqA).toEqual(seqB);
    expect(new Set(seqA).size).toBeGreaterThan(1);
  });

  test("stays in range and covers it", () => {
    const rng = seededRandom("range");
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const n = randomNote({ low: "E3", high: "G3", rng });
      expect(n.midi).toBeGreaterThanOrEqual(52);
      expect(n.midi).toBeLessThanOrEqual(55);
      seen.add(n.toString());
    }
    expect([...seen].sort()).toEqual(["E3", "F#3", "F3", "G3"]);
  });

  test("scale notes are spelled by the scale", () => {
    const rng = seededRandom(3);
    const allowed = new Set(["F4", "G4", "A4", "Bb4", "C5", "D5", "E5", "F5"]);
    for (let i = 0; i < 100; i++) {
      const n = randomNote({ scale: "F major", low: "F4", high: "F5", rng });
      expect(allowed.has(n.toString())).toBe(true);
    }
  });

  test("flat preference and errors", () => {
    expect(
      randomNote({ low: "A#4", high: "A#4", prefer: "flat" }).toString()
    ).toBe("Bb4");
    expect(() => randomNote({ low: "C5", high: "C4" })).toThrow(RangeError);
    expect(() =>
      randomNote({ low: "C#4", high: "C#4", scale: "C major" })
    ).toThrow(RangeError);
  });

  test("randomNotes", () => {
    const notes = randomNotes(16, {
      seed: 11,
      scale: Scale.from("A4", "minorPentatonic"),
      low: "A3",
      high: "A5",
    });
    expect(notes.length).toBe(16);
    expect(
      randomNotes(16, {
        seed: 11,
        scale: "A4 minorPentatonic",
        low: "A3",
        high: "A5",
      }).map(String)
    ).toEqual(notes.map(String));
    expect(randomNotes(0)).toEqual([]);
    expect(() => randomNotes(-1)).toThrow(RangeError);
  });
});

describe("randomChord", () => {
  test("reproducible, from the dictionary", () => {
    const rng = seededRandom(2);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(randomChord({ rng }).quality ?? "");
    expect(seen.size).toBeGreaterThan(20);
    expect(randomChord({ seed: "x" }).toString()).toBe(
      randomChord({ seed: "x" }).toString()
    );
  });

  test("restricted roots and qualities", () => {
    const rng = seededRandom(5);
    for (let i = 0; i < 50; i++) {
      const c = randomChord({
        rng,
        roots: ["D", "Gb"],
        qualities: ["maj7", "min7"],
      });
      expect(["Dmaj7", "Dm7", "Gbmaj7", "Gbm7"]).toContain(c.toString());
      expect(c.root.octave).toBe(4);
    }
    expect(
      randomChord({ roots: ["C2"], qualities: ["maj"] }).root.toString()
    ).toBe("C2");
  });

  test("diatonic chords of a scale", () => {
    const rng = seededRandom(6);
    const triads = new Set(["D", "Em", "F#m", "G", "A", "Bm", "C#dim"]);
    const sevenths = new Set([
      "Dmaj7",
      "Em7",
      "F#m7",
      "Gmaj7",
      "A7",
      "Bm7",
      "C#m7b5",
    ]);
    for (let i = 0; i < 50; i++) {
      expect(
        triads.has(randomChord({ rng, scale: "D major" }).toString())
      ).toBe(true);
      expect(
        sevenths.has(
          randomChord({ rng, scale: "D major", seventh: true }).toString()
        )
      ).toBe(true);
    }
  });

  test("registered qualities can be drawn", () => {
    addChordType("randDemo", "P1 P4 P5", { suffix: "rd" });
    try {
      expect(
        randomChord({ roots: ["C"], qualities: ["randDemo"] }).toString()
      ).toBe("Crd");
    } finally {
      resetChordTypes();
    }
  });

  test("errors", () => {
    expect(() => randomChord({ roots: [] })).toThrow(RangeError);
    expect(() => randomChord({ qualities: ["nope"] })).toThrow(RangeError);
  });
});

describe("randomScale", () => {
  test("reproducible and filtered by tags or names", () => {
    expect(randomScale({ seed: 1 }).noteNames()).toEqual(
      randomScale({ seed: 1 }).noteNames()
    );
    const rng = seededRandom(9);
    for (let i = 0; i < 50; i++) {
      const s = randomScale({ rng, tags: ["pentatonic", "japanese"] });
      expect(scaleTags(s.name as string)).toContain("japanese");
      expect(s.size).toBe(5);
    }
    const s = randomScale({ names: ["yayueGong"], tonics: ["Eb3"] });
    expect(s.noteNames()).toEqual(["Eb3", "F3", "G3", "A3", "Bb3", "C4", "D4"]);
    expect(s.name).toBe("yayueGong");
  });

  test("errors", () => {
    expect(() => randomScale({ tags: "no-such-tag" })).toThrow(RangeError);
    expect(() => randomScale({ names: ["nope"] })).toThrow(RangeError);
  });
});
