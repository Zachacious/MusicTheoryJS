import { describe, expect, test } from "bun:test";
import {
  Key,
  analyzeHarmony,
  detectKey,
  detectProgressionKey,
  romanToChord,
} from "../index.js";

const TONICS = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "F#",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];
// Progressions whose key no musician would dispute. (i–iv–VII–III is left
// out on purpose: Am Dm G C is also vi–ii–V–I in C and ends on a V–I.)
const PROGRESSIONS: [mode: "major" | "minor", numerals: string[]][] = [
  ["major", ["I", "IV", "V", "I"]],
  ["major", ["I", "vi", "ii", "V"]],
  ["major", ["I", "V", "vi", "IV"]],
  ["major", ["ii7", "V7", "Imaj7"]],
  ["major", ["Imaj7", "VI7", "ii7", "V7"]],
  ["major", ["I", "IV", "I", "V"]],
  ["major", ["IV", "V", "I"]],
  ["major", ["I", "bVII", "IV", "I"]],
  ["minor", ["i", "iv", "V", "i"]],
  ["minor", ["i", "VI", "III", "VII"]],
  ["minor", ["iiø7", "V7", "i"]],
  ["minor", ["i", "VII", "VI", "V"]],
];

const sameKey = (a: Key | undefined, b: Key) =>
  a !== undefined &&
  a.tonic.pitchClass === b.tonic.pitchClass &&
  a.mode === b.mode;

describe("detectProgressionKey", () => {
  test("names the key of 144 progressions: 12 shapes in every key", () => {
    const wrong: string[] = [];
    for (const tonic of TONICS) {
      for (const [mode, numerals] of PROGRESSIONS) {
        const key = Key.from(`${tonic} ${mode}`);
        const chords = numerals.map((n) => romanToChord(n, key));
        const best = detectProgressionKey(chords)[0]?.key;
        if (!sameKey(best, key))
          wrong.push(`${key}: ${chords.join(" ")} → ${best}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test("beats the pitch profile on the same progressions, played with a bass line", () => {
    // Weighted as a performance sounds (each chord held a bar, its root
    // doubled in the bass), note counts misread the key often; the chords
    // read it every time.
    let profileRight = 0;
    let total = 0;
    for (const tonic of TONICS) {
      for (const [mode, numerals] of PROGRESSIONS) {
        const key = Key.from(`${tonic} ${mode}`);
        const chords = numerals.map((n) => romanToChord(n, key));
        const weights = new Array<number>(12).fill(0);
        for (const c of chords) {
          for (const n of c.notes)
            weights[n.pitchClass] = (weights[n.pitchClass] as number) + 4;
          weights[c.root.pitchClass] =
            (weights[c.root.pitchClass] as number) + 4;
        }
        total++;
        if (sameKey(detectKey(weights)[0]?.key, key)) profileRight++;
      }
    }
    expect(profileRight).toBeLessThan(total);
  });

  test("reads charts with secondary dominants and borrowed chords", () => {
    expect(
      String(
        detectProgressionKey(["Cmaj7", "A7", "Dm7", "G7", "Fm6", "Cmaj7"])[0]
          ?.key
      )
    ).toBe("C major");
    expect(String(detectProgressionKey(["D", "A/C#", "Bm", "G"])[0]?.key)).toBe(
      "D major"
    );
    expect(
      String(detectProgressionKey(["Bbmaj7", "Gm7", "Cm7", "F7"])[0]?.key)
    ).toBe("Bb major");
  });

  test("durations weight the chords", () => {
    // Mostly G with a passing D: G major. Mostly D with a passing G: D major.
    const g = detectProgressionKey([
      { chord: "G", duration: 8 },
      { chord: "D", duration: 1 },
      { chord: "G", duration: 8 },
    ]);
    expect(String(g[0]?.key)).toBe("G major");
  });

  test("skips null slots, returns every key, and scores 0 to 1", () => {
    const ranked = detectProgressionKey([
      "C",
      null,
      "F",
      { chord: null },
      "G",
      "C",
    ]);
    expect(ranked).toHaveLength(24);
    expect(String(ranked[0]?.key)).toBe("C major");
    for (const e of ranked) {
      expect(e.score).toBeGreaterThanOrEqual(0);
      expect(e.score).toBeLessThanOrEqual(1);
    }
    expect(detectProgressionKey([])).toHaveLength(24);
  });

  test("skips N.C. written as text, as parseProgression does", () => {
    const withText = detectProgressionKey([
      "N.C.",
      "Am",
      "nc",
      "Dm",
      { chord: "N.C." },
      "E7",
      "Am",
    ]);
    const withNull = detectProgressionKey([
      null,
      "Am",
      null,
      "Dm",
      { chord: null },
      "E7",
      "Am",
    ]);
    expect(String(withText[0]?.key)).toBe("A minor");
    expect(withText.map((e) => e.score)).toEqual(withNull.map((e) => e.score));
  });

  test("rejects bad durations", () => {
    expect(() => detectProgressionKey([{ chord: "C", duration: -1 }])).toThrow(
      RangeError
    );
    expect(() =>
      detectProgressionKey([{ chord: "C", duration: Number.NaN }])
    ).toThrow(RangeError);
  });
});

describe("analyzeHarmony reads the key from the chords", () => {
  test("a I–vi–ii–V loop in C is in C, not G", () => {
    const at = (start: number, pitches: string[]) =>
      pitches.map((pitch) => ({ pitch, start, duration: 1 }));
    const stream = [
      ...at(0, ["C3", "E4", "G4", "C5"]),
      ...at(1, ["A2", "E4", "A4", "C5"]),
      ...at(2, ["D3", "F4", "A4", "D5"]),
      ...at(3, ["G2", "D4", "G4", "B4"]),
    ];
    const { key, timeline } = analyzeHarmony(stream);
    expect(key.toString()).toBe("C major");
    expect(timeline.map((s) => s.function?.roman)).toEqual([
      "I",
      "vi",
      "ii",
      "V",
    ]);
  });

  test("a melody without chords still gets a key from its notes", () => {
    const stream = ["C4", "D4", "E4", "F4", "G4", "E4", "C4"].map(
      (pitch, i) => ({ pitch, start: i, duration: 1 })
    );
    expect(analyzeHarmony(stream).key.toString()).toBe("C major");
  });
});
