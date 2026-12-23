/**
 * The question corpus: real questions people ask, each answered with the
 * call a newcomer would write first, from the root import. A failure here
 * means a feature that exists but is hard to reach — or that answers
 * wrongly when called the obvious way.
 */

import { describe, expect, test } from "bun:test";
import * as m from "./index.js";

type Case = readonly [
  question: string,
  answer: () => unknown,
  expected: unknown,
];

const CASES: readonly Case[] = [
  // Notes and intervals
  ["What note is MIDI 61?", () => m.Note.from(61).toString(), "C#4"],
  [
    "What is a perfect fifth above E♭4?",
    () => m.transpose("Eb4", "P5").toString(),
    "Bb4",
  ],
  [
    "How many semitones in a major sixth?",
    () => m.parseInterval("M6").semitones,
    9,
  ],
  [
    "What interval is C to G♯?",
    () =>
      m.intervalName(m.intervalBetween(m.parseNote("C4"), m.parseNote("G#4"))),
    "A5",
  ],
  [
    "What are the ways to spell a tritone?",
    () => m.intervalSpellings(6).map(String),
    ["A4", "d5"],
  ],
  [
    "What does an interval print as?",
    () => String(m.parseInterval("m3")),
    "m3",
  ],
  [
    "What are the enharmonic spellings of C4?",
    () => m.noteSpellings("C4").map(String),
    ["C4", "B#3", "Dbb4"],
  ],
  ["What frequency is A4?", () => m.Note.from("A4").frequency, 440],

  // Chords
  [
    "What notes are in Fm9?",
    () => m.Chord.from("Fm9").noteNames(),
    ["F4", "Ab4", "C5", "Eb5", "G5"],
  ],
  [
    "What notes are in C/E?",
    () => m.Chord.from("C/E").noteNames(),
    ["E3", "C4", "E4", "G4"],
  ],
  [
    "What notes are in G7(b9)?",
    () => m.chordNoteNames("G7(b9)"),
    ["G4", "B4", "D5", "F5", "Ab5"],
  ],
  [
    "What chord is E G C?",
    () => m.detectChord(["E4", "G4", "C5"])?.toString(),
    "C/E",
  ],
  [
    "What chord is C E G A?",
    () => m.detectChords(["C4", "E4", "G4", "A4"]).map((r) => r.symbol),
    ["C6", "Am7/C"],
  ],
  [
    "What chord are MIDI notes 60 64 67 70?",
    () => m.detectChord([60, 64, 67, 70])?.toString(),
    "C7",
  ],
  [
    "What chord is C E B?",
    () => m.detectChord(["C4", "E4", "B4"])?.toString(),
    "Cmaj7(no5)",
  ],
  ["Is C C# D a chord?", () => m.detectChord(["C4", "C#4", "D4"]), null],
  [
    "What do you call C C# D?",
    () => m.detectSonority(["C4", "C#4", "D4"]).names,
    ["tone cluster"],
  ],
  [
    "What's a simpler version of Cmaj9#11?",
    () => m.simplifyChord("Cmaj9#11").toString(),
    "Cmaj7",
  ],
  [
    "How do I drop the fifth from Cmaj7?",
    () => m.Chord.from("Cmaj7").omit(5).toString(),
    "Cmaj7(no5)",
  ],
  [
    "Which scales fit over Dm7?",
    () => m.chordScales("Dm7")[0]?.scale.name,
    "dorian",
  ],
  [
    "Which chords are augmented sixths?",
    () => m.chordTypesByTag("augmented-sixth"),
    ["it6", "fr6", "ger6"],
  ],

  // Scales and keys
  [
    "What notes are in D dorian?",
    () => m.Scale.from("D4", "dorian").noteNames(),
    ["D4", "E4", "F4", "G4", "A4", "B4", "C5"],
  ],
  ["What degree is E in C major?", () => m.scaleDegree("C major", "E"), 3],
  [
    "What key has three flats?",
    () => m.keyFromSignature(-3).major.toString(),
    "Eb major",
  ],
  [
    "What's the relative minor of G?",
    () => m.relativeKey("G major").toString(),
    "E minor",
  ],
  [
    "What's the circle of fifths?",
    () =>
      m
        .circleOfFifths()
        .map((e) => e.major.tonic.letter)
        .join(""),
    "CGDAEBFDAEBF",
  ],
  [
    "What's the practical spelling of G♯ major?",
    () => m.practicalKey("G# major").toString(),
    "Ab major",
  ],
  [
    "What are the chords in A minor?",
    () => m.diatonicChords("A minor").map(String),
    ["Am", "Bdim", "C", "Dm", "Em", "F", "G"],
  ],
  [
    "What's the Chinese shang mode on D?",
    () => m.Scale.from("D4", "shang").noteNames(),
    ["D4", "E4", "G4", "A4", "C5"],
  ],
  [
    "Which scales are Japanese?",
    () => m.scaleTypesByTag("japanese").includes("hirajoshi"),
    true,
  ],

  // Harmony
  [
    "What is D7 doing in C major?",
    () => m.chordFunction("D7", "C major").roman,
    "V7/V",
  ],
  [
    "Why does B♭ work in C major?",
    () => m.chordFunction("Bb", "C major").explanation,
    "bVII: borrowed from the parallel minor",
  ],
  [
    "What's the Roman numeral of G7/F in C?",
    () => m.figuredRoman("G7/F", "C major"),
    "V42",
  ],
  [
    "What is ii–V–I in B♭?",
    () => m.Key.major("Bb").progression("ii7 V7 Imaj7").map(String),
    ["Cm7", "F7", "Bbmaj7"],
  ],
  [
    "How do I write 1 4 5 6m in G as chords?",
    () =>
      m.parseNashville("1 4 5 6m", "G major").map((c) => c.chord.toString()),
    ["G", "C", "D", "Em"],
  ],

  // Fretted instruments
  [
    "How do I play C on guitar?",
    () => m.formatChordShape(m.chordShapes("C")[0] ?? { frets: [] }),
    "x32010",
  ],
  [
    "How do I play Bm on guitar?",
    () => m.formatChordShape(m.chordShapes("Bm")[0] ?? { frets: [] }),
    "x24432",
  ],
  [
    "How do I play G on ukulele?",
    () =>
      m.formatChordShape(
        m.chordShapes("G", { instrument: "ukulele" })[0] ?? { frets: [] }
      ),
    "0232",
  ],
  [
    "Where should the capo go for a song in E♭?",
    () =>
      [1, 3].includes(
        m.suggestCapo(["Eb", "Ab", "Bb", "Cm"])[0]?.capo as number
      ),
    true,
  ],

  // Names
  ["What is m10 called?", () => m.intervalLongName("m10"), "minor tenth"],
  [
    "Is a perfect fourth consonant?",
    () => m.intervalConsonance("P4"),
    "dissonance",
  ],
  [
    "What do Germans call B flat?",
    () => m.formatNoteIn("Bb4", "german", { octave: false }),
    "B",
  ],
  ["What syllable is F# in C major?", () => m.solfege("F#4", "C major"), "fi"],
  [
    "What is F#m7b5 called?",
    () => m.chordLongName("F#m7b5"),
    "F sharp half-diminished seventh",
  ],
  ["Which inversion is G7/F?", () => m.chordInversion("G7/F"), 3],

  // Tunings
  [
    "What is a quarter tone above middle C in Hz?",
    () =>
      Math.round(m.Note.from("C4").frequency * 2 ** (50 / 1200) * 100) / 100,
    269.29,
  ],

  // MIDI and notation
  [
    "What is the GM program number for an acoustic bass?",
    () => m.gmProgram("acoustic bass"),
    32,
  ],
  [
    "Can I write a lead sheet with chord symbols?",
    () =>
      m.toMusicXML([{ notes: ["E4"], symbol: "C/E" }]).includes("<harmony>"),
    true,
  ],
];

describe("question corpus", () => {
  for (const [question, answer, expected] of CASES) {
    test(question, () => {
      expect(answer()).toEqual(expected);
    });
  }
});
