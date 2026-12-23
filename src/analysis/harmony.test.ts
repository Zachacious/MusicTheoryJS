import { describe, expect, test } from "bun:test";
import { Chord } from "../chord/chord.js";
import { Key } from "../key/key.js";
import { Note } from "../note/note.js";
import {
  analyzeHarmony,
  detectCadences,
  harmonicRhythm,
  romanProgression,
} from "./harmony.js";
import type { NoteStream } from "./types.js";

const cMajor = Key.major("C");

describe("romanProgression", () => {
  test("labels a I-V-vi-IV in C", () => {
    const chords = ["C", "G", "Am", "F"].map((s) => Chord.from(s));
    expect(romanProgression(chords, cMajor)).toEqual(["I", "V", "vi", "IV"]);
  });

  test("preserves nulls", () => {
    expect(romanProgression([Chord.from("C"), null], cMajor)).toEqual([
      "I",
      null,
    ]);
  });
});

describe("detectCadences", () => {
  test("authentic V-I", () => {
    const chords = ["C", "F", "G", "C"].map((s) => Chord.from(s));
    expect(detectCadences(chords, cMajor)).toContainEqual({
      type: "authentic",
      index: 2,
    });
  });

  test("plagal IV-I", () => {
    const chords = ["C", "F", "C"].map((s) => Chord.from(s));
    expect(detectCadences(chords, cMajor)).toContainEqual({
      type: "plagal",
      index: 1,
    });
  });

  test("deceptive V-vi", () => {
    const chords = ["C", "G", "Am"].map((s) => Chord.from(s));
    expect(detectCadences(chords, cMajor)).toContainEqual({
      type: "deceptive",
      index: 1,
    });
  });

  test("half cadence ending on V", () => {
    const chords = ["C", "Am", "F", "G"].map((s) => Chord.from(s));
    expect(detectCadences(chords, cMajor)).toContainEqual({
      type: "half",
      index: 3,
    });
  });
});

describe("harmonicRhythm", () => {
  test("durations and mean", () => {
    const r = harmonicRhythm([
      { start: 0, end: 2, chord: null },
      { start: 2, end: 6, chord: null },
    ]);
    expect(r.durations).toEqual([2, 4]);
    expect(r.mean).toBe(3);
  });
});

describe("analyzeHarmony end-to-end", () => {
  const stream: NoteStream = [
    { pitch: new Note("C4"), start: 0, duration: 2 },
    { pitch: new Note("E4"), start: 0, duration: 2 },
    { pitch: new Note("G4"), start: 0, duration: 2 },
    { pitch: new Note("G4"), start: 2, duration: 2 },
    { pitch: new Note("B4"), start: 2, duration: 2 },
    { pitch: new Note("D5"), start: 2, duration: 2 },
    { pitch: new Note("C4"), start: 4, duration: 2 },
    { pitch: new Note("E4"), start: 4, duration: 2 },
    { pitch: new Note("G4"), start: 4, duration: 2 },
  ];

  test("detects key, labels romans, and finds the authentic cadence", () => {
    const result = analyzeHarmony(stream, { key: cMajor });
    expect(result.timeline.map((s) => s.roman)).toEqual(["I", "V", "I"]);
    expect(result.cadences).toContainEqual({ type: "authentic", index: 1 });
  });

  test("auto-detects the key when none is given", () => {
    // Tonic-emphasised so key detection is unambiguous (long C chords).
    const cHeavy: NoteStream = [
      { pitch: new Note("C4"), start: 0, duration: 8 },
      { pitch: new Note("E4"), start: 0, duration: 8 },
      { pitch: new Note("G4"), start: 0, duration: 8 },
      { pitch: new Note("F4"), start: 8, duration: 2 },
      { pitch: new Note("A4"), start: 8, duration: 2 },
      { pitch: new Note("C5"), start: 8, duration: 2 },
      { pitch: new Note("C4"), start: 10, duration: 8 },
      { pitch: new Note("E4"), start: 10, duration: 8 },
      { pitch: new Note("G4"), start: 10, duration: 8 },
    ];
    const result = analyzeHarmony(cHeavy);
    expect(result.key.toString()).toBe("C major");
    expect(result.timeline.length).toBeGreaterThan(0);
  });
});

describe("analyzeHarmony at scale", () => {
  // A melody of n eighth notes on a C major scale, so every note is a span.
  const run = (n: number): NoteStream =>
    Array.from({ length: n }, (_, i) => ({
      pitch: Note.fromMidi([60, 62, 64, 65, 67, 69, 71, 72][i % 8] ?? 60),
      start: i / 2,
      duration: 0.5,
    }));
  // The fastest of three runs: a pause for garbage collection only ever
  // makes a run slower, so the minimum is the noise-resistant measure.
  const time = (stream: NoteStream) => {
    analyzeHarmony(stream, { key: cMajor });
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      analyzeHarmony(stream, { key: cMajor });
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  };

  test("takes time in proportion to the number of notes", () => {
    // Linear work grows 4× from 2,000 to 8,000 notes; quadratic work 16×.
    const small = Math.max(time(run(2000)), 0.5);
    const large = time(run(8000));
    expect(large / small).toBeLessThan(8);
  });

  test("links each span to the next sounding chord", () => {
    const at = (start: number, notes: string[]) =>
      notes.map((n) => ({ pitch: Note.from(n), start, duration: 1 }));
    // Ab7 then a silent beat then G: the Ab7 still sees the G, so it reads
    // as a German sixth (alone it would be bVI7).
    const stream = [
      ...at(0, ["Ab3", "C4", "Eb4", "Gb4"]),
      ...at(2, ["G3", "B3", "D4"]),
    ];
    const { timeline } = analyzeHarmony(stream, {
      key: cMajor,
      boundaries: [0, 1, 2, 3],
    });
    expect(timeline[1]?.chord).toBeNull();
    expect(timeline[0]?.function?.roman).toBe("Ger+6");
  });
});
