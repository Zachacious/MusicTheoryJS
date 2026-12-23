import { describe, expect, test } from "bun:test";
import { Chord } from "../chord/chord.js";
import { CHORD_QUALITIES } from "../chord/templates.js";
import {
  chordToNashville,
  formatNashville,
  formatNashvilleNumber,
  nashvilleToChord,
  parseNashville,
  parseNashvilleNumber,
  tryParseNashvilleNumber,
} from "./nashville.js";

describe("parsing Nashville numbers", () => {
  test("degree, accidental, quality, bass", () => {
    const n = parseNashvilleNumber("b7maj7/2");
    expect(n.degree).toBe(7);
    expect(n.alteration).toBe(-1);
    expect(n.quality).toBe("maj7");
    expect(n.bass).toEqual({ degree: 2, alteration: 0 });
    expect(n.symbol).toBe("b7maj7/2");
    expect(parseNashvilleNumber("#4m7b5").quality).toBe("min7b5");
    expect(parseNashvilleNumber("#4ø").symbol).toBe("#4m7b5");
    expect(parseNashvilleNumber("1/b7").bass).toEqual({
      degree: 7,
      alteration: -1,
    });
    expect(parseNashvilleNumber(" 5sus4 ").quality).toBe("sus4");
    expect(parseNashvilleNumber("bb7").alteration).toBe(-2);
  });

  test("suffixes containing a slash", () => {
    expect(parseNashvilleNumber("16/9").quality).toBe("maj69");
    expect(parseNashvilleNumber("16/9/5").bass).toEqual({
      degree: 5,
      alteration: 0,
    });
  });

  test("rejects what is not a number", () => {
    for (const bad of [
      "",
      "0",
      "8",
      "x",
      "1zz",
      "#b4",
      "5/8",
      "5/",
      "/5",
      "IV",
    ]) {
      expect(tryParseNashvilleNumber(bad)).toBeNull();
      expect(() => parseNashvilleNumber(bad)).toThrow(SyntaxError);
    }
  });

  test("every dictionary quality round-trips through its symbol", () => {
    for (const quality of CHORD_QUALITIES) {
      for (const alteration of [-1, 0, 1]) {
        const symbol = formatNashvilleNumber({
          degree: 3,
          alteration,
          quality,
          bass: { degree: 5, alteration: 0 },
        });
        const back = parseNashvilleNumber(symbol);
        expect(back.quality).toBe(quality);
        expect(back.alteration).toBe(alteration);
        expect(back.bass).toEqual({ degree: 5, alteration: 0 });
        expect(back.symbol).toBe(symbol);
      }
    }
  });
});

describe("resolving in a key", () => {
  test("major keys", () => {
    const chords = parseNashville("1 2m 3m 4 5 6m 7dim", "G major").map((c) =>
      c.chord.toString()
    );
    expect(chords).toEqual(["G", "Am", "Bm", "C", "D", "Em", "F#dim"]);
    expect(
      parseNashville("1 b3 b6 b7", "Eb").map((c) => c.chord.toString())
    ).toEqual(["Eb", "Gb", "Cb", "Db"]);
  });

  test("minor keys count from the minor tonic", () => {
    expect(
      parseNashville("1m 4m 5 b6 b7 b3", "e minor").map((c) =>
        c.chord.toString()
      )
    ).toEqual(["Em", "Am", "B", "C", "D", "G"]);
  });

  test("slash basses are key degrees in octave 3", () => {
    const [one, five] = parseNashville("1/3 5/7", "F major");
    expect(one?.chord.toString()).toBe("F/A");
    expect(one?.bass?.toString()).toBe("A3");
    expect(five?.chord.toString()).toBe("C/E");
    expect(five?.bass?.toString()).toBe("E3");
    expect(nashvilleToChord("4", "C").bass).toBeNull();
  });

  test("separators", () => {
    expect(
      parseNashville("1, 4 | 5,,1", "A").map((c) => c.chord.toString())
    ).toEqual(["A", "D", "E", "A"]);
    expect(parseNashville("   ", "A")).toEqual([]);
  });

  test("accepts a parsed number", () => {
    const n = parseNashvilleNumber("2m7");
    expect(nashvilleToChord(n, "Bb major").chord.toString()).toBe("Cm7");
  });
});

describe("charting chords", () => {
  test("the roadmap example", () => {
    expect(
      formatNashville(["C", "F", "G/B", "Am", "Dm7", "Bb"], "C major")
    ).toBe("1 4 5/7 6m 2m7 b7");
  });

  test("chromatic roots read against the major scale", () => {
    expect(chordToNashville("Eb", "C").symbol).toBe("b3");
    expect(chordToNashville("F#m7b5", "C").symbol).toBe("#4m7b5");
    expect(chordToNashville("Db", "C").symbol).toBe("b2");
    expect(chordToNashville("Ab", "C").symbol).toBe("b6");
    expect(chordToNashville("E7", "C").symbol).toBe("37");
    // Spelled by letter: G# is a raised 5, Ab a lowered 6.
    expect(chordToNashville("G#dim7", "C").symbol).toBe("#5dim7");
  });

  test("bass from objects and Chord instances", () => {
    expect(chordToNashville({ chord: "Am7", bass: "G" }, "C").symbol).toBe(
      "6m7/5"
    );
    expect(chordToNashville(Chord.from("Dm"), "C").symbol).toBe("2m");
    expect(chordToNashville({ root: "D4", quality: "min7" }, "C").symbol).toBe(
      "2m7"
    );
    // "6/9" is a suffix, not a bass note.
    expect(chordToNashville("C6/9", "C").symbol).toBe("16/9");
  });

  test("chart and parse round-trip on several keys", () => {
    const progression = [
      "1",
      "4/1",
      "5/7",
      "6m",
      "2m7",
      "b7",
      "57sus4",
      "1maj7",
    ];
    for (const k of [
      "C major",
      "Gb major",
      "F# major",
      "a minor",
      "bb minor",
    ]) {
      const chart = parseNashville(progression.join(" "), k);
      const inputs = chart.map((c) =>
        c.bass === null ? c.chord : { chord: c.chord, bass: c.bass }
      );
      expect(formatNashville(inputs, k)).toBe(
        progression.map((p) => parseNashvilleNumber(p).symbol).join(" ")
      );
    }
  });

  test("errors", () => {
    expect(() => chordToNashville(new Chord("C4", []), "C")).toThrow(
      RangeError
    );
    expect(() => chordToNashville("Hm", "C")).toThrow();
  });
});
