/**
 * Chords in words — `"C dominant seventh flat nine"`, `"F sharp
 * half-diminished seventh"` — and which inversion a chord is in.
 */

import type { Interval } from "../interval/interval.js";
import type { Note } from "../note/note.js";
import { baseQualityOf } from "./base.js";
import { Chord, type ChordLike } from "./chord.js";
import { type SymbolParts, degreeName, diffFromQuality } from "./symbol.js";
import type { ChordQuality } from "./templates.js";

/** Names for the qualities musicians name in words; others are read as
 * one of these with its changes. */
const NAMES: Readonly<Record<string, string>> = {
  maj: "major",
  min: "minor",
  dim: "diminished",
  aug: "augmented",
  sus2: "suspended second",
  sus4: "suspended fourth",
  power: "power chord",
  maj6: "major sixth",
  min6: "minor sixth",
  maj69: "six-nine",
  min69: "minor six-nine",
  add9: "add nine",
  minAdd9: "minor add nine",
  dom7: "dominant seventh",
  maj7: "major seventh",
  min7: "minor seventh",
  minMaj7: "minor major seventh",
  min7b5: "half-diminished seventh",
  dim7: "diminished seventh",
  aug7: "augmented seventh",
  maj7s5: "augmented major seventh",
  dom7sus4: "dominant seventh suspended fourth",
  dom7sus2: "dominant seventh suspended second",
  dom9: "dominant ninth",
  maj9: "major ninth",
  min9: "minor ninth",
  dom11: "dominant eleventh",
  maj11: "major eleventh",
  min11: "minor eleventh",
  dom13: "dominant thirteenth",
  maj13: "major thirteenth",
  min13: "minor thirteenth",
  dom7alt: "altered dominant",
  it6: "Italian augmented sixth",
  fr6: "French augmented sixth",
  ger6: "German augmented sixth",
  splitThird: "split-third",
  quartal: "quartal",
  quintal: "quintal",
};

const DEGREE_WORDS: Readonly<Record<string, string>> = {
  "2": "two",
  "4": "four",
  "5": "five",
  "6": "six",
  "7": "seven",
  "9": "nine",
  "11": "eleven",
  "13": "thirteen",
};

/** A missing tone by its step class: "no fifth", "no third". */
const OMITTED_WORDS: Readonly<Record<number, string>> = {
  0: "root",
  1: "ninth",
  2: "third",
  3: "eleventh",
  4: "fifth",
  5: "thirteenth",
  6: "seventh",
};

function degreeWords(iv: Interval): string {
  const name = degreeName(iv);
  if (name === "maj7") return "major seven";
  const match = /^(#*|b*)(\d+)$/.exec(name);
  if (!match) return name;
  const [, accidental = "", number = ""] = match;
  const word = DEGREE_WORDS[number] ?? number;
  if (accidental === "") return word;
  const sign = accidental[0] === "#" ? "sharp" : "flat";
  return `${accidental.length === 2 ? `double ${sign}` : sign} ${word}`;
}

function noteWords(note: Note): string {
  const a = note.alteration;
  const accidental =
    a === 0
      ? ""
      : a === 1
        ? " sharp"
        : a === -1
          ? " flat"
          : a === 2
            ? " double sharp"
            : a === -2
              ? " double flat"
              : ` ${a > 0 ? "sharp" : "flat"} ×${Math.abs(a)}`;
  return `${note.letter}${accidental}`;
}

/** The named quality closest to a chord's tones: fewest changes, ties to
 * the table's order. */
function nearestNamed(intervals: readonly Interval[]): SymbolParts | null {
  let best: SymbolParts | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const quality of Object.keys(NAMES)) {
    const parts = diffFromQuality(quality, intervals);
    if (parts.omitted.length > 1) continue;
    // Chords add 9ths, 11ths, and 13ths; a raw second or fourth on top of a
    // named quality is a cluster, not a chord.
    if (
      parts.added.some(
        (iv) => iv.steps < 7 && (iv.steps === 1 || iv.steps === 3)
      )
    ) {
      continue;
    }
    const cost = parts.omitted.length * 2 + parts.added.length;
    if (cost > 2) continue;
    if (cost < bestCost) {
      best = parts;
      bestCost = cost;
    }
  }
  return best;
}

/**
 * A chord's name in words: the root, the quality, any raised, lowered,
 * added, or omitted tones, and a slash bass. Qualities without a common
 * spoken name are read as the nearest named one with its changes, so
 * `C7b9#11` is "C dominant seventh flat nine sharp eleven".
 *
 * @example
 * ```ts
 * import { chordLongName } from "musictheoryjs";
 * chordLongName("Cmaj7"); // => "C major seventh"
 * chordLongName("F#m7b5"); // => "F sharp half-diminished seventh"
 * chordLongName("Bb7(b9,#11)"); // => "B flat dominant seventh flat nine sharp eleven"
 * chordLongName("Dmaj7no5"); // => "D major seventh no fifth"
 * chordLongName("C/E"); // => "C major over E"
 * chordLongName("AbGer+6"); // => "A flat German augmented sixth"
 * ```
 */
export function chordLongName(input: ChordLike): string {
  const chord = Chord.from(input);
  const root = noteWords(chord.root);
  const over = chord.bass === undefined ? "" : ` over ${noteWords(chord.bass)}`;
  const quality: ChordQuality | undefined =
    chord.quality ?? baseQualityOf(chord);
  const named = quality !== undefined && NAMES[quality] !== undefined;
  const parts = named
    ? diffFromQuality(quality as ChordQuality, chord.intervals)
    : nearestNamed(chord.intervals);
  if (parts === null) {
    return `${chord.noteNames().join(", ")}${over}`;
  }
  const words = [root, NAMES[parts.quality] as string];
  for (const iv of parts.added) {
    const name = degreeName(iv);
    const isAlteration = /^[#b]/.test(name) && /(5|9|11|13)$/.test(name);
    words.push(isAlteration ? degreeWords(iv) : `add ${degreeWords(iv)}`);
  }
  for (const iv of parts.omitted) {
    words.push(
      `no ${OMITTED_WORDS[((iv.steps % 7) + 7) % 7] ?? degreeWords(iv)}`
    );
  }
  return `${words.join(" ")}${over}`;
}

/**
 * Which inversion a chord is in, from its lowest note: 0 for root position,
 * 1 with the third in the bass, 2 with the fifth, 3 with the seventh, and
 * `null` when the bass is another tone (a 9th, or a note outside the chord).
 * Works for slash chords and for `invert()`ed voicings alike.
 *
 * @example
 * ```ts
 * import { chordInversion, Chord } from "musictheoryjs";
 * chordInversion("C"); // => 0
 * chordInversion("C/E"); // => 1
 * chordInversion("G7/F"); // => 3
 * chordInversion(Chord.from("C").invert().invert()); // => 2
 * chordInversion("C/D"); // => null
 * ```
 */
export function chordInversion(input: ChordLike): 0 | 1 | 2 | 3 | null {
  const chord = Chord.from(input);
  const lowest = chord.notes.reduce((low, n) => (n.midi < low.midi ? n : low));
  const rootPc = chord.root.pitchClass;
  const rel = (((lowest.pitchClass - rootPc) % 12) + 12) % 12;
  if (rel === 0) return 0;
  const tone = chord.intervals.find(
    (iv) => ((iv.semitones % 12) + 12) % 12 === rel
  );
  if (tone === undefined) return null;
  const cls = ((tone.steps % 7) + 7) % 7;
  return cls === 2 ? 1 : cls === 4 ? 2 : cls === 6 ? 3 : null;
}
