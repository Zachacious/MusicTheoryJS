import { describe, expect, test } from "bun:test";
import type { MidiFile } from "../midi/types.js";
import {
  beatPositionAt,
  quantizeMidi,
  quantizeSeconds,
  quantizeStream,
  quantizeTick,
  quantizeToBeats,
} from "./quantize.js";

describe("quantizeTick", () => {
  test("snaps to the nearest grid line", () => {
    expect(quantizeTick(0, "16")).toBe(0);
    expect(quantizeTick(59, "16")).toBe(0);
    expect(quantizeTick(61, "16")).toBe(120);
    expect(quantizeTick(933, "16")).toBe(960);
    expect(quantizeTick(70, "4", 96)).toBe(96);
  });

  test("triplet grids", () => {
    expect(quantizeTick(150, "8t")).toBe(160);
    expect(quantizeTick(500, "8t")).toBe(480);
    expect(quantizeTick(81, "8t")).toBe(160);
  });
});

describe("quantizeSeconds", () => {
  test("snaps at the given tempo", () => {
    expect(quantizeSeconds(0.26, "16", 120)).toBe(0.25);
    expect(quantizeSeconds(1.13, "4", 60)).toBe(1);
    expect(quantizeSeconds(0, "8", 120)).toBe(0);
  });
});

describe("quantizeStream", () => {
  const played = [
    { pitch: "C4", start: 0.03, duration: 0.61, velocity: 90 },
    { pitch: "E4", start: 0.52, duration: 0.24 },
    { pitch: "G4", start: 1.02, duration: 0.05 },
  ];

  test("snaps starts, preserves everything else", () => {
    const q = quantizeStream(played, "8", 120);
    expect(q.map((e) => e.start)).toEqual([0, 0.5, 1]);
    expect(q.map((e) => e.duration)).toEqual([0.61, 0.24, 0.05]);
    expect(q[0]?.pitch).toBe("C4");
    expect(q[0]?.velocity).toBe(90);
    // Input untouched.
    expect(played[0]?.start).toBe(0.03);
  });

  test("durations snap with a one-grid floor", () => {
    const q = quantizeStream(played, "8", 120, { durations: true });
    expect(q.map((e) => e.duration)).toEqual([0.5, 0.25, 0.25]);
  });
});

describe("quantizeMidi", () => {
  const file: MidiFile = {
    format: 1,
    ppq: 480,
    tempo: 500000,
    timeSignature: { numerator: 4, denominator: 4 },
    tracks: [
      {
        name: "Keys",
        notes: [
          { note: 60, start: 37, duration: 431, velocity: 96, channel: 0 },
          { note: 64, start: 501, duration: 97, velocity: 80, channel: 0 },
        ],
      },
    ],
  };

  test("snaps starts, keeps file fields and durations", () => {
    const q = quantizeMidi(file, "8");
    expect(q.tracks[0]?.notes.map((n) => n.start)).toEqual([0, 480]);
    expect(q.tracks[0]?.notes.map((n) => n.duration)).toEqual([431, 97]);
    expect(q.tempo).toBe(500000);
    expect(q.timeSignature).toEqual({ numerator: 4, denominator: 4 });
    expect(q.tracks[0]?.name).toBe("Keys");
    // Input untouched.
    expect(file.tracks[0]?.notes[0]?.start).toBe(37);
  });

  test("duration snapping never reaches zero", () => {
    const q = quantizeMidi(file, "8", { durations: true });
    expect(q.tracks[0]?.notes.map((n) => n.duration)).toEqual([480, 240]);
  });

  test("ticks stay integers on non-divisible grids", () => {
    const odd: MidiFile = {
      format: 0,
      ppq: 100, // 8t grid = 100*4*2/(8*3) = 33.33... ticks
      tracks: [
        {
          notes: [
            { note: 60, start: 65, duration: 40, velocity: 64, channel: 0 },
          ],
        },
      ],
    };
    const q = quantizeMidi(odd, "8t", { durations: true });
    const n = q.tracks[0]?.notes[0];
    expect(Number.isInteger(n?.start)).toBe(true);
    expect(Number.isInteger(n?.duration)).toBe(true);
    expect(n?.start).toBe(67);
    expect(n?.duration).toBe(33);
  });
});

describe("beatPositionAt / quantizeToBeats", () => {
  const beats = [1, 1.5, 2, 3];

  test("interpolates within and extrapolates outside the grid", () => {
    expect(beatPositionAt(1, beats)).toBe(0);
    expect(beatPositionAt(1.75, beats)).toBe(1.5);
    expect(beatPositionAt(2.5, beats)).toBe(2.5);
    expect(beatPositionAt(3, beats)).toBe(3);
    expect(beatPositionAt(4, beats)).toBe(4);
    expect(beatPositionAt(0.75, beats)).toBe(-0.5);
  });

  test("rejects bad grids", () => {
    expect(() => beatPositionAt(1, [1])).toThrow(RangeError);
    expect(() => beatPositionAt(1, [1, 1])).toThrow(RangeError);
    expect(() => beatPositionAt(1, [1, Number.NaN])).toThrow(RangeError);
    expect(() => beatPositionAt("1" as unknown as number, beats)).toThrow(
      TypeError
    );
  });

  test("snaps starts and ends to subdivisions of the local beat", () => {
    const stream = [
      { pitch: "C4", start: 1.02, duration: 0.24, velocity: 90 },
      { pitch: "D4", start: 2.26, duration: 0.7 },
    ];
    const out = quantizeToBeats(stream, beats);
    expect(out).toEqual([
      { pitch: "C4", start: 0, duration: 0.5, velocity: 90 },
      { pitch: "D4", start: 2.25, duration: 0.75 },
    ]);
  });

  test("durations: false keeps the measured beat-length", () => {
    const out = quantizeToBeats(
      [{ pitch: "C4", start: 2, duration: 0.3 }],
      beats,
      { durations: false }
    );
    expect(out[0]?.start).toBe(2);
    expect(out[0]?.duration).toBeCloseTo(0.3, 12);
  });

  test("never quantizes a note to nothing", () => {
    const out = quantizeToBeats(
      [{ pitch: "C4", start: 1.5, duration: 0.01 }],
      beats,
      {
        subdivisions: 2,
      }
    );
    expect(out[0]?.duration).toBe(0.5);
  });

  test("beatLength scales detected beats to quarter notes exactly", () => {
    const sixEight = [0, 0.6, 1.2, 1.8];
    const out = quantizeToBeats(
      [
        { pitch: "C4", start: 0.2, duration: 0.2 },
        { pitch: "D4", start: 0.8, duration: 1.0 },
      ],
      sixEight,
      { beatLength: 1.5, subdivisions: 3 }
    );
    expect(out.map((e) => e.start)).toEqual([0.5, 2]);
    expect(out.map((e) => e.duration)).toEqual([0.5, 2.5]);
  });

  test("rejects bad options", () => {
    expect(() => quantizeToBeats([], beats, { subdivisions: 0 })).toThrow(
      RangeError
    );
    expect(() => quantizeToBeats([], beats, { subdivisions: 1.5 })).toThrow(
      RangeError
    );
    expect(() => quantizeToBeats([], beats, { beatLength: 0 })).toThrow(
      RangeError
    );
    expect(() => quantizeToBeats([], [0])).toThrow(RangeError);
  });
});

describe("quantizeMidi: events move with the notes", () => {
  test("programs, controllers, lyrics, markers, and key signatures snap", () => {
    const file = {
      format: 1,
      ppq: 480,
      tempoMap: [
        { tick: 0, tempo: 500000 },
        { tick: 1000, tempo: 400000 },
      ],
      markers: [{ tick: 470, text: "Verse" }],
      keySignatures: [{ tick: 10, key: "G major" }],
      tracks: [
        {
          notes: [
            { note: 60, start: 245, duration: 200, velocity: 90, channel: 0 },
          ],
          programs: [{ tick: 5, channel: 0, program: 32 }],
          controllers: [{ tick: 250, channel: 0, controller: 64, value: 127 }],
          lyrics: [{ tick: 230, text: "la" }],
        },
      ],
    };
    const q = quantizeMidi(file, "8");
    const track = q.tracks[0];
    expect(track?.notes[0]?.start).toBe(240);
    expect(track?.programs?.[0]?.tick).toBe(0);
    expect(track?.controllers?.[0]?.tick).toBe(240);
    expect(track?.lyrics?.[0]?.tick).toBe(240);
    expect(q.markers?.[0]?.tick).toBe(480);
    expect(q.keySignatures?.[0]?.tick).toBe(0);
    // the grid's own definition is untouched
    expect(q.tempoMap).toEqual(file.tempoMap);
  });

  test("files without those events gain no empty fields", () => {
    const q = quantizeMidi(
      { format: 0, ppq: 480, tracks: [{ notes: [] }] },
      "4"
    );
    expect(q.tracks[0]).toEqual({ notes: [] });
    expect("markers" in q).toBe(false);
  });
});
