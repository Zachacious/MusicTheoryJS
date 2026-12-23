import { describe, expect, test } from "bun:test";
import { Note } from "../note/note.js";
import { detectChord } from "./analysis.js";
import { Chord } from "./chord.js";
import {
  compareChord,
  detectChords,
  detectChordsFromWeights,
} from "./recognize.js";
import { simplifyChord } from "./simplify.js";
import { addChordType, removeChordType } from "./templates.js";

const symbols = (notes: Parameters<typeof detectChords>[0]) =>
  detectChords(notes).map((r) => r.symbol);
const top = (notes: Parameters<typeof detectChords>[0]) =>
  detectChords(notes)[0]?.symbol;

describe("detectChords: ranking", () => {
  test("root position beats an inversion of something else", () => {
    expect(symbols(["C4", "E4", "G4", "A4"])).toEqual(["C6", "Am7/C"]);
    expect(top(["F#4", "A4", "C5", "E5"])).toBe("F#m7b5");
    expect(top(["C4", "E4", "G4", "B4", "D5"])).toBe("Cmaj9");
  });

  test("inversions come back as slash chords", () => {
    expect(top(["E4", "G4", "C5"])).toBe("C/E");
    expect(top(["G4", "C5", "E5"])).toBe("C/G");
    expect(top(["D4", "G4", "B4"])).toBe("G/D");
    expect(top(["Bb3", "C4", "E4", "G4"])).toBe("C7/Bb");
    expect(top(["E4", "G#4", "C5"])).toBe("Caug/E");
  });

  test("left-out fifths, thirds and ninths", () => {
    expect(top(["C4", "E4", "B4"])).toBe("Cmaj7(no5)");
    expect(top(["C4", "G4", "B4"])).toBe("Cmaj7(no3)");
    expect(top(["C4", "E4", "Bb4"])).toBe("C7no5");
    expect(top(["C4", "E4", "Bb4", "D5", "A5"])).toBe("C13no5");
  });

  test("added tones and alterations", () => {
    expect(top(["C4", "E4", "G4", "Bb4", "D5", "F#5", "A5"])).toBe("C13#11");
    expect(top(["G3", "B3", "D4", "F4", "Ab4"])).toBe("G7b9");
    expect(top(["C4", "Eb4", "E4", "G4"])).toBe("Cadd#9");
  });

  test("symmetric chords root on the bass", () => {
    expect(top(["C4", "E4", "G#4"])).toBe("Caug");
    expect(top(["B3", "D4", "F4", "Ab4"])).toBe("Bdim7");
    expect(top(["G#4", "C4", "E4"])).toBe("Caug");
  });

  test("dyads", () => {
    expect(top(["C4", "G4"])).toBe("C5");
    expect(detectChords(["C4", "D4"])).toEqual([]);
    expect(detectChords(["C4", "E4"])).toEqual([]);
  });

  test("clusters and junk read as nothing", () => {
    expect(detectChords(["C4", "C#4", "D4"])).toEqual([]);
    expect(detectChords(["C4", "C#4", "D4", "D#4"])).toEqual([]);
    expect(detectChords([])).toEqual([]);
  });

  test("duplicates and octaves do not matter", () => {
    expect(top(["C3", "G3", "C4", "E4", "G4", "C5"])).toBe("C");
    expect(top(["E2", "C4", "G4", "E5"])).toBe("C/E");
  });

  test("confidence orders the readings", () => {
    const readings = detectChords(["C4", "E4", "G4", "A4"]);
    expect(readings[0]?.confidence).toBe(1);
    for (let i = 1; i < readings.length; i++) {
      expect(readings[i]?.confidence).toBeLessThanOrEqual(
        readings[i - 1]?.confidence as number
      );
    }
    for (const r of readings) {
      expect(r.confidence).toBeGreaterThan(0);
      expect(r.confidence).toBeLessThanOrEqual(1);
    }
  });
});

describe("detectChords: reading details", () => {
  test("fields of an exact reading", () => {
    const [r] = detectChords(["E4", "G4", "C5"]);
    expect(r?.root.toString()).toBe("C5");
    expect(r?.bass.toString()).toBe("E4");
    expect(r?.quality).toBe("maj");
    expect(r?.exact).toBe(true);
    expect(r?.omitted).toEqual([]);
    expect(r?.added).toEqual([]);
    expect(r?.chord.quality).toBe("maj");
    expect(r?.chord.bass?.letter).toBe("E");
  });

  test("fields of a reading with changes", () => {
    const [r] = detectChords(["C4", "E4", "B4"]);
    expect(r?.quality).toBe("maj7");
    expect(r?.omitted).toEqual(["P5"]);
    expect(r?.exact).toBe(false);
    expect(r?.chord.quality).toBeUndefined();
    const [s] = detectChords(["C4", "Eb4", "G4", "Bb4", "A5"]);
    expect(s?.symbol).toBe("Cm7(add13)");
    expect(s?.added).toEqual(["M13"]);
  });

  test("the root of the reading's chord is a chord tone it contains", () => {
    for (const r of detectChords(["D3", "C4", "E4", "G4"])) {
      expect(r.chord.notes.map((n) => n.pitchClass)).toContain(
        r.root.pitchClass
      );
    }
  });
});

describe("detectChords: spelling", () => {
  test("spelled input keeps its spelling", () => {
    expect(top(["Ab3", "C4", "Eb4", "F#4"])).toBe("AbGer+6");
    expect(top(["Ab3", "C4", "Eb4", "Gb4"])).toBe("Ab7");
    expect(top(["Ab3", "C4", "D4", "F#4"])).toBe("AbFr+6");
    expect(top(["Ab3", "C4", "F#4"])).toBe("AbIt+6");
    expect(
      detectChords(["C4", "E4", "G#4", "Bb4"])[0]?.chord.noteNames()
    ).toEqual(["C4", "E4", "G#4", "Bb4"]);
  });

  test("MIDI numbers are spelled for the chord they form", () => {
    expect(top([60, 64, 67])).toBe("C");
    expect(top([60, 64, 67, 70])).toBe("C7");
    expect(detectChords([60, 64, 67, 70])[0]?.chord.noteNames()).toEqual([
      "C4",
      "E4",
      "G4",
      "Bb4",
    ]);
    expect(top([70, 74, 77, 80])).toBe("Bb7");
    expect(top([61, 65, 68])).toBe("Db");
    expect(top([66, 70, 73])).toBe("F#");
    expect(top([63, 66, 70])).toBe("Ebm");
    expect(top([68, 72, 75])).toBe("Ab");
    expect(top([64, 67, 72])).toBe("C/E");
    expect(top([55, 59, 62, 65, 68])).toBe("G7b9");
  });

  test("an unspelled outside bass follows the chord's accidentals", () => {
    const readings = detectChords([70, 74, 77, 80]);
    expect(readings.some((r) => r.symbol === "Ddim/Bb")).toBe(true);
  });

  test("an unspelled reading never asks for the German sixth", () => {
    expect(top([56, 60, 63, 66])).toBe("Ab7");
  });
});

describe("detectChords: options", () => {
  test("exact", () => {
    // Cmaj7(no5) leaves a tone out and E5/C has a bass from outside the
    // chord, so neither is exact.
    expect(detectChords(["C4", "E4", "B4"], { exact: true })).toEqual([]);
    expect(
      detectChords(["C4", "E4", "G4", "A4"], { exact: true }).map(
        (r) => r.symbol
      )
    ).toEqual(["C6", "Am7/C"]);
  });

  test("a preferred root wins", () => {
    expect(
      detectChords(["C4", "E4", "G4", "A4"], { root: "A" })[0]?.symbol
    ).toBe("Am7/C");
    expect(
      detectChords(["C4", "E4", "G4", "A4"], { root: 57 })[0]?.symbol
    ).toBe("Am7/C");
  });

  test("registered qualities are recognised", () => {
    addChordType("recogDemo", "P1 M3 A5 P11", { suffix: "Madd11#5" });
    try {
      expect(detectChord(["C4", "E4", "G#4", "F5"])?.quality).toBe("recogDemo");
    } finally {
      removeChordType("recogDemo");
    }
  });

  test("bad notes throw", () => {
    expect(() => detectChords(["C4", "nope"])).toThrow();
    expect(() => detectChords([60.5])).toThrow(RangeError);
  });
});

describe("detectChord", () => {
  test("is the top reading", () => {
    expect(detectChord(["E4", "G4", "C5"])?.toString()).toBe("C/E");
    expect(detectChord(["C4", "E4", "B4"])?.toString()).toBe("Cmaj7(no5)");
    expect(detectChord([60, 64, 67])?.toString()).toBe("C");
    expect(detectChord(["C4", "C#4", "D4"])).toBeNull();
  });
});

describe("compareChord", () => {
  test("altered, added, missing", () => {
    const c = compareChord(["C4", "E4", "G#4", "Bb4", "D5"], "C7");
    expect(c.present.map(String)).toEqual(["C4", "E4", "Bb4"]);
    expect(c.missing).toEqual([]);
    expect(c.added.map(String)).toEqual(["D5"]);
    expect(c.altered.map((a) => [String(a.expected), String(a.found)])).toEqual(
      [["G4", "G#4"]]
    );
  });

  test("plain missing tones and duplicates", () => {
    const c = compareChord(["C3", "C4", "E4", "E5"], "Cmaj7");
    expect(c.present.map((n) => n.letter)).toEqual(["C", "E"]);
    expect(c.missing.map((n) => n.letter)).toEqual(["G", "B"]);
    expect(c.added).toEqual([]);
    expect(c.altered).toEqual([]);
  });

  test("a slash bass counts as a chord tone", () => {
    const c = compareChord(["D3", "C4", "E4", "G4"], "C/D");
    expect(c.added).toEqual([]);
    expect(c.missing).toEqual([]);
  });

  test("takes chords, numbers, and notes", () => {
    const c = compareChord([60, 64, 67], Chord.from("C"));
    expect(c.missing).toEqual([]);
    expect(compareChord([new Note("C4")], "C").missing.length).toBe(2);
  });
});

describe("detectChordsFromWeights", () => {
  const vector = (pcs: Record<number, number>) => {
    const v = new Array(12).fill(0);
    for (const [pc, w] of Object.entries(pcs)) v[Number(pc)] = w;
    return v;
  };

  test("clean triads and sevenths", () => {
    expect(
      detectChordsFromWeights(vector({ 0: 1, 4: 1, 7: 1 }))[0]?.symbol
    ).toBe("C");
    expect(
      detectChordsFromWeights(vector({ 9: 1, 0: 1, 4: 1 }))[0]?.symbol
    ).toBe("Am");
    expect(
      detectChordsFromWeights(vector({ 7: 1, 11: 1, 2: 1, 5: 1 }))[0]?.symbol
    ).toBe("G7");
    expect(
      detectChordsFromWeights(vector({ 10: 1, 2: 1, 5: 1 }))[0]?.symbol
    ).toBe("Bb");
  });

  test("noise lowers the score but keeps the answer", () => {
    const noisy = vector({
      0: 0.9,
      4: 0.8,
      7: 0.85,
      2: 0.1,
      9: 0.15,
      11: 0.05,
    });
    const [r] = detectChordsFromWeights(noisy);
    expect(r?.symbol).toBe("C");
    expect(r?.score).toBeLessThan(1);
    expect(r?.score).toBeGreaterThan(0.8);
  });

  test("bass weights give a slash bass", () => {
    const r = detectChordsFromWeights(vector({ 0: 1, 4: 1, 7: 1 }), {
      bass: vector({ 4: 1 }),
    })[0];
    expect(r?.symbol).toBe("C/E");
  });

  test("options and errors", () => {
    expect(
      detectChordsFromWeights(vector({ 0: 1, 4: 1, 7: 1 }), { limit: 2 })
    ).toHaveLength(2);
    expect(
      detectChordsFromWeights(vector({ 0: 1, 4: 1, 7: 1 }), {
        qualities: ["min"],
      })[0]?.quality
    ).toBe("min");
    expect(detectChordsFromWeights(new Array(12).fill(0))).toEqual([]);
    expect(() => detectChordsFromWeights([1, 2, 3])).toThrow(
      "12 pitch-class weights"
    );
    expect(() => detectChordsFromWeights(vector({ 0: -1 }))).toThrow(
      RangeError
    );
    expect(() => detectChordsFromWeights(vector({ 0: Number.NaN }))).toThrow(
      RangeError
    );
  });
});

describe("simplifyChord", () => {
  const cases: readonly (readonly [
    string,
    string,
    Parameters<typeof simplifyChord>[1]?,
  ])[] = [
    ["Cmaj9#11", "Cmaj7"],
    ["Cmaj7", "C"],
    ["C", "C"],
    ["C6/9", "C6"],
    ["C6", "C"],
    ["C7#5", "C7"],
    ["C7b5", "C7"],
    ["Caug", "Caug"],
    ["Cmaj7#5", "Cmaj7"],
    ["Bm7b5", "Bdim"],
    ["Bdim7", "Bdim"],
    ["G7sus4", "Gsus4"],
    ["C9sus4", "C7sus4"],
    ["Cm(maj7)", "Cm"],
    ["Cm11", "Cm7"],
    ["C7alt", "C7"],
    ["Fadd9", "F"],
    ["C5", "C5"],
    ["Csus2", "Csus2"],
    ["Am7/G", "Am"],
    ["G13b9", "G", { to: "triad" }],
    ["G13b9", "G7", { to: "seventh" }],
    ["C9/E", "C7/E", { keepBass: true }],
    ["Cm6", "Cm"],
  ];
  for (const [input, output, options] of cases) {
    test(`${input}${options ? ` ${JSON.stringify(options)}` : ""} → ${output}`, () => {
      expect(simplifyChord(input, options).toString()).toBe(output);
    });
  }
});

describe("detectChords: unspelled added tones and extension basses", () => {
  const cases: readonly (readonly [readonly number[], string])[] = [
    [[60, 64, 67, 70, 65], "C7(add11)"],
    [[60, 64, 68, 62], "C+add9"],
    [[60, 63, 67, 70, 61], "Cm7b9"],
    [[60, 63, 67, 70, 66], "Cm7#11"],
    [[60, 63, 67, 70, 69], "Cm7(add13)"],
    [[60, 62, 67, 70, 63], "Cm9"],
    [[60, 64, 70, 62, 68], "C9#5"],
    [[60, 63, 66, 69, 61], "Cdim7b9"],
    [[60, 65, 67, 70, 68], "C7sus4b13"],
    [[60, 64, 67, 71, 63], "Cmaj7#9"],
    [[60, 62, 67, 71], "Cmaj9(no3)"],
  ];
  for (const [midi, symbol] of cases) {
    test(`${midi.join(" ")} → ${symbol}`, () => {
      expect(detectChords(midi)[0]?.symbol).toBe(symbol);
    });
  }

  test("a bass on an extension ranks below the root-position reading", () => {
    const readings = detectChords([60, 63, 67, 70, 61]);
    expect(readings[0]?.symbol).toBe("Cm7b9");
    expect(readings[1]?.symbol).toBe("Eb7add6/C");
    expect(readings[1]?.confidence).toBeLessThan(
      readings[0]?.confidence as number
    );
  });
});

describe("detectChords: key context", () => {
  test("the same notes read differently in different keys", () => {
    const notes = ["C4", "E4", "G4", "A4"];
    expect(top(notes)).toBe("C6");
    expect(detectChords(notes, { key: "C major" })[0]?.symbol).toBe("C6");
    expect(detectChords(notes, { key: "A minor" })[0]?.symbol).toBe("Am7/C");
    expect(detectChord(notes, { key: "A minor" })?.toString()).toBe("Am7/C");
  });

  test("a Key instance or a { tonic, mode } object works too", async () => {
    const { Key } = await import("../key/key.js");
    expect(
      detectChords(["C4", "E4", "G4", "A4"], { key: Key.minor("A") })[0]?.symbol
    ).toBe("Am7/C");
    expect(
      detectChords(["C4", "E4", "G4", "A4"], {
        key: { tonic: "A", mode: "minor" },
      })[0]?.symbol
    ).toBe("Am7/C");
    expect(
      detectChords(["C4", "E4", "G4", "A4"], { key: { tonic: "C" } })[0]?.symbol
    ).toBe("C6");
  });

  test("clear readings do not change", () => {
    expect(
      detectChords(["E4", "G4", "C5"], { key: "E minor" })[0]?.symbol
    ).toBe("C/E");
    expect(
      detectChords(["Ab3", "C4", "Eb4", "F#4"], { key: "C major" })[0]?.symbol
    ).toBe("AbGer+6");
    expect(
      detectChords(["G3", "B3", "D4", "F4"], { key: "C major" })[0]?.symbol
    ).toBe("G7");
  });

  test("MIDI numbers are spelled in the key", () => {
    expect(detectChord([66, 70, 73], { key: "Db major" })?.toString()).toBe(
      "Gb"
    );
    expect(detectChord([66, 70, 73], { key: "E major" })?.toString()).toBe(
      "F#"
    );
    expect(detectChord([61, 65, 68], { key: "E major" })?.toString()).toBe(
      "C#"
    );
    expect(detectChord([61, 65, 68], { key: "Ab major" })?.toString()).toBe(
      "Db"
    );
    expect(detectChord([63, 66, 70], { key: "b minor" })?.toString()).toBe(
      "D#m"
    );
  });

  test("a key reorders readings without changing how well they fit", () => {
    const plain = detectChords(["C4", "E4", "G4", "A4"]);
    const inA = detectChords(["C4", "E4", "G4", "A4"], { key: "A minor" });
    expect(inA.map((r) => [r.symbol, r.confidence])).toEqual(
      [...plain].reverse().map((r) => [r.symbol, r.confidence])
    );
    const byRoot = detectChords(["C4", "E4", "G4", "A4"], { root: "A" });
    expect(byRoot.map((r) => r.confidence)).toEqual(
      inA.map((r) => r.confidence)
    );
  });

  test("bad key names throw", () => {
    expect(() => detectChords(["C4", "E4", "G4"], { key: "H major" })).toThrow(
      'key must be a key name such as "A minor"'
    );
  });
});

describe("detectChords: the tonic in the bass", () => {
  test("C Eb G Bb Ab is Cm7b13 in C minor, Abmaj9/C otherwise", () => {
    const notes = [60, 63, 67, 70, 68];
    expect(detectChords(notes)[0]?.symbol).toBe("Abmaj9/C");
    expect(detectChords(notes, { key: "C minor" })[0]?.symbol).toBe("Cm7b13");
    expect(detectChords(notes, { key: "Eb major" })[0]?.symbol).toBe(
      "Abmaj9/C"
    );
  });
});
