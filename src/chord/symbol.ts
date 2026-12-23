/**
 * Writing chord symbols for tones that differ from a dictionary quality —
 * the suffix plus raised or lowered extensions and `(addN,noN)` — and the
 * small helpers both the parser and recognition share. Kept apart from the
 * recognition engine so that building and printing chords doesn't load it.
 */

import {
  type Interval,
  intervalName,
  intervalNumber,
} from "../interval/interval.js";
import { STEP_SEMITONES } from "../pitch/spelled.js";
import {
  CHORD_DEFINITIONS,
  CHORD_SUFFIXES,
  type ChordQuality,
  chordTemplate,
} from "./templates.js";

const pcOf = (iv: Interval): number => ((iv.semitones % 12) + 12) % 12;
const stepClass = (iv: Interval): number => ((iv.steps % 7) + 7) % 7;

/** A quality with tones left out and tones added. */
export interface SymbolParts {
  readonly quality: ChordQuality;
  readonly omitted: readonly Interval[];
  readonly added: readonly Interval[];
}

function byPitch(a: Interval, b: Interval): number {
  return a.semitones - b.semitones || a.steps - b.steps;
}

/** How `intervals` differ from `quality`'s template, by pitch class: the
 * template's tones that are missing, and the tones it doesn't have. */
export function diffFromQuality(
  quality: ChordQuality,
  intervals: readonly Interval[]
): SymbolParts {
  const template = chordTemplate(quality);
  const have = new Set(intervals.map(pcOf));
  const want = new Set(template.map(pcOf));
  return {
    quality,
    omitted: template.filter((iv) => !have.has(pcOf(iv))),
    added: intervals.filter((iv) => !want.has(pcOf(iv))).sort(byPitch),
  };
}

/** Semitones of a degree in the major scale (4, 5, 11 and their octaves
 * perfect). */
function majorSemitones(number: number): number {
  const index = (number - 1) % 7;
  return (STEP_SEMITONES[index] as number) + 12 * Math.floor((number - 1) / 7);
}

/** The accidental part of a degree name: "#", "b", "bb", or "". */
function degreeAccidental(iv: Interval): string {
  const diff = iv.semitones - majorSemitones(intervalNumber(iv));
  if (diff > 0) return "#".repeat(diff);
  if (diff < 0) return "b".repeat(-diff);
  return "";
}

/** A tone written as a chord degree: `"b9"`, `"#11"`, `"13"`. */
export function degreeName(iv: Interval): string {
  // A plain 7th in a chord symbol means the minor seventh.
  if (stepClass(iv) === 6 && pcOf(iv) === 10) return "7";
  if (stepClass(iv) === 6 && pcOf(iv) === 11) return "maj7";
  return `${degreeAccidental(iv)}${intervalNumber(iv)}`;
}

/**
 * The quality suffix for a description: the dictionary suffix, then raised
 * or lowered fifths and extensions (`b9`, `#11`), then any added tones and
 * omissions in parentheses (`(add13,no5)`).
 */
export function describedSuffix(d: SymbolParts): string {
  const base = CHORD_SUFFIXES[d.quality] ?? d.quality;
  const altered: string[] = [];
  const parenthesised: string[] = [];
  for (const iv of d.added) {
    const number = intervalNumber(iv);
    const accidental = degreeAccidental(iv);
    const isAlteration =
      accidental !== "" &&
      (number === 5 || number === 9 || number === 11 || number === 13);
    if (isAlteration) altered.push(degreeName(iv));
    else parenthesised.push(`add${degreeName(iv)}`);
  }
  for (const iv of d.omitted) parenthesised.push(`no${intervalNumber(iv)}`);
  // A bare root followed by an accidental would read as part of the root
  // ("C" + "b5" is the note Cb), so a major triad's changes all go in
  // parentheses.
  if (base === "" && altered.length > 0) {
    parenthesised.unshift(...altered);
    altered.length = 0;
  }
  const tail = parenthesised.length > 0 ? `(${parenthesised.join(",")})` : "";
  return `${base}${altered.join("")}${tail}`;
}

/** The dictionary quality whose intervals are exactly these (same spelling,
 * same octaves, same order once sorted), if any. */
export function exactQuality(
  intervals: readonly Interval[]
): ChordQuality | undefined {
  const sorted = [...intervals].sort(byPitch);
  for (const def of CHORD_DEFINITIONS) {
    if (def.intervals.length !== sorted.length) continue;
    const t = [...def.intervals].sort(byPitch);
    if (
      t.every(
        (iv, i) =>
          iv.steps === (sorted[i] as Interval).steps &&
          iv.semitones === (sorted[i] as Interval).semitones
      )
    ) {
      return def.name;
    }
  }
  return undefined;
}

/** Interval names, for reporting omitted and added tones. */
export function intervalNames(list: readonly Interval[]): string[] {
  return list.map((iv) => intervalName(iv));
}
