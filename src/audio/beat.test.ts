import { describe, expect, test } from "bun:test";
import { quantizeToBeats } from "../rhythm/quantize.js";
import { detectTempo, onsetStrength, trackBeats } from "./beat.js";

const SR = 11025;

/** Short decaying 1.5 kHz blips at the given times. */
function clickTrack(
  times: readonly number[],
  gains: readonly number[],
  seconds: number,
  sampleRate = SR
): Float64Array {
  const out = new Float64Array(Math.round(seconds * sampleRate));
  const len = Math.round(sampleRate * 0.01);
  times.forEach((t, j) => {
    const at = Math.round(t * sampleRate);
    for (let i = 0; i < len && at + i < out.length; i++) {
      out[at + i] =
        (out[at + i] as number) +
        (gains[j] as number) *
          Math.sin((2 * Math.PI * 1500 * i) / sampleRate) *
          Math.exp(-i / (sampleRate * 0.003));
    }
  });
  return out;
}

function grid(bpm: number, from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = 0; from + (i * 60) / bpm < to; i++)
    out.push(from + (i * 60) / bpm);
  return out;
}

/** Largest distance from each detected beat to its nearest true beat. */
function maxError(
  detected: readonly number[],
  truth: readonly number[]
): number {
  let worst = 0;
  for (const b of detected) {
    let best = Number.POSITIVE_INFINITY;
    for (const t of truth) best = Math.min(best, Math.abs(t - b));
    worst = Math.max(worst, best);
  }
  return worst;
}

describe("onsetStrength", () => {
  test("peaks at each click", () => {
    const times = [0.5, 1.5, 2.5];
    const env = onsetStrength(clickTrack(times, [1, 1, 1], 3), SR);
    expect(env.frameRate).toBeCloseTo(SR / 128, 9);
    const peaks: number[] = [];
    const v = env.values;
    const max = Math.max(...v);
    for (let i = 1; i < v.length - 1; i++) {
      const x = v[i] as number;
      if (
        x > 0.5 * max &&
        x >= (v[i - 1] as number) &&
        x > (v[i + 1] as number)
      ) {
        peaks.push(i / env.frameRate);
      }
    }
    expect(peaks.length).toBe(3);
    expect(maxError(peaks, times)).toBeLessThan(0.03);
  });

  test("rejects bad input", () => {
    expect(() => onsetStrength([0, 1] as unknown as Float64Array, SR)).toThrow(
      TypeError
    );
    expect(() => onsetStrength(new Float64Array(10), 0)).toThrow(RangeError);
    expect(() =>
      onsetStrength(new Float64Array(10), SR, { frameSize: 1000 })
    ).toThrow(RangeError);
  });
});

describe("detectTempo", () => {
  for (const bpm of [80, 100, 120, 140, 160]) {
    test(`click track at ${bpm} BPM within 2%`, () => {
      const times = grid(bpm, 0.3, 10);
      const gains = times.map((_, i) => (i % 4 === 0 ? 1 : 0.5));
      const tempo = detectTempo(clickTrack(times, gains, 10.5), SR);
      expect(Math.abs(tempo.bpm / bpm - 1)).toBeLessThan(0.02);
      expect(tempo.confidence).toBeGreaterThan(0);
      expect(tempo.candidates[0]?.bpm).toBe(tempo.bpm);
    });
  }

  test("reports the other tempo octave as a candidate", () => {
    const times = grid(120, 0.3, 10);
    const tempo = detectTempo(
      clickTrack(
        times,
        times.map(() => 1),
        10.5
      ),
      SR
    );
    expect(
      tempo.candidates.some(
        (c) =>
          Math.abs(c.bpm / 60 - 1) < 0.02 || Math.abs(c.bpm / 240 - 1) < 0.02
      )
    ).toBe(true);
    const total = tempo.candidates.reduce((s, c) => s + c.confidence, 0);
    expect(total).toBeCloseTo(1, 9);
  });

  test("the prior centre steers octave choice", () => {
    const times = grid(120, 0.3, 10);
    const audio = clickTrack(
      times,
      times.map(() => 1),
      10.5
    );
    const slow = detectTempo(audio, SR, { preferredBpm: 60, maxBpm: 100 });
    expect(Math.abs(slow.bpm / 60 - 1)).toBeLessThan(0.02);
  });

  test("silence falls back to the prior centre with zero confidence", () => {
    const tempo = detectTempo(new Float64Array(SR * 2), SR);
    expect(tempo.bpm).toBe(120);
    expect(tempo.confidence).toBe(0);
  });

  test("rejects a bad tempo range", () => {
    expect(() =>
      detectTempo(new Float64Array(SR), SR, { minBpm: 200, maxBpm: 100 })
    ).toThrow(RangeError);
  });
});

describe("trackBeats", () => {
  for (const bpm of [90, 120, 150]) {
    test(`4/4 click track at ${bpm} BPM: beats within 30 ms, downbeats on the accents`, () => {
      const times = grid(bpm, 0.3, 12);
      const gains = times.map((_, i) => (i % 4 === 0 ? 1 : 0.4));
      const track = trackBeats(clickTrack(times, gains, 12.5), SR);
      expect(Math.abs(track.bpm / bpm - 1)).toBeLessThan(0.02);
      expect(track.beats.length).toBe(times.length);
      expect(maxError(track.beats, times)).toBeLessThan(0.03);
      expect(track.meter.timeSignature).toBe("4/4");
      expect(track.meter.beatsPerBar).toBe(4);
      const accented = times.filter((_, i) => i % 4 === 0);
      expect(track.downbeats.length).toBe(accented.length);
      expect(maxError(track.downbeats, accented)).toBeLessThan(0.03);
    });
  }

  test("3/4 is read as triple", () => {
    const times = grid(120, 0.3, 12);
    const gains = times.map((_, i) => (i % 3 === 0 ? 1 : 0.4));
    const track = trackBeats(clickTrack(times, gains, 12.5), SR);
    expect(track.meter.timeSignature).toBe("3/4");
    expect(track.meter.subdivision).toBe(2);
    expect(
      maxError(
        track.downbeats,
        times.filter((_, i) => i % 3 === 0)
      )
    ).toBeLessThan(0.03);
  });

  test("6/8: dotted-quarter beats split in three", () => {
    const eighths = grid(300, 0.3, 12); // dotted quarter = 100 BPM
    const gains = eighths.map((_, i) =>
      i % 6 === 0 ? 1 : i % 3 === 0 ? 0.6 : 0.25
    );
    const beats = eighths.filter((_, i) => i % 3 === 0);
    const track = trackBeats(clickTrack(eighths, gains, 12.5), SR);
    expect(Math.abs(track.bpm / 100 - 1)).toBeLessThan(0.02);
    expect(maxError(track.beats, beats)).toBeLessThan(0.03);
    expect(track.meter.subdivision).toBe(3);
    expect(track.meter.timeSignature).toBe("6/8");
    expect(
      maxError(
        track.downbeats,
        eighths.filter((_, i) => i % 6 === 0)
      )
    ).toBeLessThan(0.03);
  });

  test("follows a tempo drift from 110 to 130 BPM", () => {
    const times: number[] = [];
    for (let t = 0.3; t < 14; t += 60 / (110 + (20 * t) / 14)) times.push(t);
    const gains = times.map((_, i) => (i % 4 === 0 ? 1 : 0.5));
    const track = trackBeats(clickTrack(times, gains, 14.5), SR);
    expect(track.beats.length).toBe(times.length);
    expect(maxError(track.beats, times)).toBeLessThan(0.03);
  });

  test("a forced tempo and meter are honoured", () => {
    const times = grid(120, 0.3, 8);
    const audio = clickTrack(
      times,
      times.map(() => 1),
      8.5
    );
    const track = trackBeats(audio, SR, { bpm: 120, beatsPerBar: 3 });
    expect(track.tempo.bpm).toBe(120);
    expect(track.meter.beatsPerBar).toBe(3);
    expect(track.meter.confidence).toBe(1);
    expect(maxError(track.beats, times)).toBeLessThan(0.03);
  });

  test("silence yields no beats", () => {
    const track = trackBeats(new Float64Array(SR * 2), SR);
    expect(track.beats).toEqual([]);
    expect(track.downbeats).toEqual([]);
  });

  test("works on Float32Array input at 22050 Hz", () => {
    const sr = 22050;
    const times = grid(100, 0.3, 8);
    const audio = Float32Array.from(
      clickTrack(
        times,
        times.map((_, i) => (i % 4 === 0 ? 1 : 0.5)),
        8.5,
        sr
      )
    );
    const track = trackBeats(audio, sr);
    expect(maxError(track.beats, times)).toBeLessThan(0.03);
  });

  test("rejects bad options", () => {
    const audio = new Float64Array(SR);
    expect(() => trackBeats(audio, SR, { bpm: -1 })).toThrow(RangeError);
    expect(() => trackBeats(audio, SR, { tightness: 0 })).toThrow(RangeError);
    expect(() =>
      trackBeats(audio, SR, { beatsPerBar: 5 as unknown as 4 })
    ).toThrow(RangeError);
  });
});

describe("quantizeToBeats on tracked beats", () => {
  test("a seconds-timed performance over a drifting pulse becomes beat-timed", () => {
    const times: number[] = [];
    for (let t = 0.3; t < 10; t += 60 / (100 + (20 * t) / 10)) times.push(t);
    const track = trackBeats(
      clickTrack(
        times,
        times.map((_, i) => (i % 4 === 0 ? 1 : 0.5)),
        10.5
      ),
      SR
    );
    // Notes played on beats 2, 3.5, and 6 (with 15 ms of human slop).
    const at = (beat: number): number => {
      const i = Math.floor(beat);
      const a = times[i] as number;
      return a + (beat - i) * ((times[i + 1] as number) - a);
    };
    const played = [
      { pitch: "C4", start: at(2) + 0.015, duration: at(3.5) - at(2) - 0.03 },
      { pitch: "D4", start: at(3.5) - 0.012, duration: at(4) - at(3.5) },
      { pitch: "E4", start: at(6) + 0.01, duration: at(8) - at(6) },
    ];
    const notes = quantizeToBeats(played, track.beats);
    expect(notes.map((n) => n.start)).toEqual([2, 3.5, 6]);
    expect(notes.map((n) => n.duration)).toEqual([1.5, 0.5, 2]);
    expect(notes[0]?.pitch).toBe("C4");
  });
});
