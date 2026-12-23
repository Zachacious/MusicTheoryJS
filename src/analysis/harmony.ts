/**
 * Higher-level harmonic analysis: label a chord timeline with Roman numerals in
 * a key, find cadences, and measure harmonic rhythm. Builds on key detection
 * and chord-over-time segmentation.
 */

import type { Chord } from "../chord/chord.js";
import { Key, type KeyLike } from "../key/key.js";
import { type ChordSpan, onsetTimes, segmentChords } from "./chords.js";
import { type ChordFunction, chordFunction } from "./function.js";
import { detectKey, pitchClassWeightsFromStream } from "./key.js";
import { detectProgressionKey } from "./progression-key.js";
import type { NoteStreamInput } from "./types.js";

/** The diatonic scale degree (1–7) of a chord's root in `key`, or `null`. */
function rootDegree(key: Key, chord: Chord): number | null {
  const idx = key.scale.notes.findIndex((n) => n.letter === chord.root.letter);
  return idx === -1 ? null : idx + 1;
}

/** Roman numeral for each chord (null entries preserved). */
export function romanProgression(
  chords: ReadonlyArray<Chord | null>,
  key: Key
): (string | null)[] {
  return chords.map((c) => (c ? key.romanNumeral(c) : null));
}

export type CadenceType = "authentic" | "plagal" | "deceptive" | "half";

/** A cadence located at chord index `index` (the first chord of the motion). */
export interface Cadence {
  readonly type: CadenceType;
  readonly index: number;
}

/**
 * Find cadences in a chord sequence relative to `key`:
 * authentic (V→I), plagal (IV→I), deceptive (V→vi), and a half cadence when the
 * sequence ends on V.
 */
export function detectCadences(
  chords: ReadonlyArray<Chord>,
  key: Key
): Cadence[] {
  const cadences: Cadence[] = [];
  for (let i = 0; i < chords.length - 1; i++) {
    const a = rootDegree(key, chords[i] as Chord);
    const b = rootDegree(key, chords[i + 1] as Chord);
    if (a === 5 && b === 1) cadences.push({ type: "authentic", index: i });
    else if (a === 4 && b === 1) cadences.push({ type: "plagal", index: i });
    else if (a === 5 && b === 6) cadences.push({ type: "deceptive", index: i });
  }
  const last = chords.length - 1;
  if (last >= 0 && rootDegree(key, chords[last] as Chord) === 5) {
    // Only a half cadence if it isn't already the resolution of a listed motion.
    if (!cadences.some((c) => c.index === last - 1)) {
      cadences.push({ type: "half", index: last });
    }
  }
  return cadences;
}

/** Harmonic rhythm: the duration of each chord span and their average. */
export function harmonicRhythm(spans: ReadonlyArray<ChordSpan>): {
  durations: number[];
  mean: number;
} {
  const durations = spans.map((s) => s.end - s.start);
  const mean =
    durations.length === 0
      ? 0
      : durations.reduce((a, b) => a + b, 0) / durations.length;
  return { durations, mean };
}

/** A fully labelled harmonic timeline entry. */
export interface AnalyzedSpan extends ChordSpan {
  readonly roman: string | null;
  /** What the chord does in the key — applied dominant, borrowed chord,
   * Neapolitan, … — with a figured numeral and a reason; `null` for spans
   * without a chord. The next chord is used to confirm resolutions. */
  readonly function: ChordFunction | null;
}

/** The result of {@link analyzeHarmony}. */
export interface HarmonicAnalysis {
  readonly key: Key;
  readonly timeline: AnalyzedSpan[];
  readonly cadences: Cadence[];
}

/**
 * End-to-end harmonic analysis of a note stream: detect the key (unless one is
 * given), segment into chords (by note onsets unless boundaries are given),
 * label each with a Roman numeral and its function in the key (see
 * {@link chordFunction}), and locate cadences.
 *
 * @example
 * ```ts
 * import { analyzeHarmony } from "musictheoryjs";
 * const at = (start, pitches) => pitches.map((pitch) => ({ pitch, start, duration: 1 }));
 * const stream = [
 *   ...at(0, ["C4", "E4", "G4"]),
 *   ...at(1, ["D4", "F#4", "A4", "C5"]),
 *   ...at(2, ["G3", "B3", "D4", "F4"]),
 *   ...at(3, ["C4", "E4", "G4"]),
 * ];
 * const { timeline } = analyzeHarmony(stream, { key: "C major" });
 * timeline.map((s) => s.function?.roman); // => ["I", "V7/V", "V7", "I"]
 * timeline[1].function?.explanation; // => "V7/V: a secondary dominant, the V7 of V, resolving to it"
 * ```
 */
export function analyzeHarmony(
  stream: NoteStreamInput,
  options: { key?: KeyLike; boundaries?: readonly number[] } = {}
): HarmonicAnalysis {
  const profileKey = options.key
    ? Key.from(options.key)
    : detectKey(pitchClassWeightsFromStream(stream))[0]?.key;
  if (!profileKey) {
    return { key: Key.major("C"), timeline: [], cadences: [] };
  }

  const maxEnd = stream.reduce((m, e) => Math.max(m, e.start + e.duration), 0);
  const boundaries = options.boundaries ?? [...onsetTimes(stream), maxEnd];
  let key = profileKey;
  let spans = segmentChords(stream, boundaries, { key });
  if (!options.key) {
    // Note counts alone misread progressions (I–vi–ii–V reads as its
    // dominant key); when the music has chords, read the key from what they
    // do, then re-read the chords in that key so they are spelled in it.
    const sounding = spans.filter((sp) => sp.chord !== null);
    if (sounding.length >= 2) {
      const best = detectProgressionKey(
        sounding.map((sp) => ({ chord: sp.chord, duration: sp.end - sp.start }))
      )[0]?.key;
      if (best && best.toString() !== key.toString()) {
        key = best;
        spans = segmentChords(stream, boundaries, { key });
      }
    }
  }

  // The next sounding chord after each span, filled in one backward pass so
  // the timeline stays linear in the number of spans.
  const nextChord: (Chord | null)[] = new Array(spans.length).fill(null);
  for (let i = spans.length - 2; i >= 0; i--) {
    nextChord[i] = spans[i + 1]?.chord ?? nextChord[i + 1] ?? null;
  }
  const timeline: AnalyzedSpan[] = spans.map((s, i) => {
    const next = nextChord[i] ?? null;
    return {
      ...s,
      roman: s.chord ? key.romanNumeral(s.chord) : null,
      function: s.chord ? chordFunction(s.chord, key, { next }) : null,
    };
  });
  const chords = spans
    .map((s) => s.chord)
    .filter((c): c is Chord => c !== null);

  return { key, timeline, cadences: detectCadences(chords, key) };
}
