/**
 * Exhaustive consistency checks across the library.
 *
 * Example tests check the cases someone thought of. These check every
 * combination instead: every chord quality on every root, in every inversion,
 * against several keys, and they require the library's functions to agree
 * with each other and to round-trip. This is the layer that catches bugs at
 * the seams between modules, such as a Roman numeral that reads back as a
 * different chord, or two functions that label the same chord differently.
 */
import { describe, expect, test } from "bun:test";
import {
  CHORD_DEFINITIONS,
  COMMON_PROGRESSIONS,
  Chord,
  Key,
  analyzeHarmony,
  chordFunction,
  chordToRoman,
  detectChords,
  detectProgressionKey,
  diatonicChords,
  figuredRoman,
  nextVoicing,
  parseRomanNumeral,
  romanToChord,
  seededRandom,
  tryParseRomanNumeral,
  voiceProgression,
} from "./index.js";

// Both spellings of every black key: a sharp root and its flat twin take
// different paths through spelling-aware code.
const ROOTS = [
  "C",
  "C#",
  "Db",
  "D",
  "D#",
  "Eb",
  "E",
  "F",
  "F#",
  "Gb",
  "G",
  "G#",
  "Ab",
  "A",
  "A#",
  "Bb",
  "B",
];
const KEYS = [
  "C major",
  "A minor",
  "Eb major",
  "F# minor",
  "Ab major",
  "B minor",
].map((k) => Key.from(k));
const stripOctave = (n: { toString(o?: { octave: boolean }): string }) =>
  n.toString({ octave: false });

/** Every quality on every root, in root position and each inversion. */
function* everyChord(): Generator<{ chord: Chord; label: string }> {
  for (const def of CHORD_DEFINITIONS) {
    for (const root of ROOTS) {
      let base: Chord;
      try {
        base = Chord.of(`${root}4`, def.name);
      } catch {
        continue;
      }
      // Spellings past double accidentals (A# German sixth has F###) are
      // degenerate; no notation writes them.
      if (base.notes.some((n) => Math.abs(n.alteration) > 2)) continue;
      yield { chord: base, label: base.toString() };
      for (let inv = 1; inv < Math.min(base.tones.length, 4); inv++) {
        const slash = base.withBass(
          stripOctave(base.tones[inv] as Chord["root"])
        );
        yield { chord: slash, label: slash.toString() };
      }
    }
  }
}

const pitchClasses = (c: Chord) =>
  [...new Set(c.notes.map((n) => n.pitchClass))]
    .sort((a, b) => a - b)
    .join(",");
const lowest = (c: Chord) =>
  (c.bass ?? c.notes.reduce((low, n) => (n.midi < low.midi ? n : low)))
    .pitchClass;

describe("Roman numerals round-trip", () => {
  test("romanToChord(chordToRoman(c)) is c: every quality, root, inversion, and key", () => {
    const failures: string[] = [];
    let checked = 0;
    for (const key of KEYS) {
      for (const { chord, label } of everyChord()) {
        checked++;
        let symbol = "";
        try {
          symbol = chordToRoman(chord, key).symbol;
          const back = romanToChord(symbol, key);
          if (
            pitchClasses(back) !== pitchClasses(chord) ||
            lowest(back) !== lowest(chord)
          ) {
            failures.push(`${label} in ${key}: ${symbol} → ${back}`);
          }
        } catch (error) {
          failures.push(
            `${label} in ${key}: ${symbol || "chordToRoman"} threw ${(error as Error).message}`
          );
        }
      }
    }
    expect(checked).toBeGreaterThan(20000);
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60000);

  test("parseRomanNumeral(symbol).symbol is symbol", () => {
    const failures: string[] = [];
    for (const key of KEYS) {
      for (const { chord, label } of everyChord()) {
        const symbol = chordToRoman(chord, key).symbol;
        const reparsed = parseRomanNumeral(symbol).symbol;
        if (reparsed !== symbol)
          failures.push(
            `${label} in ${key}: ${symbol} reparses as ${reparsed}`
          );
      }
    }
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60000);

  test("figuredRoman agrees with chordToRoman wherever no secondary function is read", () => {
    const failures: string[] = [];
    for (const key of KEYS) {
      for (const { chord, label } of everyChord()) {
        const roman = chordToRoman(chord, key);
        if (
          roman.secondary !== null ||
          chord.quality === "it6" ||
          chord.quality === "fr6" ||
          chord.quality === "ger6"
        )
          continue;
        const figured = figuredRoman(chord, key);
        if (figured !== roman.symbol)
          failures.push(
            `${label} in ${key}: figuredRoman ${figured}, chordToRoman ${roman.symbol}`
          );
      }
    }
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60000);

  test("diatonic chords read as their own degree in every key", () => {
    for (const key of KEYS) {
      for (const seventh of [false, true]) {
        diatonicChords(key, { seventh }).forEach((chord, i) => {
          const roman = chordToRoman(chord, key);
          expect([roman.degree, roman.alteration, roman.secondary]).toEqual([
            i + 1,
            0,
            null,
          ]);
          expect(chordFunction(chord, key).roman).toBe(roman.symbol);
        });
      }
    }
  });
});

describe("labels are never ambiguous", () => {
  test("a root-position label never parses as an inversion", () => {
    // "iv6" means Fm/Ab, so a minor sixth chord must not print as "iv6".
    const failures: string[] = [];
    for (const key of KEYS) {
      for (const def of CHORD_DEFINITIONS) {
        for (const root of ROOTS) {
          let chord: Chord;
          try {
            chord = Chord.of(`${root}4`, def.name);
          } catch {
            continue;
          }
          for (const [writer, label] of [
            ["Key.romanNumeral", safe(() => key.romanNumeral(chord))],
            ["chordFunction", safe(() => chordFunction(chord, key).roman)],
            ["chordToRoman", chordToRoman(chord, key).symbol],
          ] as const) {
            if (label === undefined) continue;
            const parsed = tryParseRomanNumeral(label);
            if (parsed && parsed.inversion !== 0)
              failures.push(`${writer}: ${chord} in ${key} → ${label}`);
          }
        }
      }
    }
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60000);

  test("an augmented sixth never prints as the major chord on its root", () => {
    const key = Key.from("C major");
    for (const quality of ["it6", "fr6", "ger6"] as const) {
      const chord = Chord.of("Ab4", quality);
      expect(key.romanNumeral(chord)).not.toBe("bVI");
      expect(figuredRoman(chord, key)).not.toBe("bVI");
      expect(chordToRoman(chord, key).symbol).toMatch(/^(It|Fr|Ger)\+6$/);
    }
  });
});

describe("chord symbols round-trip", () => {
  test("Chord.from(String(c)) is c: every quality, root, and slash bass", () => {
    const failures: string[] = [];
    for (const { chord, label } of everyChord()) {
      try {
        const back = Chord.from(label);
        if (
          pitchClasses(back) !== pitchClasses(chord) ||
          lowest(back) !== lowest(chord) ||
          back.toString() !== label
        ) {
          failures.push(`${label} → ${back}`);
        }
      } catch (error) {
        failures.push(`${label} threw ${(error as Error).message}`);
      }
    }
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60000);

  test("transposing up and back down returns the same chord", () => {
    const failures: string[] = [];
    for (const { chord, label } of everyChord()) {
      for (const by of ["m2", "M3", "P5", "A4"]) {
        try {
          const back = chord.transpose(by).transpose(`-${by}`);
          if (back.toString() !== label)
            failures.push(`${label} +${by} -${by} → ${back}`);
        } catch {
          // Spellings past double accidentals are out of range; skipping them
          // is the documented behavior.
        }
      }
    }
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60000);
});

describe("recognized chords can always be analyzed", () => {
  // Recognition returns chords with tones left out or added (Cmaj7(no5),
  // C7no5), which are not dictionary qualities. Every analysis that takes a
  // chord must handle them, in every key.
  const rng = seededRandom("consistency");
  const NAMES = [
    "C",
    "C#",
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
  const sets = Array.from({ length: 400 }, () => {
    const size = 3 + Math.floor(rng() * 3);
    const notes = new Set<string>();
    while (notes.size < size)
      notes.add(`${NAMES[Math.floor(rng() * 12)]}${3 + Math.floor(rng() * 2)}`);
    return [...notes];
  });

  test("chordFunction, chordToRoman, and figuredRoman never throw on a recognized chord", () => {
    const failures: string[] = [];
    let analyzed = 0;
    for (const notes of sets) {
      for (const reading of detectChords(notes).slice(0, 3)) {
        for (const key of KEYS) {
          analyzed++;
          try {
            chordFunction(reading.chord, key);
            figuredRoman(reading.chord, key);
            const roman = chordToRoman(reading.chord, key);
            const back = romanToChord(roman.symbol, key);
            // Omitted and added tones are not part of a numeral; the root and
            // the bass must survive.
            if (back.root.pitchClass !== reading.chord.root.pitchClass) {
              failures.push(
                `${reading.symbol} in ${key}: ${roman.symbol} → ${back}`
              );
            }
          } catch (error) {
            failures.push(
              `${reading.symbol} in ${key}: ${(error as Error).message}`
            );
          }
        }
      }
    }
    expect(analyzed).toBeGreaterThan(2000);
    expect(failures.slice(0, 20)).toEqual([]);
  }, 60000);

  test("analyzeHarmony and detectProgressionKey handle any stream of chords", () => {
    for (let i = 0; i < 60; i++) {
      const stream = sets
        .slice(i * 4, i * 4 + 4)
        .flatMap((notes, beat) =>
          notes.map((pitch) => ({ pitch, start: beat, duration: 1 }))
        );
      const analysis = analyzeHarmony(stream);
      expect(analysis.timeline.length).toBeGreaterThan(0);
      const chords = analysis.timeline.map((sp) => sp.chord);
      expect(detectProgressionKey(chords)).toHaveLength(24);
    }
  }, 60000);
});

describe("voice leading", () => {
  // Presets meant for minor keys; the rest are major-key progressions.
  const MINOR = new Set(["minor-ii-V-i", "andalusian"]);

  test("common progressions, in keys of their own mode, never put two voices on one pitch", () => {
    const failures: string[] = [];
    for (const key of KEYS) {
      for (const [name, numerals] of Object.entries(COMMON_PROGRESSIONS)) {
        if (MINOR.has(name) !== (key.mode === "minor")) continue;
        const chords = (numerals as readonly string[]).map((n) =>
          romanToChord(n, key)
        );
        voiceProgression(chords).forEach((voicing, i) => {
          for (let v = 1; v < voicing.length; v++) {
            if (
              (voicing[v] as Chord["root"]).midi ===
              (voicing[v - 1] as Chord["root"]).midi
            ) {
              failures.push(
                `${name} in ${key}, chord ${i + 1}: ${voicing.join(" ")}`
              );
            }
          }
        });
      }
    }
    expect(failures).toEqual([]);
  });

  test("a unison is the fallback when nothing else fits, not an error", () => {
    // From Fm (F2 Ab2 C3 F3) to D, every unison-free voicing in the default
    // range has parallel octaves or fifths, so two voices share D3.
    const voicing = nextVoicing(["F2", "Ab2", "C3", "F3"], "D").map(String);
    expect(voicing).toEqual(["D3", "D3", "F#3", "A3"]);
    // With parallels allowed, the unison is no longer needed.
    expect(
      nextVoicing(["F2", "Ab2", "C3", "F3"], "D", { allowParallels: true }).map(
        String
      )
    ).toEqual(["D3", "F#3", "A3", "D4"]);
  });
});

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}
