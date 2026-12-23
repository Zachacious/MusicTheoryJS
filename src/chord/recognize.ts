/**
 * Chord recognition: every sensible reading of a set of notes, ranked.
 *
 * Each distinct pitch class is tried as the root, and the tones above it are
 * described against the dictionary (see `describe.ts`): the closest quality,
 * which of its tones are missing, which were added, and whether the lowest
 * note is a slash bass. Spelled input keeps its spelling, so `Ab C Eb F#`
 * reads as a German sixth before the A♭7 it sounds like; bare MIDI numbers
 * are spelled for the chord they form, so 70 inside a C7 is B♭.
 */

import { type Interval, transpose } from "../interval/interval.js";
import { Note, type NoteInput } from "../note/note.js";
import { chroma, pitchClass as pitchClassOf } from "../pitch/spelled.js";
import { withBaseQuality } from "./base.js";
import { Chord, type ChordLike } from "./chord.js";
import { type ChordDescription, describeMask } from "./describe.js";
import { intervalNames } from "./symbol.js";
import {
  CHORD_DEFINITIONS,
  type ChordQuality,
  chordCommonness,
  chordTemplate,
} from "./templates.js";

/** One reading of a set of notes. */
export interface ChordReading {
  /** The chord, with its slash bass when the root is not lowest. */
  readonly chord: Chord;
  /** `chord.toString()`: `"C/E"`, `"Cmaj7(no5)"`, `"Ger+6"` on its root. */
  readonly symbol: string;
  readonly root: Note;
  /** The lowest note. */
  readonly bass: Note;
  /** The dictionary quality the reading is built on. */
  readonly quality: ChordQuality;
  /** That quality's tones the notes lack, as interval names (`"P5"`). */
  readonly omitted: readonly string[];
  /** Tones beyond the quality, as interval names (`"M13"`). */
  readonly added: readonly string[];
  /** True when the notes are the quality's tones exactly, nothing missing
   * or added (a slash bass that is one of its tones still counts). */
  readonly exact: boolean;
  /** How well the notes fit the reading, from 1 (exact and common, root in
   * the bass) toward 0. Comparable between readings of the same notes. A
   * `key` or preferred `root` changes the order of readings but not their
   * confidence, so a reading can rank above one that fits the notes
   * better. */
  readonly confidence: number;
}

/** Options for {@link detectChords}. */
export interface DetectChordsOptions {
  /** Only readings that match a quality exactly. Default false. */
  readonly exact?: boolean;
  /** Prefer readings on this root (a note or pitch class); others rank
   * below it. */
  readonly root?: NoteInput;
  /**
   * The key the notes are heard in: a `Key`, a `{ tonic, mode }` object, or
   * a name like `"A minor"`. The same notes can be different chords in
   * different keys — C E G A is C6 in C major and Am7/C in A minor — so
   * readings rooted on the tonic, and readings built only from the key's
   * notes, rank higher. MIDI numbers are spelled in the key too.
   */
  readonly key?: KeyContext;
}

/** A key as recognition needs it: anything with a tonic and a mode (a
 * `Key` qualifies), or a key name such as `"Eb major"` or `"F# minor"`. */
export type KeyContext =
  | string
  | { readonly tonic: NoteInput; readonly mode?: "major" | "minor" };

interface ResolvedKey {
  readonly tonicPc: number;
  /** Pitch classes counted as in the key, relative to the tonic. */
  readonly mask: number;
  /** Negative for flat keys, positive for sharp keys. */
  readonly fifths: number;
}

/** Line-of-fifths position of each natural letter, C = 0. */
const LETTER_FIFTHS = [0, 2, 4, -1, 1, 3, 5];
const MAJOR_MASK = [0, 2, 4, 5, 7, 9, 11].reduce((m, pc) => m | (1 << pc), 0);
// Minor keys count the natural, harmonic, and melodic sixth and seventh.
const MINOR_MASK = [0, 2, 3, 5, 7, 8, 9, 10, 11].reduce(
  (m, pc) => m | (1 << pc),
  0
);

function resolveKey(context: KeyContext): ResolvedKey {
  let tonic: Note;
  let mode: "major" | "minor";
  if (typeof context === "string") {
    const match =
      /^\s*([A-Ga-g][#♯b♭x𝄪𝄫]*)\s*(major|minor|maj|min|m)?\s*$/iu.exec(context);
    if (!match) {
      throw new RangeError(
        `key must be a key name such as "A minor" or "Eb major", got "${context}"`
      );
    }
    const name = match[1] as string;
    tonic = Note.from(`${name[0]?.toUpperCase()}${name.slice(1)}4`);
    const word = (match[2] ?? "major").toLowerCase();
    mode = word.startsWith("mi") || word === "m" ? "minor" : "major";
  } else {
    tonic = Note.from(context.tonic);
    mode = context.mode ?? "major";
  }
  const fifths =
    (LETTER_FIFTHS[tonic.step] as number) +
    7 * tonic.alteration -
    (mode === "minor" ? 3 : 0);
  return {
    tonicPc: pitchClassOf(tonic),
    mask: mode === "minor" ? MINOR_MASK : MAJOR_MASK,
    fifths,
  };
}

/** Readings that fit the key: rooted on its tonic, or made only of its
 * notes. */
const KEY_TONIC_BONUS = 0.5;
/** More again when the tonic is also the lowest note. */
const KEY_TONIC_BASS_BONUS = 0.3;
const KEY_DIATONIC_BONUS = 0.3;

const COST_INVERSION = 0.4;
/** A bass on an extension or 6th (the 9th of C9 under it) is rarely what
 * is meant: the root-position reading with that tone added usually is. */
const COST_EXTENSION_BASS = 1.2;
const COST_OTHER_ROOT = 0.75;
/** Readings costing more than this (confidence below about 0.38) are
 * noise rather than chords. */
const MAX_READING_COST = 1.6;

const flatPcs = new Set([1, 3, 8, 10]);

/** Pick the spelling of an unspelled root that spells the chord with the
 * fewest accidentals (C7 over A♯7); ties go to the conventional flat keys. */
function spellRoot(
  pc: number,
  octaveChroma: number,
  d: ChordDescription,
  keyFifths?: number
): Note {
  const candidates = [
    Note.fromMidi(octaveChroma + 12, "sharp"),
    Note.fromMidi(octaveChroma + 12, "flat"),
  ];
  let best = candidates[0] as Note;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const root of candidates) {
    let score = 0;
    if (keyFifths !== undefined) {
      // In a key, the spelling nearer the key on the line of fifths wins:
      // G♭ in D♭ major, F♯ in E major.
      const position =
        (LETTER_FIFTHS[root.step] as number) + 7 * root.alteration;
      score += Math.abs(position - (keyFifths + 2)) * 4;
    }
    for (const iv of d.intervals) {
      score += Math.abs(transpose(root, iv).alteration) * 2;
    }
    if (root.alteration !== 0)
      score += flatPcs.has(pc) === root.alteration < 0 ? 0 : 1;
    if (score < bestScore) {
      bestScore = score;
      best = root;
    }
  }
  return best;
}

/** Spell an unspelled bass to agree with the chord: one of its tones when it
 * is one, otherwise the spelling closer to the root's accidentals. */
function spellBass(bass: Note, chord: Chord): Note {
  const pc = pitchClassOf(bass);
  for (const tone of chord.notes) {
    if (pitchClassOf(tone) === pc) {
      return Note.of({
        step: tone.step,
        alteration: tone.alteration,
        octave:
          bass.octave +
          Math.round(
            (chroma(bass) - chroma({ ...tone, octave: bass.octave })) / 12
          ),
      });
    }
  }
  const tones = chord.notes;
  const prefer = tones.some((t) => t.alteration < 0)
    ? "flat"
    : tones.some((t) => t.alteration > 0)
      ? "sharp"
      : flatPcs.has(pc)
        ? "flat"
        : "sharp";
  return Note.fromMidi(chroma(bass) + 12, prefer);
}

/** Interval of `note` above `root` within an octave, spelled. */
function intervalAbove(root: Note, note: Note): Interval {
  const steps = (((note.step - root.step) % 7) + 7) % 7;
  const semitones = (((chroma(note) - chroma(root)) % 12) + 12) % 12;
  return { steps, semitones };
}

/**
 * Every sensible reading of a set of notes as a chord, best first.
 *
 * Notes may be note names, {@link Note}s, or MIDI numbers; numbers carry no
 * spelling, so their readings are spelled for the chord they form. A reading
 * may leave out the fifth (or, at a cost, the third, or the 9th of a 13th
 * chord), add up to two tones, and put a tone other than the root in the
 * bass (an inversion, or a slash bass from outside the chord). Readings are
 * ranked by how few of those changes they need and how common the quality
 * is, so `C E G A` gives `C6` before `Am7/C`, and `E G C` gives `C/E`.
 *
 * Returns `[]` when nothing reads as a chord — a tone cluster, say; see
 * `detectSonority` in the analysis module for naming those.
 *
 * @example
 * ```ts
 * import { detectChords } from "musictheoryjs";
 * detectChords(["C4", "E4", "G4", "A4"]).map((r) => r.symbol); // => ["C6", "Am7/C"]
 * detectChords(["E4", "G4", "C5"])[0].symbol; // => "C/E"
 * detectChords(["C4", "E4", "B4"])[0].symbol; // => "Cmaj7(no5)"
 * detectChords([60, 64, 70])[0].symbol; // => "C7no5"
 * detectChords([70, 74, 77, 80])[0].symbol; // => "Bb7"
 * detectChords(["Ab3", "C4", "Eb4", "F#4"])[0].symbol; // => "AbGer+6"
 * detectChords(["C4", "C#4", "D4"]); // => []
 * ```
 */
export function detectChords(
  notes: ReadonlyArray<NoteInput>,
  options: DetectChordsOptions = {}
): ChordReading[] {
  const ranked = rankReadings(notes, options);
  return ranked.candidates.map((c) => buildReading(c, ranked));
}

/** One reading before its chord is built: enough to rank it. */
interface Candidate {
  readonly rootPc: number;
  readonly rootNote: Note;
  readonly bassPc: number;
  readonly d: ChordDescription;
  /** Ranking cost: the fit plus any key preference. */
  readonly cost: number;
  /** How far the notes are from the reading, key aside. */
  readonly fit: number;
}

interface Ranked {
  readonly candidates: Candidate[];
  readonly spelled: boolean;
  readonly bass: Note;
  /** The key's line-of-fifths position, for spelling bare MIDI numbers. */
  readonly fifths?: number;
}

/** Reused by every ranking: step classes relative to the candidate root. */
const STEPS = new Int8Array(12);

/** Score every root without building any chords, best first. */
function rankReadings(
  notes: ReadonlyArray<NoteInput>,
  options: DetectChordsOptions,
  bestOnly = false
): Ranked {
  const count = notes.length;
  const parsed: Note[] = new Array(count);
  let spelled = true;
  for (let i = 0; i < count; i++) {
    const n = notes[i] as NoteInput;
    if (typeof n === "number") spelled = false;
    parsed[i] = Note.from(n);
  }
  if (count === 0) return { candidates: [], spelled, bass: Note.from("C4") };

  // Lowest instance of each pitch class, and the lowest note overall.
  const lowest: (Note | undefined)[] = new Array(12);
  const lowestChroma = new Float64Array(12).fill(Number.POSITIVE_INFINITY);
  let bass = parsed[0] as Note;
  let bassChroma = Number.POSITIVE_INFINITY;
  for (const n of parsed) {
    const c = chroma(n);
    const pc = ((c % 12) + 12) % 12;
    if (c < (lowestChroma[pc] as number)) {
      lowestChroma[pc] = c;
      lowest[pc] = n;
    }
    if (c < bassChroma) {
      bassChroma = c;
      bass = n;
    }
  }
  const bassPcAbs = ((bassChroma % 12) + 12) % 12;
  const preferredPc =
    options.root === undefined
      ? undefined
      : pitchClassOf(Note.from(options.root));
  const key = options.key === undefined ? undefined : resolveKey(options.key);

  const present: number[] = [];
  for (let pc = 0; pc < 12; pc++)
    if (lowest[pc] !== undefined) present.push(pc);

  // Try the bass as root first: an exact, common, correctly spelled match
  // there costs 0, and every other root costs at least an inversion, so
  // when only the best reading is wanted the search can stop.
  const bassIndex = present.indexOf(bassPcAbs);
  if (bassIndex > 0) {
    present.splice(bassIndex, 1);
    present.unshift(bassPcAbs);
  }

  const candidates: Candidate[] = [];
  for (const rootPc of present) {
    const rootNote = lowest[rootPc] as Note;
    let mask = 0;
    STEPS.fill(-1);
    for (const pc of present) {
      const rel = (pc - rootPc + 12) % 12;
      mask |= 1 << rel;
      STEPS[rel] = ((lowest[pc] as Note).step - rootNote.step + 7) % 7;
    }
    const bassPc = (bassPcAbs - rootPc + 12) % 12;
    const d = describeMask(
      mask,
      STEPS,
      spelled,
      bassPc === 0 ? undefined : bassPc
    );
    if (d === null) continue;
    if (
      options.exact &&
      (d.omitted.length > 0 || d.added.length > 0 || d.bassOutside)
    ) {
      continue;
    }
    let cost = d.cost;
    if (bassPc !== 0 && !d.bassOutside) {
      const tone = d.intervals.find(
        (iv) => ((iv.semitones % 12) + 12) % 12 === bassPc
      );
      const cls = tone === undefined ? 2 : ((tone.steps % 7) + 7) % 7;
      cost +=
        cls === 2 || cls === 4 || cls === 6
          ? COST_INVERSION
          : COST_EXTENSION_BASS;
    }
    // The fit to the notes is fixed here; a preferred root or a key only
    // changes the ranking.
    const fit = cost;
    if (fit > MAX_READING_COST && preferredPc !== rootPc) continue;
    if (preferredPc !== undefined && preferredPc !== rootPc) {
      cost += COST_OTHER_ROOT;
    }
    if (key !== undefined) {
      const rootRel = (rootPc - key.tonicPc + 12) % 12;
      if (rootRel === 0) {
        cost -= KEY_TONIC_BONUS;
        if (bassPc === 0) cost -= KEY_TONIC_BASS_BONUS;
      }
      let inKey = (key.mask >> rootRel) & 1;
      for (const iv of d.intervals) {
        if (!inKey) break;
        inKey &=
          (key.mask >> ((((rootRel + iv.semitones) % 12) + 12) % 12)) & 1;
      }
      if (inKey) cost -= KEY_DIATONIC_BONUS;
    }
    candidates.push({ rootPc, rootNote, bassPc, d, cost, fit });
    if (
      bestOnly &&
      cost === 0 &&
      preferredPc === undefined &&
      key === undefined
    ) {
      break;
    }
  }
  if (candidates.length > 1) {
    candidates.sort((a, b) => a.cost - b.cost || a.d.order - b.d.order);
  }
  return key === undefined
    ? { candidates, spelled, bass }
    : { candidates, spelled, bass, fifths: key.fifths };
}

function buildChord(c: Candidate, ranked: Ranked): Chord {
  const { d, bassPc } = c;
  const root = ranked.spelled
    ? c.rootNote
    : spellRoot(c.rootPc, chroma(c.rootNote), d, ranked.fifths);
  const exact = exactQualityOf(d);
  const chord = withBaseQuality(
    new Chord(root, d.intervals, exact),
    exact === undefined ? d.quality : undefined
  );
  if (bassPc === 0) return chord;
  return chord.withBass(
    ranked.spelled ? ranked.bass : spellBass(ranked.bass, chord)
  );
}

function buildReading(c: Candidate, ranked: Ranked): ChordReading {
  const { d } = c;
  const chord = buildChord(c, ranked);
  const root = chord.root;
  return {
    chord,
    symbol: chord.toString(),
    root,
    bass: chord.bass ?? root,
    quality: d.quality,
    omitted: intervalNames(d.omitted),
    added: intervalNames(d.added),
    exact: d.omitted.length === 0 && d.added.length === 0 && !d.bassOutside,
    confidence: 1 / (1 + c.fit),
  };
}

/** The best reading's chord alone, building nothing else: the fast path
 * behind `detectChord`. */
export function bestChordReading(
  notes: ReadonlyArray<NoteInput>,
  options: DetectChordsOptions = {}
): Chord | null {
  const ranked = rankReadings(notes, options, true);
  const first = ranked.candidates[0];
  return first === undefined ? null : buildChord(first, ranked);
}

/** The quality to stamp on a reading's chord: the described quality when
 * nothing was left out or added, so the chord prints its plain suffix. */
function exactQualityOf(d: ChordDescription): ChordQuality | undefined {
  if (d.omitted.length > 0 || d.added.length > 0) return undefined;
  const template = chordTemplate(d.quality);
  const same =
    template.length === d.intervals.length &&
    template.every(
      (iv, i) =>
        iv.steps === (d.intervals[i] as Interval).steps &&
        iv.semitones === (d.intervals[i] as Interval).semitones
    );
  return same ? d.quality : undefined;
}

/** How a set of notes compares with a chord, by pitch class. */
export interface ChordComparison {
  /** The chord's tones that are among the notes. */
  readonly present: readonly Note[];
  /** The chord's tones that are not, apart from those counted as altered. */
  readonly missing: readonly Note[];
  /** Notes outside the chord, apart from those counted as altered. */
  readonly added: readonly Note[];
  /** A missing tone with a note a semitone away in its place: the chord's
   * tone, and the note found. */
  readonly altered: readonly {
    readonly expected: Note;
    readonly found: Note;
  }[];
}

/**
 * Compare notes with a chord: which of its tones are there, which are
 * missing, which notes it doesn't have, and which tones were raised or
 * lowered (a missing tone with a note a semitone away). A slash bass counts
 * as one of the chord's tones.
 *
 * @example
 * ```ts
 * import { compareChord } from "musictheoryjs";
 * const c = compareChord(["C4", "E4", "G#4", "Bb4", "D5"], "C7");
 * c.altered.map((a) => `${a.expected.letter}→${a.found}`); // => ["G→G#4"]
 * c.added.map(String); // => ["D5"]
 * c.missing; // => []
 * ```
 */
export function compareChord(
  notes: ReadonlyArray<NoteInput>,
  target: ChordLike
): ChordComparison {
  const chord = Chord.from(target);
  const parsed = notes.map((n) => Note.from(n));
  const tones = chord.notes;
  const notePcs = new Set(parsed.map(pitchClassOf));
  const tonePcs = new Set(tones.map(pitchClassOf));

  const seenTone = new Set<number>();
  const present: Note[] = [];
  let missing: Note[] = [];
  for (const tone of tones) {
    const pc = pitchClassOf(tone);
    if (seenTone.has(pc)) continue;
    seenTone.add(pc);
    (notePcs.has(pc) ? present : missing).push(tone);
  }
  const seenNote = new Set<number>();
  let added: Note[] = [];
  for (const n of parsed) {
    const pc = pitchClassOf(n);
    if (tonePcs.has(pc) || seenNote.has(pc)) continue;
    seenNote.add(pc);
    added.push(n);
  }

  const altered: { expected: Note; found: Note }[] = [];
  for (const tone of [...missing]) {
    const pc = pitchClassOf(tone);
    const found = added.find((n) => {
      const d = (((pitchClassOf(n) - pc) % 12) + 12) % 12;
      return d === 1 || d === 11;
    });
    if (found !== undefined) {
      altered.push({ expected: tone, found });
      missing = missing.filter((t) => t !== tone);
      added = added.filter((n) => n !== found);
    }
  }
  return { present, missing, added, altered };
}

/** A reading of pitch-class weights (from audio chroma, or a weighted note
 * histogram). */
export interface WeightedChordReading {
  readonly chord: Chord;
  readonly symbol: string;
  readonly root: Note;
  readonly quality: ChordQuality;
  /** Cosine similarity between the weights and the chord's template,
   * 0 to 1. */
  readonly score: number;
}

/** Options for {@link detectChordsFromWeights}. */
export interface WeightedChordOptions {
  /** Qualities to consider. Default: the qualities tagged `common`. */
  readonly qualities?: readonly ChordQuality[];
  /** Weights for the bass register alone; when given, a reading whose
   * strongest bass pitch class is another chord tone gets that slash bass. */
  readonly bass?: ArrayLike<number>;
  /** How many readings to return. Default 5. */
  readonly limit?: number;
}

/**
 * Rank chords against twelve pitch-class weights (index 0 = C), as from a
 * chromagram frame. Each candidate is a root plus a quality; its score is the
 * cosine similarity between the weights and the quality's tones (the root
 * and third weighted a little above the rest), so the result degrades
 * gracefully with noisy input instead of needing exact notes.
 *
 * Returns `[]` for silence (all weights zero).
 *
 * @example
 * ```ts
 * import { detectChordsFromWeights } from "musictheoryjs";
 * const am = [0.9, 0, 0.1, 0, 0.8, 0, 0, 0.05, 0, 1, 0, 0];
 * detectChordsFromWeights(am)[0].symbol; // => "Am"
 * detectChordsFromWeights(new Array(12).fill(0)); // => []
 * ```
 */
export function detectChordsFromWeights(
  weights: ArrayLike<number>,
  options: WeightedChordOptions = {}
): WeightedChordReading[] {
  if (weights.length !== 12) {
    throw new RangeError(
      `expected 12 pitch-class weights (C through B), got ${weights.length}`
    );
  }
  const w = Array.from(weights, (x) => {
    if (!Number.isFinite(x) || x < 0) {
      throw new RangeError(
        `pitch-class weights must be non-negative numbers, got ${x}`
      );
    }
    return x;
  });
  const norm = Math.hypot(...w);
  if (norm === 0) return [];

  const qualities =
    options.qualities ??
    CHORD_DEFINITIONS.filter((d) => chordCommonness(d.name) === 0).map(
      (d) => d.name
    );
  const limit = options.limit ?? 5;

  const results: { reading: WeightedChordReading; order: number }[] = [];
  qualities.forEach((quality, order) => {
    const template = chordTemplate(quality);
    const profile = new Array<number>(12).fill(0);
    for (const iv of template) {
      const pc = ((iv.semitones % 12) + 12) % 12;
      const cls = ((iv.steps % 7) + 7) % 7;
      profile[pc] = Math.max(
        profile[pc] as number,
        cls === 0 ? 1 : cls === 2 ? 0.9 : cls === 4 ? 0.75 : 0.8
      );
    }
    const pNorm = Math.hypot(...profile);
    for (let root = 0; root < 12; root++) {
      let dot = 0;
      for (let pc = 0; pc < 12; pc++) {
        dot += (w[(pc + root) % 12] as number) * (profile[pc] as number);
      }
      const score = dot / (norm * pNorm);
      results.push({
        reading: weightedReading(root, quality, score, options.bass),
        order,
      });
    }
  });
  return results
    .sort((a, b) => b.reading.score - a.reading.score || a.order - b.order)
    .slice(0, limit)
    .map((r) => r.reading);
}

function weightedReading(
  rootPc: number,
  quality: ChordQuality,
  score: number,
  bassWeights: ArrayLike<number> | undefined
): WeightedChordReading {
  const template = chordTemplate(quality);
  const describe: ChordDescription = {
    quality,
    omitted: [],
    added: [],
    intervals: template,
    bassOutside: false,
    cost: 0,
    order: 0,
  };
  const root = spellRoot(rootPc, 48 + rootPc, describe);
  let chord = Chord.of(root, quality);
  if (bassWeights !== undefined && bassWeights.length === 12) {
    let bassPc = 0;
    for (let pc = 1; pc < 12; pc++) {
      if ((bassWeights[pc] as number) > (bassWeights[bassPc] as number))
        bassPc = pc;
    }
    if (bassPc !== rootPc) {
      const tone = chord.notes.find((n) => pitchClassOf(n) === bassPc);
      if (tone !== undefined) chord = chord.withBass(tone);
    }
  }
  return { chord, symbol: chord.toString(), root, quality, score };
}
