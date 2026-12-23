import { describe, expect, test } from "bun:test";
import { intervalName } from "../interval/interval.js";
import { Note } from "../note/note.js";
import { Chord, chord } from "./chord.js";
import { parseChordSymbol, tryParseChordSymbol } from "./parse.js";
import { allChordTags, chordTags, chordTypesByTag } from "./tags.js";
import {
  CHORD_DEFINITIONS,
  addChordType,
  chordCommonness,
  removeChordType,
} from "./templates.js";

const names = (symbol: string) => Chord.from(symbol).noteNames();
const sym = (symbol: string) => Chord.from(symbol).toString();

describe("slash chords", () => {
  test("parse with the bass an octave below the root", () => {
    expect(names("C/E")).toEqual(["E3", "C4", "E4", "G4"]);
    expect(names("Am/G")).toEqual(["G4", "A4", "C5", "E5"]);
    expect(names("F/C")).toEqual(["C4", "F4", "A4", "C5"]);
    expect(names("Cadd9/G")).toEqual(["G3", "C4", "E4", "G4", "D5"]);
  });

  test("the bass always sounds below the root", () => {
    for (const s of ["C/E", "C/D", "C/B", "Bb7/Ab", "G/F#", "Db/Cb", "E/G#"]) {
      const c = Chord.from(s);
      const bass = c.notes[0] as Note;
      expect(bass.midi).toBeLessThan(c.root.midi);
      expect(c.root.midi - bass.midi).toBeLessThan(12);
    }
  });

  test("print, compare, transpose and round-trip", () => {
    expect(sym("C/E")).toBe("C/E");
    expect(sym("Csus2/G")).toBe("Csus2/G");
    expect(sym("C6/9/E")).toBe("C6/9/E");
    expect(sym("Cm7b5/Gb")).toBe("Cm7b5/Gb");
    expect(Chord.from("C/E").equals(Chord.from("C/E"))).toBe(true);
    expect(Chord.from("C/E").equals(Chord.from("C"))).toBe(false);
    expect(Chord.from("C/E").equals(Chord.from("C/G"))).toBe(false);
    expect(Chord.from("C").equals(Chord.from("C/E"))).toBe(false);
    expect(Chord.from("C/E").transpose("M2").toString()).toBe("D/F#");
    const json = JSON.stringify(Chord.from("C/E"));
    expect(JSON.parse(json)).toEqual({
      root: "C4",
      intervals: ["P1", "M3", "P5"],
      quality: "maj",
      bass: "E3",
    });
    expect(Chord.fromJSON(json).equals(Chord.from("C/E"))).toBe(true);
    expect(chord({ root: "C4", quality: "maj", bass: "E3" }).toString()).toBe(
      "C/E"
    );
  });

  test("a bass that names the root is dropped", () => {
    expect(Chord.from("C/C").bass).toBeUndefined();
    expect(sym("C/C")).toBe("C");
  });

  test("6/9 stays a quality, not a slash", () => {
    expect(sym("C6/9")).toBe("C6/9");
    expect(Chord.from("C6/9").bass).toBeUndefined();
  });

  test("bad basses are rejected", () => {
    expect(tryParseChordSymbol("C/H")).toBeNull();
    expect(tryParseChordSymbol("C/")).toBeNull();
    expect(() => Chord.from("C/X")).toThrow(SyntaxError);
  });

  test("inversion keeps the bass", () => {
    expect(Chord.from("C/G").invert().bass?.letter).toBe("G");
  });
});

describe("modifiers in symbols", () => {
  const cases: readonly (readonly [string, string, string])[] = [
    ["Dmaj7no5", "Dmaj7(no5)", "P1 M3 M7"],
    ["C7omit3", "C7(no3)", "P1 P5 m7"],
    ["C9(no3)", "C9(no3)", "P1 P5 m7 M9"],
    ["C7(b9,#11)", "C7b9#11", "P1 M3 P5 m7 m9 A11"],
    ["C7(#5)", "Caug7", "P1 M3 A5 m7"],
    ["Cm(maj7)", "CmMaj7", "P1 m3 P5 M7"],
    ["Cm7(add13)", "Cm7(add13)", "P1 m3 P5 m7 M13"],
    ["C7(13)", "C7add6", "P1 M3 P5 m7 M13"],
    ["C7sus2", "C7sus2", "P1 M2 P5 m7"],
    ["Cm7sus4", "C7sus4", "P1 P4 P5 m7"],
    ["Cmaj7#5#11", "Cmaj7#5#11", "P1 M3 A5 M7 A11"],
    ["C(b5)", "CMb5", "P1 M3 d5"],
    ["C(add#11)", "C(#11)", "P1 M3 P5 A11"],
    ["C9(no root)", "C9(no1)", "M3 P5 m7 M9"],
    ["Cm(maj9)", "CmMaj9", "P1 m3 P5 M7 M9"],
    ["C13(no5)", "C13no5", "P1 M3 m7 M9 M13"],
    ["C7(+5)", "Caug7", "P1 M3 A5 m7"],
    ["C7(-9)", "C7b9", "P1 M3 P5 m7 m9"],
    ["C♭7(♭9)", "Cb7b9", "P1 M3 P5 m7 m9"],
  ];
  for (const [input, printed, intervals] of cases) {
    test(`${input} → ${printed}`, () => {
      const c = Chord.from(input);
      expect(c.intervals.map(intervalName).join(" ")).toBe(intervals);
      if (!printed.includes("no1")) expect(c.toString()).toBe(printed);
    });
  }

  test("an exact result takes the dictionary quality", () => {
    expect(parseChordSymbol("C7(b9,#11)").quality).toBe("dom7b9s11");
    expect(parseChordSymbol("C7(b9,#11)").exact).toBe(true);
    expect(Chord.from("C7(b9,#11)").quality).toBe("dom7b9s11");
    expect(parseChordSymbol("Dmaj7no5").quality).toBe("maj7");
    expect(parseChordSymbol("Dmaj7no5").exact).toBe(false);
    expect(Chord.from("Dmaj7no5").quality).toBeUndefined();
  });

  test("a printed symbol parses back to the same tones", () => {
    for (const s of [
      "Dmaj7no5",
      "C7(b9,#11)",
      "Cm7(add13)",
      "Cmaj7#5#11",
      "C(add#11)",
      "C7omit3",
      "Cm(maj9)/G",
    ]) {
      const once = Chord.from(s);
      const again = Chord.from(once.toString());
      expect(again.noteNames()).toEqual(once.noteNames());
    }
  });

  test("errors say what went wrong", () => {
    expect(() => parseChordSymbol("Cno7")).toThrow("has no 7th to omit");
    expect(() => parseChordSymbol("Cadd5")).toThrow(SyntaxError);
    expect(() => parseChordSymbol("C7(b9")).toThrow(SyntaxError);
    expect(() => parseChordSymbol("C7b9)")).toThrow(SyntaxError);
    expect(() => parseChordSymbol("Cwhat")).toThrow(
      'unrecognised chord symbol: "Cwhat"'
    );
    expect(() => parseChordSymbol("H7")).toThrow(SyntaxError);
    expect(tryParseChordSymbol("Cno7")).toBeNull();
    expect(tryParseChordSymbol("C(9")).toBeNull();
    expect(tryParseChordSymbol("C7(9)")?.quality).toBe("dom9");
  });

  test("unicode accidentals and whitespace", () => {
    expect(sym("  C7(♯11) ")).toBe("C7#11");
    expect(sym("B♭/D")).toBe("Bb/D");
  });
});

describe("Chord building methods", () => {
  test("omit", () => {
    expect(Chord.from("Cmaj7").omit(5).toString()).toBe("Cmaj7(no5)");
    expect(Chord.from("C9").omit(9).toString()).toBe("C7");
    expect(() => Chord.from("C").omit(7)).toThrow(RangeError);
    expect(() => Chord.from("C").omit(7)).toThrow(
      "omit(): the chord has no 7th"
    );
  });

  test("add", () => {
    expect(Chord.from("C").add(9).toString()).toBe("Cadd9");
    expect(Chord.from("C").add("9").toString()).toBe("Cadd9");
    expect(Chord.from("Cm7").add(13).toString()).toBe("Cm7(add13)");
    expect(Chord.from("C7").add("#11").toString()).toBe("C7#11");
    expect(() => Chord.from("C").add(5)).toThrow(RangeError);
    expect(() => Chord.from("Cmaj7").add("maj")).toThrow(
      "add() takes a chord degree"
    );
    expect(() => Chord.from("C9").add(9)).toThrow("already contains");
  });

  test("alter", () => {
    expect(Chord.from("C7").alter("#5").toString()).toBe("Caug7");
    expect(Chord.from("C9").alter("b9").toString()).toBe("C7b9");
    expect(Chord.from("C7").alter("b5").toString()).toBe("C7b5");
    expect(() => Chord.from("C7").alter("9")).toThrow("raised or lowered");
  });

  test("sus", () => {
    expect(Chord.from("G7").sus().toString()).toBe("G7sus4");
    expect(Chord.from("D").sus(2).toString()).toBe("Dsus2");
    expect(Chord.from("Dm").sus(4).toString()).toBe("Dsus4");
    expect(() => Chord.from("D").sus(3 as 2)).toThrow("sus() takes 2 or 4");
  });

  test("withBass", () => {
    expect(Chord.from("C").withBass("E").toString()).toBe("C/E");
    expect(Chord.from("C").withBass(new Note("Bb2")).toString()).toBe("C/Bb");
    expect(Chord.from("C").withBass(52).toString()).toBe("C/E");
    expect(Chord.from("C/E").withBass(null).toString()).toBe("C");
    expect(Chord.from("C/E").withBass(null).bass).toBeUndefined();
  });

  test("methods keep the bass and never mutate", () => {
    const c = Chord.from("C/E");
    const d = c.add(9);
    expect(d.toString()).toBe("Cadd9/E");
    expect(c.toString()).toBe("C/E");
  });
});

describe("toString fallbacks", () => {
  test("tones with no fitting quality print as note names", () => {
    const cluster = new Chord("C4", [
      { steps: 0, semitones: 0 },
      { steps: 1, semitones: 1 },
      { steps: 1, semitones: 2 },
    ]);
    expect(cluster.toString()).toBe("C4,Db4,D4");
  });

  test("an inversion without a root interval still prints note names", () => {
    expect(Chord.from("C").invert().toString()).toBe("E4,G4,C5");
  });
});

describe("chord tags", () => {
  test("families and sizes", () => {
    expect(chordTags("maj")).toEqual(["triad", "major", "common"]);
    expect(chordTags("dom7")).toEqual(["seventh", "dominant", "common"]);
    expect(chordTags("min7b5")).toContain("half-diminished");
    expect(chordTags("dim7")).toContain("diminished");
    expect(chordTags("dimMaj7")).toContain("diminished");
    expect(chordTags("aug")).toEqual(["triad", "augmented", "common"]);
    expect(chordTags("sus4")).toContain("suspended");
    expect(chordTags("maj6")).toContain("sixth");
    expect(chordTags("dom13")).toContain("extended");
    expect(chordTags("add9")).toContain("added-tone");
    expect(chordTags("power")).toEqual(["dyad", "power", "common"]);
  });

  test("altered and non-tertian", () => {
    expect(chordTags("dom7s9")).toContain("altered");
    expect(chordTags("aug7")).toContain("altered");
    expect(chordTags("maj7s11")).toContain("altered");
    expect(chordTags("maj9")).not.toContain("altered");
    expect(chordTags("min7b5")).not.toContain("altered");
    expect(chordTags("augAdd9")).not.toContain("altered");
    expect(chordTags("ger6")).toEqual(["non-tertian", "augmented-sixth"]);
    expect(chordTags("quartal")).toContain("non-tertian");
    expect(chordTags("splitThird")).toContain("split-third");
  });

  test("every quality has a size or a non-tertian tag", () => {
    const sizes = [
      "dyad",
      "triad",
      "seventh",
      "extended",
      "added-tone",
      "non-tertian",
    ];
    for (const def of CHORD_DEFINITIONS) {
      expect(chordTags(def.name).some((t) => sizes.includes(t))).toBe(true);
    }
  });

  test("filtering", () => {
    expect(chordTypesByTag("augmented-sixth")).toEqual(["it6", "fr6", "ger6"]);
    expect(chordTypesByTag("half-diminished")).toEqual(["min7b5", "min9b5"]);
    expect(chordTypesByTag(["seventh", "minor"])).toContain("min7");
    expect(chordTypesByTag(["seventh", "minor"])).not.toContain("min9");
    expect(chordTypesByTag("no-such-tag")).toEqual([]);
    expect(chordTypesByTag({ any: ["quartal", "quintal"] })).toEqual([
      "quartal",
      "quintal",
    ]);
    expect(allChordTags()).toContain("augmented-sixth");
    expect(allChordTags()).toEqual([...allChordTags()].sort());
  });

  test("commonness", () => {
    expect(chordCommonness("maj")).toBe(0);
    expect(chordCommonness("dom7b9")).toBe(1);
    expect(chordCommonness("mins5")).toBe(2);
    expect(chordCommonness("not-a-quality")).toBe(1);
    expect(() => chordTags("not-a-quality")).toThrow(RangeError);
  });

  test("registered qualities derive tags and take extra ones", () => {
    addChordType("tagDemo", "P1 m3 P5 m7 P11", { tags: ["rare", "demo"] });
    try {
      expect(chordTags("tagDemo")).toContain("minor");
      expect(chordTags("tagDemo")).toContain("demo");
      expect(chordCommonness("tagDemo")).toBe(2);
      expect(chordTypesByTag("demo")).toEqual(["tagDemo"]);
    } finally {
      removeChordType("tagDemo");
    }
  });
});

describe("new qualities", () => {
  test("augmented sixths spell their sixth", () => {
    expect(names("AbGer+6")).toEqual(["Ab4", "C5", "Eb5", "F#5"]);
    expect(names("AbFr+6")).toEqual(["Ab4", "C5", "D5", "F#5"]);
    expect(names("AbIt+6")).toEqual(["Ab4", "C5", "F#5"]);
  });

  test("split third, quintal, 7sus2", () => {
    expect(names("Cadd#9")).toEqual(["C4", "E4", "G4", "D#5"]);
    expect(names("Cquintal")).toEqual(["C4", "G4", "D5", "A5"]);
    expect(names("C7sus2")).toEqual(["C4", "D4", "G4", "Bb4"]);
  });
});
