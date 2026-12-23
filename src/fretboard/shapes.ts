/**
 * Chord shapes: playable fingerings of a chord on a fretted instrument,
 * returned as chord-diagram data and ranked from easiest.
 *
 * A shape gives each string a fret, `0` for open or `null` for muted. Every
 * chord tone sounds (the perfect fifth may be left out of chords of four or
 * more notes), the fretted notes fit in `maxSpan` frets, and the lowest
 * sounding pitch is the root, or the slash bass when the chord has one.
 * Fingers are assigned in fret order, with an index-finger barre when the
 * shape needs one; a barre counts as one finger.
 *
 * Shapes are scored (lower is easier):
 *
 * - 1 per finger, plus 0.5 for a barre;
 * - 0.45 per fret of the lowest fretted note above the first fret, for
 *   shapes that reach past the first `maxSpan` frets;
 * - 0.5 per fret of span beyond the first;
 * - 3 per muted string between sounding strings;
 * - 1 per muted string at the bass edge (2 when inversions are allowed,
 *   since no bass needs clearing), 2 at the treble edge;
 * - -0.3 per open string, or 0.5 when the shape reaches past the first
 *   `maxSpan` frets;
 * - 0.5 when the fifth is left out;
 * - 1.5 per sounding string short of a full shape: four strings, or one
 *   fewer than the instrument has, or one more than the chord has tones,
 *   whichever is least;
 * - -2.5 on a standard-tuned guitar for the standard open and movable
 *   forms (the C, A, G, E, and D shapes and their minor, seventh,
 *   major-seventh, sus, and m7b5 cousins), so the shapes players learn
 *   first come first.
 */

import { Chord, type ChordLike } from "../chord/chord.js";
import { Note } from "../note/note.js";
import {
  type FrettedInstrument,
  type FrettedLike,
  asFretted,
  firstFret,
  midiAt,
  spellAs,
  topFret,
} from "./instrument.js";

/** An index-finger barre across adjacent strings at one fret. */
export interface Barre {
  readonly fret: number;
  /** Lowest string index covered (physical order). */
  readonly fromString: number;
  /** Highest string index covered. */
  readonly toString: number;
  readonly finger: number;
}

/** A chord shape, ready to draw as a chord diagram. */
export interface ChordShape {
  /** Per string in physical order: the fret (from the capo), `0` for
   * open, `null` for muted. */
  readonly frets: readonly (number | null)[];
  /** Per string: the suggested finger (1 index to 4 little), `null` for
   * open or muted strings. */
  readonly fingers: readonly (number | null)[];
  /** The fret the diagram starts at: `1` when the shape fits in the first
   * `maxSpan` frets, otherwise its lowest fretted fret. */
  readonly baseFret: number;
  readonly barres: readonly Barre[];
  /** The sounding notes in physical string order, spelled as chord tones. */
  readonly notes: readonly Note[];
  /** The lowest sounding note. */
  readonly bass: Note;
  /** Number of fingers used; a barre counts once. */
  readonly fingerCount: number;
  /** Playability score; lower is easier. */
  readonly score: number;
}

/** Options for {@link chordShapes}. */
export interface ChordShapeOptions {
  /** Default standard guitar. */
  readonly instrument?: FrettedLike;
  /** Most frets the fretted notes may cover, counted inclusively. Open
   * strings do not count. Default 4. */
  readonly maxSpan?: number;
  /** Highest fret to use, counted from the capo. Default 15, or the
   * instrument's last fret if lower. */
  readonly maxFret?: number;
  /** Allow any chord tone in the bass, not only the root (or slash bass).
   * Default false, except on re-entrant tunings such as ukulele GCEA,
   * where the lowest string is not the lowest pitch. */
  readonly inversions?: boolean;
  /** Allow leaving out a perfect fifth from chords of four or more notes.
   * Default true. */
  readonly omitFifth?: boolean;
  /** Most fingers available. Default 4. */
  readonly maxFingers?: number;
  /** Return at most this many shapes. Default all. */
  readonly limit?: number;
  /** A bass note to put lowest, overriding the chord's own slash bass. */
  readonly bass?: Note | string;
}

interface Tone {
  readonly pc: number;
  readonly note: Note;
  readonly fifth: boolean;
}

const pcOf = (midi: number): number => ((midi % 12) + 12) % 12;

/** Chord tones and the bass note, if any. */
function chordParts(
  input: ChordLike,
  bassOverride?: Note | string
): { tones: Tone[]; bass: Note | undefined; chord: Chord } {
  const chord = Chord.from(input);
  const notes = chord.tones;
  const tones: Tone[] = [];
  chord.intervals.forEach((iv, i) => {
    const note = notes[i] as Note;
    const pc = pcOf(note.midi);
    if (tones.some((t) => t.pc === pc)) return;
    const fifth = iv.steps % 7 === 4 && ((iv.semitones % 12) + 12) % 12 === 7;
    tones.push({ pc, note, fifth });
  });
  const slash = (chord as { bass?: Note }).bass;
  const bass =
    bassOverride !== undefined
      ? Note.from(bassOverride)
      : slash instanceof Note
        ? slash
        : undefined;
  return { tones, bass, chord };
}

interface Fingering {
  readonly fingers: (number | null)[];
  readonly barres: Barre[];
  readonly count: number;
}

/** Suggest fingers for a fret list, or null if it needs more
 * than `maxFingers`. */
function fingerShape(
  frets: readonly (number | null)[],
  maxFingers: number
): Fingering | null {
  const fretted: { s: number; f: number }[] = [];
  frets.forEach((f, s) => {
    if (f !== null && f > 0) fretted.push({ s, f });
  });
  const fingers: (number | null)[] = frets.map(() => null);
  if (fretted.length === 0) return { fingers, barres: [], count: 0 };
  fretted.sort((a, b) => a.f - b.f || a.s - b.s);
  const lo = (fretted[0] as { f: number }).f;
  const atLo = fretted.filter((x) => x.f === lo);
  const from = Math.min(...atLo.map((x) => x.s));
  const to = Math.max(...atLo.map((x) => x.s));
  let barreOk = atLo.length >= 2;
  for (let s = from; s <= to && barreOk; s++) {
    const f = frets[s];
    if (f === null || f === undefined || f < lo) barreOk = false;
  }
  const allSame = fretted.every((x) => x.f === lo);
  const lowestSounding = frets.findIndex((f) => f !== null);
  const wantBarre =
    barreOk &&
    (fretted.length > maxFingers ||
      fretted.length >= 4 ||
      (allSame && from === lowestSounding));
  if (wantBarre) {
    const rest = fretted.filter(
      (x) => !(x.f === lo && x.s >= from && x.s <= to)
    );
    const count = 1 + rest.length;
    if (count > maxFingers) return null;
    for (let s = from; s <= to; s++) if (frets[s] === lo) fingers[s] = 1;
    rest.forEach((x, i) => {
      fingers[x.s] = i + 2;
    });
    return {
      fingers,
      barres: [{ fret: lo, fromString: from, toString: to, finger: 1 }],
      count,
    };
  }
  if (fretted.length > maxFingers) return null;
  fretted.forEach((x, i) => {
    fingers[x.s] = i + 1;
  });
  return { fingers, barres: [], count: fretted.length };
}

function scoreShape(
  frets: readonly (number | null)[],
  fingering: Fingering,
  omittedFifth: boolean,
  maxSpan: number,
  freeBass: boolean,
  fullness: number
): number {
  let score = fingering.count + 0.5 * fingering.barres.length;
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  let openPosition = true;
  if (fretted.length > 0) {
    const lo = Math.min(...fretted);
    const hi = Math.max(...fretted);
    openPosition = hi <= maxSpan;
    if (!openPosition) score += 0.45 * (lo - 1);
    score += 0.5 * (hi - lo);
  }
  const first = frets.findIndex((f) => f !== null);
  let last = frets.length - 1;
  while (last >= 0 && frets[last] === null) last--;
  frets.forEach((f, s) => {
    if (f === null) {
      if (s < first) score += freeBass ? 2 : 1;
      else if (s > last) score += 2;
      else score += 3;
    } else if (f === 0) score += openPosition ? -0.3 : 0.5;
  });
  if (omittedFifth) score += 0.5;
  const sounding = frets.filter((f) => f !== null).length;
  score += 1.5 * Math.max(0, fullness - sounding);
  return Math.round(score * 1000) / 1000;
}

/**
 * The shapes guitarists learn first — the open C, A, G, E, and D forms and
 * their minor, seventh, major-seventh, suspended, and half-diminished
 * cousins — written for standard tuning with `null` for a muted string.
 * Moved up the neck (every fretted and open string raised together, the
 * open strings becoming a barre) they are the movable barre shapes.
 */
const STANDARD_FORMS: readonly (readonly (number | null)[])[] = [
  // major: E, A, C, G, D forms
  [0, 2, 2, 1, 0, 0],
  [null, 0, 2, 2, 2, 0],
  [null, 3, 2, 0, 1, 0],
  [3, 2, 0, 0, 0, 3],
  [null, null, 0, 2, 3, 2],
  // minor
  [0, 2, 2, 0, 0, 0],
  [null, 0, 2, 2, 1, 0],
  [null, null, 0, 2, 3, 1],
  // dominant 7th
  [0, 2, 0, 1, 0, 0],
  [null, 0, 2, 0, 2, 0],
  [null, 3, 2, 3, 1, 0],
  [3, 2, 0, 0, 0, 1],
  [null, null, 0, 2, 1, 2],
  [null, 2, 1, 2, 0, 2],
  // minor 7th
  [0, 2, 0, 0, 0, 0],
  [0, 2, 2, 0, 3, 0],
  [null, 0, 2, 0, 1, 0],
  [null, null, 0, 2, 1, 1],
  // major 7th
  [0, 2, 1, 1, 0, 0],
  [null, 0, 2, 1, 2, 0],
  [null, 3, 2, 0, 0, 0],
  [null, null, 0, 2, 2, 2],
  // suspended
  [0, 2, 2, 2, 0, 0],
  [null, 0, 2, 2, 3, 0],
  [null, null, 0, 2, 3, 3],
  [null, 0, 2, 2, 0, 0],
  [null, null, 0, 2, 3, 0],
  // half-diminished
  [null, 0, 1, 0, 1, null],
  [0, 1, 0, 0, 3, null],
];

const STANDARD_FORM_BONUS = 2.5;

/** Six strings tuned E A D G B E (any capo, any octave). */
function isStandardGuitar(inst: FrettedInstrument): boolean {
  const midis = inst.strings.map((n) => n.midi);
  if (midis.length !== 6) return false;
  const steps = [5, 5, 5, 4, 5];
  return steps.every(
    (step, i) => (midis[i + 1] as number) - (midis[i] as number) === step
  );
}

/** True when a shape is one of {@link STANDARD_FORMS}, open or moved up the
 * neck. */
function isStandardForm(frets: readonly (number | null)[]): boolean {
  return STANDARD_FORMS.some((form) => {
    let shift: number | null = null;
    for (let s = 0; s < 6; s++) {
      const want = form[s] as number | null;
      const got = frets[s] as number | null;
      if ((want === null) !== (got === null)) return false;
      if (want === null || got === null) continue;
      const d = got - want;
      if (shift === null) shift = d;
      else if (d !== shift) return false;
    }
    return shift !== null && shift >= 0;
  });
}

function isReentrant(inst: FrettedInstrument): boolean {
  return inst.strings.some(
    (n, i) => i > 0 && n.midi < (inst.strings[i - 1] as Note).midi
  );
}

function lowestPitchString(
  inst: FrettedInstrument,
  frets: readonly (number | null)[]
): number {
  let best = -1;
  let bestMidi = Number.POSITIVE_INFINITY;
  frets.forEach((f, s) => {
    if (f === null) return;
    const m = midiAt(inst, s, f);
    if (m < bestMidi) {
      bestMidi = m;
      best = s;
    }
  });
  return best;
}

/**
 * Playable shapes for a chord on a fretted instrument, easiest first. A
 * slash chord's bass (when the chord carries one) or `options.bass` must
 * sound lowest; otherwise the root does, unless `inversions` is set.
 * @throws {RangeError} for a `maxSpan`, `maxFret` or `maxFingers` out of
 *   range, or a chord symbol that does not parse.
 *
 * @example
 * ```ts
 * import { chordShapes, formatChordShape } from "musictheoryjs/fretboard";
 * chordShapes("C").map(formatChordShape)[0]; // => "x32010"
 * chordShapes("G")[0]?.fingers; // => [2, 1, null, null, null, 3]
 * chordShapes("F")[0]?.barres; // => [{ fret: 1, fromString: 0, toString: 5, finger: 1 }]
 * chordShapes("C", { instrument: "ukulele" }).map(formatChordShape)[0]; // => "0003"
 * chordShapes("C", { bass: "E" }).map(formatChordShape)[0]; // => "032010"
 * ```
 */
export function chordShapes(
  chord: ChordLike,
  options: ChordShapeOptions = {}
): ChordShape[] {
  const inst = asFretted(options.instrument);
  const maxSpan = options.maxSpan ?? 4;
  const maxFret = Math.min(options.maxFret ?? 15, topFret(inst));
  const maxFingers = options.maxFingers ?? 4;
  if (!Number.isInteger(maxSpan) || maxSpan < 1) {
    throw new RangeError(`maxSpan must be a positive integer, got ${maxSpan}`);
  }
  if (!Number.isInteger(maxFret) || maxFret < 0) {
    throw new RangeError(
      `maxFret must be a non-negative integer, got ${maxFret}`
    );
  }
  if (!Number.isInteger(maxFingers) || maxFingers < 1) {
    throw new RangeError(
      `maxFingers must be a positive integer, got ${maxFingers}`
    );
  }
  const { tones, bass } = chordParts(chord, options.bass);
  const bassPc = bass !== undefined ? pcOf(bass.midi) : undefined;
  const allowed = new Map<number, Note>();
  for (const t of tones) allowed.set(t.pc, t.note);
  if (bass !== undefined && !allowed.has(bassPc as number)) {
    allowed.set(bassPc as number, bass);
  }
  const rootPc = (tones[0] as Tone).pc;
  // Re-entrant tunings (ukulele GCEA) have no reliable low string, so the
  // bass rule only applies to them when asked for.
  const inversions = options.inversions ?? isReentrant(inst);
  const canOmitFifth = options.omitFifth !== false && tones.length >= 4;
  const requiredAll = new Set(allowed.keys());
  const fifthPc = tones.find((t) => t.fifth)?.pc;

  const n = inst.strings.length;
  const minSounding = Math.min(3, n, Math.max(requiredAll.size, 1));
  // Shapes thinner than this many strings score worse.
  const fullness = Math.min(4, n - 1, requiredAll.size + 1);
  const seen = new Set<string>();
  const candidates: {
    frets: (number | null)[];
    fingering: NonNullable<ReturnType<typeof fingerShape>>;
    key: string;
    lowMidi: number;
    lowPc: number;
    score: number;
  }[] = [];

  const standardTuning = isStandardGuitar(inst);
  // MIDI note of every string at every fret, computed once per call.
  const midiTable: number[][] = inst.strings.map((_, s) =>
    Array.from({ length: maxFret + 1 }, (_, f) => midiAt(inst, s, f))
  );
  let requiredMask = 0;
  for (const pc of requiredAll) requiredMask |= 1 << pc;
  // Pitch classes as bits, so a partial shape's coverage is one integer.
  // `must` is every tone a shape has to sound (the fifth may be left out).
  let must = 0;
  for (const pc of requiredAll) {
    if (!(canOmitFifth && pc === fifthPc && pc !== bassPc)) must |= 1 << pc;
  }

  /** A complete string assignment; `mask` holds the pitch classes it sounds. */
  const consider = (frets: (number | null)[], mask: number): void => {
    if ((mask & must) !== must) return;
    let sounding = 0;
    let low = -1;
    let lowMidi = Number.POSITIVE_INFINITY;
    for (let s = 0; s < n; s++) {
      const f = frets[s];
      if (f === null || f === undefined) continue;
      sounding++;
      const m = (midiTable[s] as number[])[f] as number;
      if (m < lowMidi) {
        lowMidi = m;
        low = s;
      }
    }
    if (sounding < minSounding) return;
    const omitted = (mask & requiredMask) !== requiredMask;
    const lowPc = pcOf(lowMidi);
    if (bassPc !== undefined) {
      if (lowPc !== bassPc) return;
    } else if (!inversions && lowPc !== rootPc) return;
    const key = frets.join(",");
    if (seen.has(key)) return;
    const fingering = fingerShape(frets, maxFingers);
    if (fingering === null) return;
    seen.add(key);
    // Score now; build the full shape (spelled notes) only for the shapes
    // returned, after sorting, since most callers keep the first few.
    candidates.push({
      frets: [...frets],
      fingering,
      key,
      lowMidi,
      lowPc,
      score:
        Math.round(
          (scoreShape(
            frets,
            fingering,
            omitted,
            maxSpan,
            inversions,
            fullness
          ) -
            (standardTuning && isStandardForm(frets)
              ? STANDARD_FORM_BONUS
              : 0)) *
            1000
        ) / 1000,
    });
  };

  const build = (c: (typeof candidates)[number]): ChordShape => {
    const fretted = c.frets.filter((f): f is number => f !== null && f > 0);
    const hi = fretted.length > 0 ? Math.max(...fretted) : 0;
    const lo = fretted.length > 0 ? Math.min(...fretted) : 1;
    const notes: Note[] = [];
    c.frets.forEach((f, s) => {
      if (f === null) return;
      const m = (midiTable[s] as number[])[f] as number;
      notes.push(spellAs(m, allowed.get(pcOf(m)) as Note));
    });
    return {
      frets: c.frets,
      fingers: c.fingering.fingers,
      baseFret: hi <= maxSpan ? 1 : lo,
      barres: c.fingering.barres,
      notes,
      bass: spellAs(c.lowMidi, allowed.get(c.lowPc) as Note),
      fingerCount: c.fingering.count,
      score: c.score,
    };
  };

  const bit = (pc: number) => 1 << pc;

  // Slide a window of maxSpan frets up the neck; each string may be muted,
  // open (if it sounds a chord tone) or fretted inside the window.
  for (let w = 1; w <= Math.max(1, maxFret - maxSpan + 1); w++) {
    const choices: (number | null)[][] = [];
    const masks: number[][] = [];
    for (let s = 0; s < n; s++) {
      const opts: (number | null)[] = [null];
      const optMasks: number[] = [0];
      const open = pcOf((midiTable[s] as number[])[0] as number);
      if (allowed.has(open)) {
        opts.push(0);
        optMasks.push(bit(open));
      }
      const first = firstFret(inst, s);
      for (let f = Math.max(w, first); f < w + maxSpan && f <= maxFret; f++) {
        const pc = pcOf((midiTable[s] as number[])[f] as number);
        if (allowed.has(pc)) {
          opts.push(f);
          optMasks.push(bit(pc));
        }
      }
      choices.push(opts);
      masks.push(optMasks);
    }
    // What strings s… could still add, to cut branches that cannot finish.
    const reach = new Array<number>(n + 1).fill(0);
    for (let s = n - 1; s >= 0; s--) {
      reach[s] =
        (reach[s + 1] as number) |
        (masks[s] as number[]).reduce((a, b) => a | b, 0);
    }
    const current: (number | null)[] = new Array(n).fill(null);
    const walk = (s: number, mask: number, sounding: number): void => {
      if (((mask | (reach[s] as number)) & must) !== must) return;
      if (sounding + (n - s) < minSounding) return;
      if (s === n) {
        consider(current, mask);
        return;
      }
      const opts = choices[s] as (number | null)[];
      const optMasks = masks[s] as number[];
      for (let i = 0; i < opts.length; i++) {
        const f = opts[i] as number | null;
        current[s] = f;
        walk(
          s + 1,
          mask | (optMasks[i] as number),
          f === null ? sounding : sounding + 1
        );
      }
      current[s] = null;
    };
    walk(0, 0, 0);
  }

  candidates.sort((a, b) => a.score - b.score || (a.key < b.key ? -1 : 1));
  const kept =
    options.limit !== undefined
      ? candidates.slice(0, options.limit)
      : candidates;
  return kept.map(build);
}

/**
 * A shape in the usual compact form: one character per string, `x` for
 * muted. When any fret is 10 or higher, frets are joined with `-`.
 *
 * @example
 * ```ts
 * import { formatChordShape } from "musictheoryjs/fretboard";
 * formatChordShape({ frets: [null, 3, 2, 0, 1, 0] }); // => "x32010"
 * formatChordShape({ frets: [null, 10, 12, 12, 12, 10] }); // => "x-10-12-12-12-10"
 * ```
 */
export function formatChordShape(shape: {
  readonly frets: readonly (number | null)[];
}): string {
  const parts = shape.frets.map((f) => (f === null ? "x" : String(f)));
  return shape.frets.some((f) => f !== null && f >= 10)
    ? parts.join("-")
    : parts.join("");
}
