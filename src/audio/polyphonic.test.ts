import { describe, expect, test } from "bun:test";
import type { NoteStreamInput } from "../analysis/types.js";
import { transcribePolyphonic } from "./polyphonic.js";
import { renderStream } from "./synth.js";

const SR = 22050;
/** Piano-like: 1/h partials, fast attack, decaying to a lower sustain. */
const PIANO = {
  sampleRate: SR,
  waveform: [1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.14, 0.12],
  decay: 0.4,
  sustain: 0.4,
  release: 0.1,
};

function names(stream: NoteStreamInput, sr = SR) {
  return transcribePolyphonic(
    renderStream(stream, { ...PIANO, sampleRate: sr }),
    sr
  );
}

/** Note names in pitch order, for chords whose onsets differ by a frame. */
const sorted = (notes: ReturnType<typeof transcribePolyphonic>) =>
  [...notes]
    .sort((a, b) => a.pitch.midi - b.pitch.midi)
    .map((n) => n.pitch.toString());

const chord = (pitches: string[], start: number, duration: number) =>
  pitches.map((pitch) => ({ pitch, start, duration }));

describe("transcribePolyphonic", () => {
  test("a C major triad then a dyad: every pitch, no extras", () => {
    const notes = names([
      ...chord(["C4", "E4", "G4"], 0, 0.6),
      ...chord(["D4", "F4"], 0.8, 0.6),
    ]);
    expect(notes.map((n) => n.pitch.toString())).toEqual([
      "C4",
      "E4",
      "G4",
      "D4",
      "F4",
    ]);
    for (const n of notes.slice(0, 3)) {
      expect(n.start).toBeLessThan(0.03);
      expect(Math.abs(n.duration - 0.7)).toBeLessThan(0.08); // + release
    }
    for (const n of notes.slice(3))
      expect(Math.abs(n.start - 0.8)).toBeLessThan(0.03);
  });

  test("open voicings, a seventh chord, and octaves", () => {
    expect(
      names(chord(["C3", "G3", "E4"], 0, 0.6)).map((n) => n.pitch.toString())
    ).toEqual(
      ["C3", "E4", "G3"].sort((a, b) =>
        a === "C3" ? -1 : b === "C3" ? 1 : a === "G3" ? -1 : 1
      )
    );
    const seventh = names(chord(["G3", "B3", "D4", "F4"], 0, 0.6));
    expect(seventh.map((n) => n.pitch.midi).sort((a, b) => a - b)).toEqual([
      55, 59, 62, 65,
    ]);
    const octave = names(chord(["A2", "A3"], 0, 0.6));
    expect(octave.map((n) => n.pitch.toString())).toEqual(["A2", "A3"]);
  });

  test("a melody over a held bass", () => {
    const notes = names([
      { pitch: "C3", start: 0, duration: 1 },
      { pitch: "E5", start: 0, duration: 0.25 },
      { pitch: "D5", start: 0.25, duration: 0.25 },
      { pitch: "C5", start: 0.5, duration: 0.5 },
    ]);
    expect(notes.map((n) => n.pitch.toString())).toEqual([
      "C3",
      "E5",
      "D5",
      "C5",
    ]);
    expect(notes[0]?.duration).toBeGreaterThan(1);
  });

  test("velocity follows level; repeated notes split", () => {
    const vel = names([
      { pitch: "C4", start: 0, duration: 0.5, velocity: 120 },
      { pitch: "G4", start: 0, duration: 0.5, velocity: 50 },
    ]);
    expect(vel[0]?.velocity).toBe(127);
    expect(vel[1]?.velocity ?? 127).toBeLessThan(90);
    const repeated = names([
      { pitch: "A4", start: 0, duration: 0.3 },
      { pitch: "A4", start: 0.3, duration: 0.3 },
    ]);
    expect(repeated.map((n) => n.pitch.toString())).toEqual(["A4", "A4"]);
    expect(Math.abs((repeated[1]?.start ?? 0) - 0.3)).toBeLessThan(0.05);
  });

  test("works at 11025 Hz too", () => {
    const notes = names(chord(["F3", "A3", "C4"], 0, 0.5), 11025);
    expect(sorted(notes)).toEqual(["F3", "A3", "C4"]);
  });

  test("silence, empty input, and bad options", () => {
    expect(transcribePolyphonic(new Float32Array(0), SR)).toEqual([]);
    expect(transcribePolyphonic(new Float32Array(SR), SR)).toEqual([]);
    const x = new Float32Array(100);
    expect(() => transcribePolyphonic(x, -1)).toThrow(RangeError);
    expect(() => transcribePolyphonic(x, SR, { hop: 1.5 })).toThrow("hop");
    expect(() => transcribePolyphonic(x, SR, { referenceA4: 0 })).toThrow(
      "referenceA4"
    );
  });
});
