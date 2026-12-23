import { describe, expect, test } from "bun:test";
import type { NoteStreamInput } from "../analysis/types.js";
import { Note } from "../note/note.js";
import { melody } from "../sequence/stream.js";
import { extractMelody, trackMelody } from "./melody.js";
import { renderStream } from "./synth.js";

const SR = 22050;
const PARTIALS = [1, 0.6, 0.4, 0.3, 0.2, 0.15, 0.1, 0.08];

/** Deterministic white noise. */
function noise(n: number, level: number, seed = 1): Float32Array {
  const out = new Float32Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (s * 16807) % 2147483647;
    out[i] = level * (s / 2147483647 - 0.5);
  }
  return out;
}

function mix(...parts: Float32Array[]): Float32Array {
  const n = Math.max(...parts.map((p) => p.length));
  const out = new Float32Array(n);
  for (const p of parts) {
    for (let i = 0; i < p.length; i++) {
      out[i] = (out[i] as number) + (p[i] as number);
    }
  }
  return out;
}

/** Lead over a quieter chordal accompaniment and noise. */
function scene(lead: NoteStreamInput, length: number) {
  const pad: NoteStreamInput = [
    ...["C3", "E3", "G3"].map((pitch) => ({ pitch, start: 0, duration: 2 })),
    ...["G2", "D3", "B3"].map((pitch) => ({ pitch, start: 2, duration: 2 })),
  ];
  const opts = {
    tempo: 120,
    sampleRate: SR,
    waveform: PARTIALS,
    duration: length,
  };
  return mix(
    renderStream(lead, { ...opts, gain: 0.5 }),
    renderStream(pad, { ...opts, gain: 0.18 }),
    noise(Math.round(length * SR), 0.05)
  );
}

describe("trackMelody", () => {
  test("follows the lead over accompaniment and noise", () => {
    // Eighth notes at 120 BPM, with a rest; times are in beats.
    const lead = melody(
      ["E5", "D5", "C5", "D5", "E5", "G5", null, "C5", "A4", "B4", "C5", "D5"],
      "8"
    );
    const audio = scene(lead, 3.2);
    const track = trackMelody(audio, SR);
    const truth = (t: number): number | null => {
      const e = lead.find(
        (n) => t >= n.start * 0.5 && t < (n.start + n.duration) * 0.5
      );
      return e === undefined ? null : e.pitch.frequency;
    };
    let voiced = 0;
    let correct = 0;
    for (const f of track) {
      const want = truth(f.time);
      if (want === null) continue;
      voiced++;
      if (
        f.frequency !== null &&
        Math.abs(1200 * Math.log2(f.frequency / want)) < 50
      ) {
        correct++;
      }
    }
    expect(voiced).toBeGreaterThan(200);
    expect(correct / voiced).toBeGreaterThanOrEqual(0.85);
    // Frames are 10 ms apart and centred on their time.
    expect((track[1]?.time ?? 0) - (track[0]?.time ?? 0)).toBeCloseTo(0.01, 3);
  });

  test("pitches resolve finer than the 10-cent grid", () => {
    const tone = renderStream([{ pitch: "A4", start: 0, duration: 1 }], {
      sampleRate: SR,
      waveform: PARTIALS,
      referenceA4: 443,
    });
    const mid = trackMelody(tone, SR).filter(
      (f) => f.time > 0.2 && f.time < 0.8
    );
    for (const f of mid) {
      expect(Math.abs(1200 * Math.log2((f.frequency ?? 0) / 443))).toBeLessThan(
        2
      );
    }
  });

  test("silence and empty input are unvoiced", () => {
    expect(trackMelody(new Float32Array(0), SR)).toEqual([]);
    const quiet = trackMelody(new Float32Array(4410), SR);
    expect(quiet.every((f) => f.frequency === null && f.salience === 0)).toBe(
      true
    );
  });

  test("rejects bad parameters", () => {
    const x = new Float32Array(1000);
    expect(() => trackMelody(x, 0)).toThrow(RangeError);
    expect(() => trackMelody(x, SR, { hop: 0 })).toThrow("hop");
    expect(() => trackMelody(x, SR, { frameSize: 10 })).toThrow("frameSize");
    expect(() =>
      trackMelody(x, SR, { minFrequency: 500, maxFrequency: 100 })
    ).toThrow("frequency range");
  });
});

describe("extractMelody", () => {
  test("transcribes the lead as notes, ignoring the accompaniment", () => {
    const lead = melody(["E5", "D5", "C5", "D5", "E5", "G5", "E5", "C5"], "8");
    const notes = extractMelody(scene(lead, 2.1), SR);
    expect(notes.map((n) => n.pitch.toString())).toEqual(
      lead.map((n) => n.pitch.toString())
    );
    notes.forEach((n, i) => {
      expect(Math.abs(n.start - i * 0.25)).toBeLessThan(0.04);
      expect(n.duration).toBeGreaterThan(0.18);
      expect(n.velocity ?? 0).toBeGreaterThan(64);
    });
  });

  test("rounds against a given reference pitch and spelling", () => {
    const tone = renderStream([{ pitch: "Bb4", start: 0, duration: 0.6 }], {
      sampleRate: SR,
      waveform: PARTIALS,
      referenceA4: 415, // Baroque pitch: Bb sounds where A does at 440
    });
    expect(extractMelody(tone, SR).map((n) => n.pitch.toString())).toEqual([
      "A4",
    ]);
    const notes = extractMelody(tone, SR, { referenceA4: 415, prefer: "flat" });
    expect(notes.map((n) => n.pitch.toString())).toEqual(["Bb4"]);
    expect(notes[0]?.pitch).toBeInstanceOf(Note);
    expect(() => extractMelody(tone, SR, { referenceA4: 0 })).toThrow(
      "referenceA4"
    );
  });

  test("vibrato across a semitone boundary stays one note", () => {
    const n = SR;
    const tone = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      // ±60 cents at 5 Hz around A4.
      const f = 440 * 2 ** ((60 * Math.sin((2 * Math.PI * 5 * i) / SR)) / 1200);
      phase += f / SR;
      tone[i] =
        0.5 * Math.sin(2 * Math.PI * phase) +
        0.25 * Math.sin(4 * Math.PI * phase);
    }
    expect(extractMelody(tone, SR).map((e) => e.pitch.toString())).toEqual([
      "A4",
    ]);
  });
});
