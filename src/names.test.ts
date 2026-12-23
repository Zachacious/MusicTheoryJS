import { describe, expect, test } from "bun:test";
import { Chord } from "./chord/chord.js";
import { chordInversion, chordLongName } from "./chord/names.js";
import { intervalConsonance, intervalLongName } from "./interval/names.js";
import { parseInterval } from "./interval/parse.js";
import { solfege } from "./key/solfege.js";
import { formatNoteIn, parseNoteIn } from "./note/names.js";

describe("intervalLongName", () => {
  test("simple, compound, altered, descending", () => {
    expect(intervalLongName("P1")).toBe("perfect unison");
    expect(intervalLongName("m2")).toBe("minor second");
    expect(intervalLongName("A4")).toBe("augmented fourth");
    expect(intervalLongName("d5")).toBe("diminished fifth");
    expect(intervalLongName("P8")).toBe("perfect octave");
    expect(intervalLongName("M9")).toBe("major ninth");
    expect(intervalLongName("P15")).toBe("perfect double octave");
    expect(intervalLongName("M17")).toBe("major 17th");
    expect(intervalLongName("m23")).toBe("minor 23rd");
    expect(intervalLongName("AA4")).toBe("doubly augmented fourth");
    expect(intervalLongName("dd7")).toBe("doubly diminished seventh");
    expect(intervalLongName("-P5")).toBe("descending perfect fifth");
    expect(intervalLongName(7)).toBe("perfect fifth");
    expect(intervalLongName(parseInterval("m3"))).toBe("minor third");
  });
});

describe("intervalConsonance", () => {
  test("common-practice classes", () => {
    for (const p of ["P1", "P5", "P8", "P12", "P15"]) {
      expect(intervalConsonance(p)).toBe("perfect-consonance");
    }
    for (const i of ["m3", "M3", "m6", "M6", "M10", "m13"]) {
      expect(intervalConsonance(i)).toBe("imperfect-consonance");
    }
    for (const d of [
      "m2",
      "M2",
      "m7",
      "M7",
      "A4",
      "d5",
      "A2",
      "d4",
      "A5",
      "M9",
    ]) {
      expect(intervalConsonance(d)).toBe("dissonance");
    }
  });
  test("the fourth depends on the voices", () => {
    expect(intervalConsonance("P4")).toBe("dissonance");
    expect(intervalConsonance("P4", { upperVoices: true })).toBe(
      "perfect-consonance"
    );
    expect(intervalConsonance("P11", { upperVoices: true })).toBe(
      "perfect-consonance"
    );
  });
});

describe("chordLongName", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["C", "C major"],
    ["Cm7", "C minor seventh"],
    ["F#m7b5", "F sharp half-diminished seventh"],
    ["Bb7(b9,#11)", "B flat dominant seventh flat nine sharp eleven"],
    ["Dmaj7no5", "D major seventh no fifth"],
    ["C9(no3)", "C dominant ninth no third"],
    ["C/E", "C major over E"],
    ["Cadd9/G", "C add nine over G"],
    ["AbGer+6", "A flat German augmented sixth"],
    ["C13no5", "C dominant thirteenth no fifth"],
    ["Cm7(add13)", "C minor seventh add thirteen"],
    ["Cbmaj7", "C flat major seventh"],
    ["C5", "C power chord"],
  ];
  for (const [symbol, name] of cases) {
    test(`${symbol} → ${name}`, () => expect(chordLongName(symbol)).toBe(name));
  }
  test("chords from recognition and methods name their base", () => {
    expect(chordLongName(Chord.from("Cmaj7").omit(5))).toBe(
      "C major seventh no fifth"
    );
    expect(chordLongName(Chord.from("C7").add("#11"))).toBe(
      "C dominant seventh sharp eleven"
    );
  });
  test("unnamed tone sets fall back to note names", () => {
    const cluster = new Chord("C4", [
      { steps: 0, semitones: 0 },
      { steps: 1, semitones: 1 },
      { steps: 1, semitones: 2 },
    ]);
    expect(chordLongName(cluster)).toBe("C4, Db4, D4");
  });
});

describe("chordInversion", () => {
  test("slash chords and inverted voicings", () => {
    expect(chordInversion("C")).toBe(0);
    expect(chordInversion("C/E")).toBe(1);
    expect(chordInversion("C/G")).toBe(2);
    expect(chordInversion("G7/F")).toBe(3);
    expect(chordInversion("C/D")).toBe(null);
    expect(chordInversion("C9/D")).toBe(null);
    expect(chordInversion(Chord.from("C").invert())).toBe(1);
    expect(chordInversion(Chord.from("C7").invert().invert().invert())).toBe(3);
  });
});

describe("formatNoteIn / parseNoteIn", () => {
  const german: readonly (readonly [string, string])[] = [
    ["C4", "C4"],
    ["C#4", "Cis4"],
    ["Db4", "Des4"],
    ["Eb4", "Es4"],
    ["Ebb4", "Eses4"],
    ["F#4", "Fis4"],
    ["Ab4", "As4"],
    ["Abb4", "Asas4"],
    ["Bb4", "B4"],
    ["Bbb4", "Heses4"],
    ["B4", "H4"],
    ["B#4", "His4"],
    ["Cb4", "Ces4"],
  ];
  test("German both ways", () => {
    for (const [english, name] of german) {
      expect(formatNoteIn(english, "german")).toBe(name);
      expect(parseNoteIn(name, "german").toString()).toBe(english);
    }
    expect(parseNoteIn("fis", "german").toString()).toBe("F#4");
    expect(parseNoteIn("Bes3", "german").toString()).toBe("Bbb3");
  });
  test("fixed-do solfège both ways", () => {
    expect(formatNoteIn("G#4", "solfege")).toBe("Sol#4");
    expect(
      formatNoteIn("Bb4", "solfege", {
        unicodeAccidentals: true,
        octave: false,
      })
    ).toBe("Si♭");
    expect(parseNoteIn("Ré♭", "solfege").toString()).toBe("Db4");
    expect(parseNoteIn("sol##3", "solfege").toString()).toBe("G##3");
    expect(parseNoteIn("Fax", "solfege").toString()).toBe("F##4");
    expect(parseNoteIn("Ut", "solfege").toString()).toBe("C4");
    for (const n of ["C4", "D#4", "Gb5", "Bbb3", "E#2"]) {
      expect(
        parseNoteIn(formatNoteIn(n, "solfege"), "solfege").toString()
      ).toBe(n);
    }
  });
  test("english passes through", () => {
    expect(formatNoteIn("F#4", "english", { octave: false })).toBe("F#");
    expect(parseNoteIn("F#", "english").toString()).toBe("F#4");
  });
  test("errors", () => {
    expect(() => parseNoteIn("Hx", "german")).toThrow("not a german note name");
    expect(() => parseNoteIn("Zo", "solfege")).toThrow(SyntaxError);
    expect(() => parseNoteIn("", "german")).toThrow(SyntaxError);
    // biome-ignore lint/suspicious/noExplicitAny: deliberately wrong input
    expect(() => formatNoteIn("C4", "klingon" as any)).toThrow(RangeError);
    // biome-ignore lint/suspicious/noExplicitAny: deliberately wrong input
    expect(() => parseNoteIn("C4", "klingon" as any)).toThrow(RangeError);
  });
});

describe("solfege", () => {
  test("major keys, chromatic syllables by spelling", () => {
    expect(
      ["C4", "D4", "E4", "F4", "G4", "A4", "B4"].map((n) =>
        solfege(n, "C major")
      )
    ).toEqual(["do", "re", "mi", "fa", "sol", "la", "ti"]);
    expect(
      ["C#4", "D#4", "F#4", "G#4", "A#4"].map((n) => solfege(n, "C major"))
    ).toEqual(["di", "ri", "fi", "si", "li"]);
    expect(
      ["Db4", "Eb4", "Gb4", "Ab4", "Bb4"].map((n) => solfege(n, "C major"))
    ).toEqual(["ra", "me", "se", "le", "te"]);
    expect(solfege("Ab4", "Eb major")).toBe("fa");
  });
  test("minor keys, do-based and la-based", () => {
    const am = ["A4", "B4", "C5", "D5", "E5", "F5", "G5", "G#5"];
    expect(am.map((n) => solfege(n, "A minor"))).toEqual([
      "do",
      "re",
      "me",
      "fa",
      "sol",
      "le",
      "te",
      "ti",
    ]);
    expect(am.map((n) => solfege(n, "A minor", { minor: "la" }))).toEqual([
      "la",
      "ti",
      "do",
      "re",
      "mi",
      "fa",
      "sol",
      "si",
    ]);
  });
  test("double alterations fall back to accidentals", () => {
    expect(solfege("C##4", "C major")).toBe("do##");
    expect(solfege(61, "C major")).toBe("di");
  });
});
