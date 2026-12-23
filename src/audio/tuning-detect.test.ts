import { describe, expect, test } from "bun:test";
import type { NoteStreamInput } from "../analysis/types.js";
import { justIntonation } from "../tuning/historical.js";
import { equalTemperament } from "../tuning/tuning.js";
import { renderStream } from "./synth.js";
import {
  estimateTuning,
  fitTunings,
  pitchObservations,
} from "./tuning-detect.js";

const SR = 11025;
const PARTIALS = [1, 0.5, 0.33, 0.25, 0.2, 0.16];

const tune: NoteStreamInput = ["C4", "E4", "G4", "A4", "D5", "F4", "B3"].map(
  (pitch, i) => ({ pitch, start: i * 0.3, duration: 0.3 })
);
const triad: NoteStreamInput = ["C4", "E4", "G4"].map((pitch) => ({
  pitch,
  start: 0,
  duration: 1,
}));

describe("estimateTuning", () => {
  for (const ref of [432, 440, 447, 451]) {
    test(`recovers A4 = ${ref} within 1 Hz`, () => {
      const audio = renderStream(tune, {
        sampleRate: SR,
        waveform: PARTIALS,
        referenceA4: ref,
      });
      const est = estimateTuning(audio, SR);
      expect(Math.abs(est.referenceA4 - ref)).toBeLessThan(1);
      expect(est.offset).toBeCloseTo(1200 * Math.log2(ref / 440), 0);
      expect(est.confidence).toBeGreaterThan(0.99);
      expect(est.spread).toBeLessThan(3);
      // Every played pitch class is near the grid; the rest are unheard.
      const heard = est.pitchClasses.filter((p) => p.deviation !== null);
      expect(heard.map((p) => p.pitchClass)).toEqual([0, 2, 4, 5, 7, 9, 11]);
      for (const p of heard)
        expect(Math.abs(p.deviation ?? 99)).toBeLessThan(3);
      const total = est.pitchClasses.reduce((a, p) => a + p.weight, 0);
      expect(total).toBeCloseTo(1, 9);
    });
  }

  test("a reference a semitone away reads as its 440 equivalent", () => {
    // A4 = 415.3 puts every note on the 440 grid, one semitone down: audio
    // alone cannot tell the two apart, so the offset stays within ±50 cents.
    const audio = renderStream(tune, {
      sampleRate: SR,
      waveform: PARTIALS,
      referenceA4: 415.3,
    });
    const est = estimateTuning(audio, SR);
    expect(est.offset).toBeCloseTo(1200 * Math.log2(415.3 / 440) + 100, 0);
  });

  test("shows a just triad's thirds off the equal-tempered grid", () => {
    const just = renderStream(triad, {
      sampleRate: SR,
      waveform: PARTIALS,
      tuning: justIntonation(),
    });
    const tet = renderStream(triad, { sampleRate: SR, waveform: PARTIALS });
    const j = estimateTuning(just, SR);
    const t = estimateTuning(tet, SR);
    expect(t.spread).toBeLessThan(2);
    expect(j.spread).toBeGreaterThan(4);
    // The just major third sits ~14 cents below the root's grid line.
    const third =
      (j.pitchClasses[4]?.deviation ?? 0) - (j.pitchClasses[0]?.deviation ?? 0);
    expect(third).toBeCloseTo(-13.7, 0);
    const fifth =
      (j.pitchClasses[7]?.deviation ?? 0) - (j.pitchClasses[0]?.deviation ?? 0);
    expect(fifth).toBeCloseTo(2, 0);
  });

  test("accepts observations directly", () => {
    const obs = [440, 660, 880 * 2 ** (10 / 1200)].map((frequency) => ({
      time: 0,
      frequency,
      weight: 1,
    }));
    const est = estimateTuning(obs);
    expect(est.observations).toBe(3);
    expect(est.referenceA4).toBeGreaterThan(440);
  });

  test("rejects silence and bad input", () => {
    expect(() => estimateTuning(new Float32Array(SR), SR)).toThrow(
      "no pitched"
    );
    expect(() => estimateTuning([])).toThrow(RangeError);
    expect(() =>
      estimateTuning([{ time: 0, frequency: -1, weight: 1 }])
    ).toThrow("positive frequency");
    expect(() => (estimateTuning as (x: unknown) => unknown)("x")).toThrow(
      TypeError
    );
    expect(() =>
      (estimateTuning as (x: unknown) => unknown)(new Float32Array(8))
    ).toThrow("sample rate");
  });
});

describe("pitchObservations", () => {
  test("finds every note of a chord, without sub-harmonic ghosts", () => {
    const audio = renderStream(triad, { sampleRate: SR, waveform: PARTIALS });
    const obs = pitchObservations(audio, SR);
    const midi = new Set(
      obs.map((o) => Math.round(69 + 12 * Math.log2(o.frequency / 440)))
    );
    expect([...midi].sort()).toEqual([60, 64, 67]);
    for (const o of obs) expect(o.weight).toBeGreaterThan(0);
  });
});

describe("fitTunings", () => {
  const candidates = [
    equalTemperament(12),
    justIntonation(),
    equalTemperament(24),
    "Pythagorean",
  ];

  test("a just triad fits Just Intonation best", () => {
    const audio = renderStream(triad, {
      sampleRate: SR,
      waveform: PARTIALS,
      tuning: justIntonation(),
    });
    const ranked = fitTunings(audio, SR, candidates);
    expect(ranked[0]?.tuning.name).toBe(justIntonation().name);
    expect(ranked[0]?.error).toBeLessThan(1);
    const tet = ranked.find(
      (f) => f.tuning.size === 12 && f.tuning.name === "12-TET"
    );
    expect(tet?.error).toBeGreaterThan(4);
    // With the tonic known, degree 0 lands on C (A4 = 440 makes JI's C
    // 15.6 cents sharp of the equal-tempered C).
    const pinned = fitTunings(audio, SR, [justIntonation()], { tonic: 0 })[0];
    expect(pinned?.tonic).toBe(0);
    expect(pinned?.offset).toBeCloseTo(15.6, 0);
    const heard = pinned?.degrees
      .filter((d) => d.deviation !== null)
      .map((d) => d.degree);
    expect(heard).toEqual([0, 4, 7]);
  });

  test("an equal-tempered triad fits 12-TET best, ahead of finer EDOs", () => {
    const audio = renderStream(triad, { sampleRate: SR, waveform: PARTIALS });
    const ranked = fitTunings(audio, SR, candidates);
    expect(ranked.map((f) => f.tuning.name).slice(0, 2)).toEqual([
      "12-TET",
      "24-EDO",
    ]);
    expect(ranked[0]?.score).toBeLessThan(0.1);
    expect(ranked[0]?.tonic).toBe(0);
    expect(Math.abs(ranked[0]?.offset ?? 99)).toBeLessThan(1);
  });

  test("quarter tones fit 24-EDO, not 12-TET", () => {
    const obs = [0, 150, 350, 500, 700].map((c) => ({
      time: 0,
      frequency: 261.63 * 2 ** (c / 1200),
      weight: 1,
    }));
    const ranked = fitTunings(obs, [
      equalTemperament(12),
      equalTemperament(24),
    ]);
    expect(ranked[0]?.tuning.name).toBe("24-EDO");
    expect(ranked[1]?.score).toBeGreaterThan(0.5);
  });

  test("a detuned reference shows as the 12-TET offset", () => {
    const audio = renderStream(tune, {
      sampleRate: SR,
      waveform: PARTIALS,
      referenceA4: 432,
    });
    const fit = fitTunings(audio, SR, [equalTemperament(12)])[0];
    expect(fit?.offset).toBeCloseTo(1200 * Math.log2(432 / 440), 0);
  });

  test("rejects bad arguments", () => {
    const obs = [{ time: 0, frequency: 440, weight: 1 }];
    expect(() => fitTunings(obs, [])).toThrow("at least one tuning");
    expect(() => fitTunings(obs, ["no-such-tuning"])).toThrow();
    expect(() =>
      fitTunings(obs, [equalTemperament(12)], { tonic: 12 })
    ).toThrow("tonic");
  });
});
