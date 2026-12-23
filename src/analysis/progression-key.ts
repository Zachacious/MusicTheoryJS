/**
 * Key detection from chords. Pitch-class profiles (detectKey) weigh how often
 * each note sounds, which misleads on chord progressions: a secondary
 * dominant adds an accidental, and I–vi–ii–V reads as its dominant key. A
 * musician reads a progression's key from what the chords do, so this scores
 * each key by the functions its chords would have there.
 */
import { Chord, type ChordLike } from "../chord/chord.js";
import { Key } from "../key/key.js";
import { mod } from "../math/index.js";
import { type ChordFunctionKind, chordFunction } from "./function.js";
import { type KeyEstimate, detectKey } from "./key.js";

/** One chord of a progression, optionally with how long it lasts. */
export type ProgressionChord =
  | ChordLike
  | null
  | { readonly chord: ChordLike | null; readonly duration?: number };

/** How much a chord of each kind says "this is the key". */
const KIND_WEIGHT: Readonly<Record<ChordFunctionKind, number>> = {
  diatonic: 1,
  "secondary-dominant": 0.6,
  "secondary-leading-tone": 0.5,
  "augmented-sixth": 0.6,
  neapolitan: 0.5,
  "tritone-substitute": 0.4,
  borrowed: 0.4,
  chromatic: 0,
};

/** Keys scored in full: the profile's best guesses plus the edge chords' tonics. */
const CANDIDATES = 6;

/** A no-chord slot, written the way `parseProgression` accepts it. */
const NO_CHORD = /^n\.?c\.?$/i;

const toChord = (c: ChordLike | null): Chord | null =>
  c === null || (typeof c === "string" && NO_CHORD.test(c.trim()))
    ? null
    : Chord.from(c);

function entry(item: ProgressionChord): {
  chord: Chord | null;
  weight: number;
} {
  if (
    item !== null &&
    typeof item === "object" &&
    "chord" in item &&
    !(item instanceof Chord)
  ) {
    const weight = item.duration ?? 1;
    if (!(weight >= 0) || !Number.isFinite(weight)) {
      throw new RangeError(
        `duration must be a non-negative number, got ${weight}`
      );
    }
    return {
      chord: toChord(item.chord),
      weight,
    };
  }
  return {
    chord: toChord(item as ChordLike | null),
    weight: 1,
  };
}

const isMinorish = (c: Chord) => c.isMinor() || c.isDiminished();

/**
 * Rank keys for a chord progression, best first, by how its chords function
 * in each key: diatonic chords count fully; secondary dominants, borrowed
 * chords, and other chromatic colors partly; an authentic cadence onto the
 * tonic and a start or end on the tonic chord add weight. A pitch-class
 * profile of the chord tones breaks near-ties. No-chord slots, given as
 * `null` or `"N.C."`, are skipped.
 *
 * Give `{ chord, duration }` entries to weight chords by length. Scores run
 * from 0 to 1; all 24 keys are returned, so the result has the same shape as
 * {@link detectKey}.
 *
 * @throws RangeError for a negative or non-finite duration.
 *
 * @example
 * ```ts
 * import { detectProgressionKey } from "musictheoryjs";
 * detectProgressionKey(["Cmaj7", "A7", "Dm7", "G7"])[0].key.toString(); // => "C major"
 * detectProgressionKey(["C", "Am", "Dm", "G"])[0].key.toString(); // => "C major"
 * detectProgressionKey(["Am", "Dm", "E7", "Am"])[0].key.toString(); // => "A minor"
 * detectProgressionKey(["G", "D", "Em", "C"])[0].key.toString(); // => "G major"
 * ```
 */
export function detectProgressionKey(
  chords: ReadonlyArray<ProgressionChord>
): KeyEstimate[] {
  const items = chords
    .map(entry)
    .filter((e): e is { chord: Chord; weight: number } => e.chord !== null);
  const profile = detectKey(chordToneWeights(items));
  if (items.length === 0) return profile.map((e) => ({ ...e, score: 0 }));

  const total = items.reduce((s, e) => s + e.weight, 0) || 1;
  const unit = total / items.length;
  const first = items[0]?.chord as Chord;
  const last = items[items.length - 1]?.chord as Chord;

  const candidates = new Set(
    profile.slice(0, CANDIDATES).map((e) => e.key.toString())
  );
  for (const c of [first, last]) {
    const tonic = c.root.toString({ octave: false });
    candidates.add(
      Key.from(`${tonic} ${isMinorish(c) ? "minor" : "major"}`).toString()
    );
  }

  // Chord functions depend only on the chord and the one after it.
  const scored = profile.map((estimate) => {
    const key = estimate.key;
    const name = key.toString();
    // Profile correlation runs -1..1; a quarter of it breaks near-ties.
    const tieBreak = 0.25 * estimate.score;
    if (!candidates.has(name)) {
      return { ...estimate, score: Math.max(0, tieBreak) / (1 + 0.25) / 4 };
    }
    const memo = new Map<string, ReturnType<typeof chordFunction>>();
    const fn = (c: Chord, next: Chord | undefined) => {
      const id = `${c}|${next ?? ""}`;
      let hit = memo.get(id);
      if (hit === undefined) {
        hit = chordFunction(c, key, next ? { next } : {});
        memo.set(id, hit);
      }
      return hit;
    };
    const scalePcs = new Set(key.scale.notes.map((n) => n.pitchClass));
    // A dominant that really cadences: a major third (V, V7) or the
    // leading-tone chord, not minor v.
    const realDominant = (c: Chord) =>
      !c.isMinor() &&
      (mod(c.root.pitchClass - key.tonic.pitchClass, 12) === 7 ||
        mod(c.root.pitchClass - key.tonic.pitchClass, 12) === 11);
    // chordFunction counts harmonic- and melodic-minor chords as diatonic in
    // minor, which would let minor keys claim far more progressions. Only
    // the natural minor's own chords, and the real dominants that define the
    // minor mode, count fully.
    const weightOf = (c: Chord, f: ReturnType<typeof chordFunction>) => {
      const base = KIND_WEIGHT[f.kind] ?? 0;
      if (key.mode !== "minor" || f.kind !== "diatonic") return base;
      if (c.notes.every((n) => scalePcs.has(n.pitchClass))) return base;
      return realDominant(c) ? base : 0.6;
    };
    const isTonic = (c: Chord) =>
      mod(c.root.pitchClass - key.tonic.pitchClass, 12) === 0 &&
      isMinorish(c) === (key.mode === "minor");

    let fit = 0;
    let cadences = 0;
    items.forEach((e, i) => {
      const next = items[i + 1]?.chord;
      const f = fn(e.chord, next);
      fit += e.weight * weightOf(e.chord, f);
      // An authentic cadence: the key's own dominant moving to its tonic.
      if (
        next &&
        isTonic(next) &&
        f.kind === "diatonic" &&
        realDominant(e.chord)
      )
        cadences += unit;
    });
    // Songs often loop, so starting on the tonic counts as much as ending on it.
    const edges =
      (isTonic(first) ? 0.75 * unit : 0) + (isTonic(last) ? 0.75 * unit : 0);
    const raw = fit + Math.min(cadences, 2 * unit) + edges + tieBreak * unit;
    const best = total + 2 * unit + 1.5 * unit + 0.25 * unit;
    return { ...estimate, score: Math.max(0, raw) / best };
  });
  return scored.sort((a, b) => b.score - a.score);
}

function chordToneWeights(
  items: ReadonlyArray<{ chord: Chord; weight: number }>
): number[] {
  const w = new Array<number>(12).fill(0);
  for (const { chord, weight } of items) {
    for (const n of chord.notes)
      w[n.pitchClass] = (w[n.pitchClass] as number) + weight;
  }
  return w;
}
