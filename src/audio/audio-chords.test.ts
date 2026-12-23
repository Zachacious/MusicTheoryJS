import { describe, expect, test } from "bun:test";
import { detectAudioChords } from "./audio-chords.js";

const SR = 8000;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Harmonic tones (three partials) for each MIDI note, summed. */
function chordAudio(
  midis: readonly number[],
  seconds: number,
  gain = 1
): number[] {
  const n = Math.round(SR * seconds);
  const out = new Array<number>(n).fill(0);
  for (const m of midis) {
    const f = hz(m);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      out[i] =
        (out[i] as number) +
        (gain *
          (Math.sin(2 * Math.PI * f * t) +
            0.5 * Math.sin(4 * Math.PI * f * t) +
            0.25 * Math.sin(6 * Math.PI * f * t))) /
          midis.length;
    }
  }
  return out;
}

const beatsFor = (seconds: number, every = 0.5) =>
  Array.from({ length: Math.round(seconds / every) + 1 }, (_, i) => i * every);

describe("detectAudioChords", () => {
  test("a I–vi–IV–V7 progression", () => {
    const audio = new Float64Array([
      ...chordAudio([48, 60, 64, 67], 2),
      ...chordAudio([45, 60, 64, 69], 2),
      ...chordAudio([41, 60, 65, 69], 2),
      ...chordAudio([43, 59, 62, 65, 67], 2),
    ]);
    const segments = detectAudioChords(audio, SR, { beats: beatsFor(8) });
    expect(segments.map((s) => s.symbol)).toEqual(["C", "Am", "F", "G7"]);
    expect(segments.map((s) => s.start)).toEqual([0, 2, 4, 6]);
    expect(segments.at(-1)?.end).toBe(8);
    expect(segments.map((s) => s.startBeat)).toEqual([0, 4, 8, 12]);
    for (const s of segments) {
      expect(s.score).toBeGreaterThan(0.7);
      expect(s.score).toBeLessThanOrEqual(1);
    }
  });

  test("a one-beat passing chord is smoothed away", () => {
    const audio = new Float64Array([
      ...chordAudio([48, 60, 64, 67], 1.5),
      ...chordAudio([50, 62, 65, 69], 0.5),
      ...chordAudio([48, 60, 64, 67], 2),
    ]);
    const smooth = detectAudioChords(audio, SR, {
      beats: beatsFor(4),
      changePenalty: 0.5,
    });
    expect(smooth.map((s) => s.symbol)).toEqual(["C"]);
    const literal = detectAudioChords(audio, SR, {
      beats: beatsFor(4),
      changePenalty: 0,
    });
    expect(literal.map((s) => s.symbol)).toEqual(["C", "Dm", "C"]);
  });

  test("silence is no chord", () => {
    const audio = new Float64Array([
      ...chordAudio([48, 60, 64, 67], 2),
      ...new Array(SR * 2).fill(0),
    ]);
    const segments = detectAudioChords(audio, SR, { beats: beatsFor(4) });
    expect(segments.map((s) => s.symbol)).toEqual(["C", "N.C."]);
    expect(segments[1]?.chord).toBeNull();
  });

  test("a bass on the third reads as a slash chord", () => {
    const audio = new Float64Array(chordAudio([52, 60, 64, 67, 72], 2));
    const [segment] = detectAudioChords(audio, SR, { beats: beatsFor(2) });
    expect(segment?.symbol).toBe("C/E");
    const [plain] = detectAudioChords(audio, SR, {
      beats: beatsFor(2),
      bass: false,
    });
    expect(plain?.symbol).toBe("C");
  });

  test("restricted vocabulary", () => {
    const audio = new Float64Array(chordAudio([43, 59, 62, 65, 67], 2));
    const [segment] = detectAudioChords(audio, SR, {
      beats: beatsFor(2),
      qualities: ["maj", "min"],
    });
    expect(segment?.symbol).toBe("G");
  });

  test("tracks beats when none are given", () => {
    const audio = new Float64Array(chordAudio([48, 60, 64, 67], 4));
    const segments = detectAudioChords(audio, SR);
    expect(segments.every((s) => s.symbol === "C" || s.symbol === "N.C.")).toBe(
      true
    );
  });

  test("errors and empty input", () => {
    const audio = new Float64Array(chordAudio([48, 60, 64, 67], 1));
    expect(detectAudioChords(audio, SR, { beats: [0] })).toEqual([]);
    expect(() =>
      detectAudioChords(audio, SR, { beats: [0, 1], changePenalty: -1 })
    ).toThrow(RangeError);
    expect(() =>
      detectAudioChords(audio, SR, { beats: [0, 1], noChordScore: Number.NaN })
    ).toThrow(RangeError);
  });
});
