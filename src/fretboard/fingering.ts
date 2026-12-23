/**
 * Tab fingering: choose a string and fret for every note of a melody or
 * chord sequence so the fretting hand moves as little as possible.
 *
 * Each time slice (one note, or the notes that start together) gets a list
 * of candidate placements. The hand is modelled as a window of `maxSpan`
 * frets with the index finger on its lowest fret; a placement's fretted
 * notes must lie inside the window. A Viterbi pass over (placement, window)
 * pairs picks the sequence with the lowest total cost. Costs, in rough
 * order of weight:
 *
 * - a position shift (the window moves): 1.5 plus 0.3 per fret moved;
 * - movement within the window: 0.1 per fret between note centres;
 * - crossing strings: 0.1 per string;
 * - height on the neck: 0.03 per fret, plus 0.1 for any fretted note, so
 *   open strings and low positions win ties;
 * - an open string while the window starts above fret 2: 0.4;
 * - a chord's own span: 0.2 per fret between its lowest and highest
 *   fretted notes.
 *
 * Open strings do not need the hand, so the window stays where it was
 * across them.
 */

import type { NoteStreamInput } from "../analysis/types.js";
import { Note, type NoteInput, type NoteLike } from "../note/note.js";
import {
  type FretPosition,
  type FrettedInstrument,
  type FrettedLike,
  asFretted,
  fretPositions,
  topFret,
} from "./instrument.js";

/** One time slice of a tab: the placements of the notes that start
 * together, ordered by string. */
export interface TabEvent {
  /** Start time, in the input's unit (beats for a sequence stream; the
   * slice index for a plain note list). */
  readonly start: number;
  /** Duration in the same unit (`1` for a plain note list). */
  readonly duration: number;
  readonly notes: readonly FretPosition[];
}

/** A fingered passage: the instrument and every placed note, as data for
 * {@link renderTab} or a notation writer. */
export interface Tablature {
  readonly instrument: FrettedInstrument;
  readonly events: readonly TabEvent[];
  /** True when the input carried its own timing (a note stream). */
  readonly timed: boolean;
}

/** Options for {@link tabFingering}. */
export interface TabFingeringOptions {
  /** The instrument (a preset name, string list or instrument). Default
   * standard guitar. */
  readonly instrument?: FrettedLike;
  /** Highest fret to use, counted from the capo. Default the instrument's
   * last fret. */
  readonly maxFret?: number;
  /** Most frets one hand position covers, counted inclusively. A chord's
   * fretted notes must fit inside it, and melody notes outside the current
   * window cost a position shift. Default 4. */
  readonly maxSpan?: number;
}

/** A pitch, or several pitches sounding together. */
export type TabNoteInput = Note | NoteLike | string | readonly NoteInput[];

const EPS = 1e-9;
const MAX_CANDIDATES = 96;

interface Slice {
  readonly start: number;
  readonly duration: number;
  readonly pitches: readonly Note[];
}

interface Candidate {
  readonly notes: readonly FretPosition[];
  /** Lowest and highest fretted fret, or null when every note is open. */
  readonly lo: number | null;
  readonly hi: number | null;
  readonly meanString: number;
  readonly opens: number;
  readonly cost: number;
}

function isStream(input: readonly unknown[]): input is NoteStreamInput {
  const first = input[0];
  return (
    typeof first === "object" &&
    first !== null &&
    !Array.isArray(first) &&
    "pitch" in first &&
    "start" in first
  );
}

function slicesOf(input: readonly TabNoteInput[] | NoteStreamInput): Slice[] {
  if (input.length === 0) return [];
  if (isStream(input)) {
    const events = [...input]
      .map((e) => ({ ...e, pitch: Note.from(e.pitch) }))
      .sort((a, b) => a.start - b.start || a.pitch.midi - b.pitch.midi);
    const out: { start: number; duration: number; pitches: Note[] }[] = [];
    for (const e of events) {
      const last = out[out.length - 1];
      if (last !== undefined && Math.abs(last.start - e.start) < EPS) {
        last.pitches.push(e.pitch);
        last.duration = Math.max(last.duration, e.duration);
      } else {
        out.push({ start: e.start, duration: e.duration, pitches: [e.pitch] });
      }
    }
    return out;
  }
  return (input as readonly TabNoteInput[]).map((item, i) => {
    const list = Array.isArray(item) ? item : [item];
    return {
      start: i,
      duration: 1,
      pitches: (list as readonly NoteInput[]).map((p) => Note.from(p)),
    };
  });
}

function handCentre(c: Candidate): number | null {
  return c.lo === null || c.hi === null ? null : (c.lo + c.hi) / 2;
}

function staticCost(notes: readonly FretPosition[]): number {
  let cost = 0;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const n of notes) {
    if (n.fret > 0) {
      cost += 0.1 + 0.03 * n.fret;
      lo = Math.min(lo, n.fret);
      hi = Math.max(hi, n.fret);
    }
  }
  if (hi >= lo) cost += 0.2 * (hi - lo);
  return cost;
}

function candidate(notes: readonly FretPosition[]): Candidate {
  let lo: number | null = null;
  let hi: number | null = null;
  let strings = 0;
  for (const n of notes) {
    strings += n.string;
    if (n.fret > 0) {
      lo = lo === null ? n.fret : Math.min(lo, n.fret);
      hi = hi === null ? n.fret : Math.max(hi, n.fret);
    }
  }
  const sorted = [...notes].sort((a, b) => a.string - b.string);
  return {
    notes: sorted,
    lo,
    hi,
    meanString: strings / notes.length,
    opens: notes.filter((n) => n.fret === 0).length,
    cost: staticCost(notes),
  };
}

/** Assign each pitch to a distinct string, keeping fretted notes within
 * `maxSpan` frets. */
function candidatesFor(
  pitches: readonly Note[],
  options: Record<number, FretPosition[]>,
  maxSpan: number
): Candidate[] {
  const out: Candidate[] = [];
  const chosen: FretPosition[] = [];
  const used = new Set<number>();
  const walk = (i: number, lo: number, hi: number): void => {
    if (i === pitches.length) {
      out.push(candidate(chosen));
      return;
    }
    for (const p of options[i] as FretPosition[]) {
      if (used.has(p.string)) continue;
      let nlo = lo;
      let nhi = hi;
      if (p.fret > 0) {
        nlo = Math.min(lo, p.fret);
        nhi = Math.max(hi, p.fret);
        if (nhi - nlo + 1 > maxSpan) continue;
      }
      used.add(p.string);
      chosen.push(p);
      walk(i + 1, nlo, nhi);
      chosen.pop();
      used.delete(p.string);
    }
  };
  walk(0, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
  out.sort((a, b) => a.cost - b.cost);
  return out.slice(0, MAX_CANDIDATES);
}

/** A hand state: a placement plus the fret under the index finger. */
interface State {
  readonly cand: Candidate;
  readonly hand: number;
}

/** Every hand window (index-finger fret) that holds a placement's fretted
 * notes; an all-open placement leaves the hand wherever it was. */
function statesFor(c: Candidate, maxSpan: number, lastWindow: number): State[] {
  const out: State[] = [];
  if (c.lo === null || c.hi === null) {
    for (let h = 1; h <= lastWindow; h++) out.push({ cand: c, hand: h });
    return out;
  }
  for (let h = Math.max(1, c.hi - maxSpan + 1); h <= c.lo; h++) {
    out.push({ cand: c, hand: h });
  }
  return out;
}

function transitionCost(prev: State, next: State): number {
  let cost = 0.1 * Math.abs(next.cand.meanString - prev.cand.meanString);
  const a = handCentre(prev.cand);
  const b = handCentre(next.cand);
  if (a !== null && b !== null) cost += 0.1 * Math.abs(b - a);
  if (next.hand !== prev.hand)
    cost += 1.5 + 0.3 * Math.abs(next.hand - prev.hand);
  return cost;
}

/**
 * Choose a string and fret for every note so the hand moves as little as
 * possible. Input is a list of pitches (an inner array is a chord, its
 * notes on distinct strings), or a note stream, whose notes that start
 * together form chords. Placements keep the input's spelling.
 * @throws {RangeError} when a note is outside the instrument's range, or a
 *   chord has more notes than strings or cannot fit within `maxSpan`.
 *
 * @example
 * ```ts
 * import { tabFingering } from "musictheoryjs/fretboard";
 * const tab = tabFingering(["C4", "D4", "E4", "F4", "G4"]);
 * tab.events.map((e) => [e.notes[0]?.string, e.notes[0]?.fret]); // => [[4,1],[4,3],[5,0],[5,1],[5,3]]
 * tabFingering(["E5", "F5", "G5"]).events.map((e) => e.notes[0]?.fret); // => [12,13,15]
 * tabFingering([["E2", "B2", "E3"]]).events[0]?.notes.map((n) => n.fret); // => [0,2,2]
 * tabFingering(["C1"]); // => throws "cannot be played"
 * ```
 */
export function tabFingering(
  input: readonly TabNoteInput[] | NoteStreamInput,
  options: TabFingeringOptions = {}
): Tablature {
  const inst = asFretted(options.instrument);
  const maxFret = Math.min(options.maxFret ?? topFret(inst), topFret(inst));
  const maxSpan = options.maxSpan ?? 4;
  if (!Number.isInteger(maxFret) || maxFret < 0) {
    throw new RangeError(
      `maxFret must be a non-negative integer, got ${maxFret}`
    );
  }
  if (!Number.isInteger(maxSpan) || maxSpan < 1) {
    throw new RangeError(`maxSpan must be a positive integer, got ${maxSpan}`);
  }
  const slices = slicesOf(input);
  const timed = input.length > 0 && isStream(input);

  const layers: Candidate[][] = slices.map((slice) => {
    if (slice.pitches.length > inst.strings.length) {
      throw new RangeError(
        `chord at ${slice.start} has ${slice.pitches.length} notes but the instrument has ${inst.strings.length} strings`
      );
    }
    const opts: Record<number, FretPosition[]> = {};
    slice.pitches.forEach((p, i) => {
      const where = fretPositions(inst, p, { maxFret });
      if (where.length === 0) {
        throw new RangeError(
          `note ${p.toString()} cannot be played on this ${inst.name} within fret ${maxFret}`
        );
      }
      opts[i] = where;
    });
    const cands = candidatesFor(slice.pitches, opts, maxSpan);
    if (cands.length === 0) {
      throw new RangeError(
        `chord ${slice.pitches.map(String).join(" ")} cannot be fingered on distinct strings within ${maxSpan} frets`
      );
    }
    return cands;
  });

  if (layers.length === 0) return { instrument: inst, events: [], timed };

  // Viterbi over (placement, hand window) states.
  const lastWindow = Math.max(1, maxFret - maxSpan + 1);
  const states: State[][] = layers.map((layer) =>
    layer.flatMap((c) => statesFor(c, maxSpan, lastWindow))
  );
  // Open strings are cheapest near the nut; with the hand up the neck they
  // cost a little more than a fretted note in position.
  const own = (st: State): number =>
    st.cand.cost + (st.hand > 2 ? 0.4 * st.cand.opens : 0);
  let best = (states[0] as State[]).map(own);
  const back: number[][] = [];
  for (let t = 1; t < states.length; t++) {
    const prevLayer = states[t - 1] as State[];
    const layer = states[t] as State[];
    const nextBest: number[] = [];
    const ptr: number[] = [];
    for (const st of layer) {
      let min = Number.POSITIVE_INFINITY;
      let arg = 0;
      for (let j = 0; j < prevLayer.length; j++) {
        const v =
          (best[j] as number) + transitionCost(prevLayer[j] as State, st);
        if (v < min) {
          min = v;
          arg = j;
        }
      }
      nextBest.push(min + own(st));
      ptr.push(arg);
    }
    best = nextBest;
    back.push(ptr);
  }
  let idx = 0;
  for (let i = 1; i < best.length; i++) {
    if ((best[i] as number) < (best[idx] as number)) idx = i;
  }
  const picks: Candidate[] = new Array(states.length);
  for (let t = states.length - 1; t >= 0; t--) {
    picks[t] = ((states[t] as State[])[idx] as State).cand;
    if (t > 0) idx = (back[t - 1] as number[])[idx] as number;
  }
  const events: TabEvent[] = slices.map((s, t) => ({
    start: s.start,
    duration: s.duration,
    notes: (picks[t] as Candidate).notes,
  }));
  return { instrument: inst, events, timed };
}
