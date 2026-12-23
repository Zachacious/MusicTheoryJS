import { describe, expect, test } from "bun:test";
import { detectAudioKey, detectAudioModulations } from "./audio-key.js";
import { beatChroma, chromaFrames } from "./beat-chroma.js";
import { analyzeStructure, noveltyCurve, selfSimilarity } from "./structure.js";

const SR = 11025;
const BEAT = 0.5; // 120 BPM

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** A chord of harmonic tones (three partials each), `seconds` long. */
function chord(midis: readonly number[], seconds: number): Float64Array {
  const n = Math.round(seconds * SR);
  const out = new Float64Array(n);
  for (const m of midis) {
    const f = hz(m);
    for (let h = 1; h <= 3; h++) {
      const w = (2 * Math.PI * f * h) / SR;
      const g = 0.2 / h;
      for (let i = 0; i < n; i++)
        out[i] = (out[i] as number) + g * Math.sin(w * i);
    }
  }
  return out;
}

function concat(parts: readonly Float64Array[]): Float64Array {
  const out = new Float64Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Adds an accented click on every beat. */
function withClicks(audio: Float64Array, offset: number): Float64Array {
  const out = audio.slice();
  for (let b = 0; offset + b * BEAT < audio.length / SR; b++) {
    const at = Math.round((offset + b * BEAT) * SR);
    const gain = b % 4 === 0 ? 1.2 : 0.6;
    for (let i = 0; i < 110 && at + i < out.length; i++) {
      out[at + i] =
        (out[at + i] as number) +
        gain * Math.sin((2 * Math.PI * 1500 * i) / SR) * Math.exp(-i / 33);
    }
  }
  return out;
}

// Triads (MIDI numbers) for two keys.
const C = [60, 64, 67];
const F = [65, 69, 72];
const G = [67, 71, 74];
const Am = [57, 60, 64];
const Dm = [62, 65, 69];
const E = [64, 68, 71];
const D = [62, 66, 69];
const Bb = [58, 62, 65];
const Eb = [63, 67, 70];
const A = [57, 61, 64];

const progression = (chords: readonly (readonly number[])[], beats: number) =>
  concat(chords.map((c) => chord(c, beats * BEAT)));

describe("chromaFrames / beatChroma", () => {
  test("frame chroma follows the sounding chord", () => {
    const audio = concat([chord(C, 1), chord(G, 1)]);
    const { times, chroma } = chromaFrames(audio, SR);
    const at = (t: number) =>
      chroma[times.findIndex((x) => x >= t)] as Float64Array;
    const top3 = (v: Float64Array) =>
      Array.from(v.keys())
        .sort((a, b) => (v[b] as number) - (v[a] as number))
        .slice(0, 3)
        .sort((a, b) => a - b);
    expect(top3(at(0.5))).toEqual([0, 4, 7]);
    expect(top3(at(1.5))).toEqual([2, 7, 11]);
  });

  test("one normalised vector per beat span, drums removed by HPSS", () => {
    const music = progression([C, C, F, F, G, G, C, C], 2);
    const audio = withClicks(music, 0);
    const beats = Array.from({ length: 17 }, (_, i) => i * BEAT);
    const spans = beatChroma(audio, SR, beats, { harmonic: true });
    expect(spans.length).toBe(16);
    expect(spans[3]?.start).toBe(1.5);
    expect(spans[3]?.end).toBe(2);
    for (const s of spans) {
      expect(s.chroma.length).toBe(12);
      expect(Math.max(...s.chroma)).toBeCloseTo(1, 12);
    }
    // Span 5 sits inside the F chord: F A C strongest.
    const v = spans[5]?.chroma as Float64Array;
    const top = Array.from(v.keys()).sort(
      (a, b) => (v[b] as number) - (v[a] as number)
    );
    expect(top.slice(0, 3).sort((a, b) => a - b)).toEqual([0, 5, 9]);
  });

  test("the constant-Q method agrees on the chord", () => {
    const audio = progression([Am, Am], 2);
    const spans = beatChroma(audio, SR, [0, 0.5, 1, 1.5], { method: "cqt" });
    expect(spans.length).toBe(3);
    const v = spans[1]?.chroma as Float64Array;
    const top = Array.from(v.keys()).sort(
      (a, b) => (v[b] as number) - (v[a] as number)
    );
    expect(top.slice(0, 3).sort((a, b) => a - b)).toEqual([0, 4, 9]);
  });

  test("edge cases and bad input", () => {
    const audio = chord(C, 1);
    expect(beatChroma(audio, SR, [0.5])).toEqual([]);
    // A span shorter than one hop still gets a vector.
    expect(beatChroma(audio, SR, [0.5, 0.501])[0]?.chroma.length).toBe(12);
    expect(() => beatChroma(audio, SR, [1, 0.5])).toThrow(RangeError);
    expect(() =>
      beatChroma(audio, SR, [0, 1], { method: "x" as unknown as "cqt" })
    ).toThrow(RangeError);
    expect(() => beatChroma(audio, SR, "0,1" as unknown as number[])).toThrow(
      TypeError
    );
    expect(() =>
      chromaFrames(audio, SR, { minFrequency: 900, maxFrequency: 100 })
    ).toThrow(RangeError);
  });
});

describe("detectAudioKey / detectAudioModulations", () => {
  test("whole-file key of a cadential progression", () => {
    const audio = progression([C, F, G, C], 4);
    expect(detectAudioKey(audio, SR)[0]?.key.toString()).toBe("C major");
    const minor = progression([Am, Dm, E, Am], 4);
    expect(detectAudioKey(minor, SR)[0]?.key.toString()).toBe("A minor");
  });

  test("drums do not move the key with harmonic: true", () => {
    const audio = withClicks(progression([C, F, G, C], 4), 0);
    expect(
      detectAudioKey(audio, SR, { harmonic: true })[0]?.key.toString()
    ).toBe("C major");
  });

  test("finds a modulation from C major to D major", () => {
    const inC = progression([C, F, G, C, Am, F, G, C], 4);
    const inD = progression([D, G, A, D, [59, 62, 66], G, A, D], 4);
    const audio = concat([inC, inD]);
    const segments = detectAudioModulations(audio, SR);
    expect(segments.map((s) => s.key.toString())).toEqual([
      "C major",
      "D major",
    ]);
    expect(Math.abs((segments[1]?.start as number) - 16)).toBeLessThan(2);
    expect(segments[0]?.start).toBe(0);
  });

  test("a single key comes back as one segment; silence as none", () => {
    const audio = progression([C, F, G, C, C, F, G, C], 3);
    const segments = detectAudioModulations(audio, SR);
    expect(segments.length).toBe(1);
    expect(segments[0]?.key.toString()).toBe("C major");
    expect(detectAudioModulations(new Float64Array(SR), SR)).toEqual([]);
  });
});

describe("selfSimilarity / noveltyCurve", () => {
  test("centred similarity separates unrelated vectors", () => {
    const m = selfSimilarity(
      [
        [1, 0.2, 0],
        [1, 0.2, 0],
        [0, 0.2, 1],
      ],
      { center: true }
    );
    expect(m[0]?.[1]).toBeCloseTo(1, 12);
    expect(m[0]?.[2] as number).toBeLessThan(0);
    expect(
      selfSimilarity([
        [0, 0],
        [1, 0],
      ])[0]?.[1]
    ).toBe(0);
    expect(selfSimilarity([])).toEqual([]);
    expect(() => selfSimilarity([[1, 2], [1]])).toThrow(RangeError);
    expect(() => selfSimilarity("x" as unknown as number[][])).toThrow(
      TypeError
    );
  });

  test("novelty peaks at the change and rejects odd kernels", () => {
    const a = [1, 0];
    const b = [0, 1];
    const features = [a, a, a, a, a, a, b, b, b, b, b, b];
    const nov = noveltyCurve(selfSimilarity(features), 6);
    expect(nov.indexOf(Math.max(...nov))).toBe(6);
    expect(() => noveltyCurve([], 3)).toThrow(RangeError);
  });
});

describe("analyzeStructure", () => {
  // A B A C, 16 beats each — a four-chord loop, two beats per chord,
  // played twice — with a click track for the beat tracker.
  const loop = (chords: readonly (readonly number[])[]) =>
    progression([...chords, ...chords], 2);
  const sectionA = loop([C, F, G, C]);
  const sectionB = loop([Bb, Eb, Bb, Eb]);
  const sectionC = loop([E, A, E, A]);
  const start = 0.25;
  const music = concat([
    new Float64Array(Math.round(start * SR)),
    sectionA,
    sectionB,
    sectionA,
    sectionC,
    new Float64Array(Math.round(0.3 * SR)),
  ]);
  const audio = withClicks(music, start);
  const truth = [8, 16, 24].map((s) => start + s);

  test("labels A B A C with boundaries within a beat (tracked beats)", () => {
    const song = analyzeStructure(audio, SR);
    expect(song.sections.map((s) => s.label).join("")).toBe("ABAC");
    expect(song.boundaries.length).toBe(3);
    song.boundaries.forEach((b, i) => {
      expect(Math.abs(b - (truth[i] as number))).toBeLessThan(BEAT);
    });
    expect(song.novelty.length).toBe(song.beats.length - 1);
    expect(song.sections[0]?.startBeat).toBe(0);
    expect(song.sections[3]?.endBeat).toBe(song.beats.length - 1);
  });

  test("uses given beats and the cqt method", () => {
    const beats = Array.from({ length: 65 }, (_, i) => start + i * BEAT);
    const song = analyzeStructure(audio, SR, {
      beats,
      method: "cqt",
      harmonic: false,
    });
    expect(song.sections.map((s) => s.label).join("")).toBe("ABAC");
    expect(song.boundaries).toEqual(truth);
    expect(song.beats).toBe(beats);
  });

  test("a stricter label threshold stops merging repeats", () => {
    const beats = Array.from({ length: 65 }, (_, i) => start + i * BEAT);
    const song = analyzeStructure(audio, SR, {
      beats,
      harmonic: false,
      labelThreshold: 1.01,
    });
    expect(song.sections.map((s) => s.label).join("")).toBe("ABCD");
  });

  test("edge cases and bad options", () => {
    const empty = analyzeStructure(audio, SR, { beats: [1] });
    expect(empty.sections).toEqual([]);
    expect(() =>
      analyzeStructure(audio, SR, { beats: [0, 1], minSection: 0 })
    ).toThrow(RangeError);
    expect(() =>
      analyzeStructure(audio, SR, { beats: [0, 1, 2], kernelSize: 5 })
    ).toThrow(RangeError);
  });
});
