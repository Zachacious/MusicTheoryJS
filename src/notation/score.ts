/**
 * The score model shared by the notation exporters.
 *
 * A {@link Score} is a list of events — a note, a stack of notes, or a rest,
 * each with a {@link DurationLike}, and optionally a chord symbol, lyric,
 * rehearsal mark, or key/time/tempo change — plus the usual front matter
 * (title, time signature, key, tempo). Multi-part scores hold `parts`, each
 * with one or more voices; a part can be written as tablature. The exporters also take lighter shapes and
 * normalise them here: a {@link Scale} becomes a run of notes, a {@link Chord}
 * one stacked event, and a plain array of note names a melody.
 */

import { Chord, type ChordLike } from "../chord/chord.js";
import type { FrettedInstrument } from "../fretboard/instrument.js";
import { type Key, type KeyLike, key as toKey } from "../key/key.js";
import { Note, type NoteInput, type NoteLike } from "../note/note.js";
import {
  type Duration,
  type DurationLike,
  asDuration,
  wholeNotes,
} from "../rhythm/duration.js";
import {
  type TimeSignature,
  type TimeSignatureLike,
  asTimeSignature,
} from "../rhythm/meter.js";
import { Scale } from "../scale/scale.js";

/** A string and fret for one note of a tab part (`string` is the 0-based
 * physical index, 0 nearest the player's chin; `fret` counts from the
 * capo). */
export interface TabPosition {
  readonly string: number;
  readonly fret: number;
}

/** One event in a score: a note, several notes sounding together, or —
 * with `notes` and `chord` both absent — a rest. */
export interface ScoreEvent {
  /** The pitches sounding, for a note (one) or a stack (several). */
  readonly notes?: ReadonlyArray<NoteInput>;
  /** A chord to sound, as an alternative to listing `notes`. */
  readonly chord?: ChordLike;
  /** How long the event lasts. Default a quarter. */
  readonly duration?: DurationLike;
  /** A chord symbol written above the staff (`"Cmaj7"`, `"G/B"`), whether
   * or not anything sounds — a lead sheet's harmony. */
  readonly symbol?: ChordLike;
  /** A lyric syllable sung on this event. */
  readonly lyric?: string;
  /** A rehearsal or section mark starting here (`"A"`, `"Chorus"`). */
  readonly mark?: string;
  /** A key change from this event on. Key and time changes must fall on a
   * barline. */
  readonly key?: KeyLike;
  /** A time-signature change from this event on (at a barline). */
  readonly timeSignature?: TimeSignatureLike;
  /** A tempo change from this event on, in quarter-note BPM. */
  readonly tempo?: number;
  /** For a tab part: the string and fret of each note, in the same order
   * as `notes`. Omitted positions are chosen by the tab fingering. */
  readonly positions?: readonly TabPosition[];
}

/** A clef for a part. */
export type Clef = "treble" | "bass" | "alto" | "tenor" | "treble-8vb" | "tab";

/** One part (one instrument, one staff) of a multi-part score. */
export interface ScorePart {
  /** Part name, e.g. `"Guitar"`. */
  readonly name?: string;
  /** The part's music: one list of events, or several simultaneous voices
   * (`voices[0]` is voice 1). */
  readonly events?: readonly ScoreEvent[];
  readonly voices?: readonly (readonly ScoreEvent[])[];
  /** Default treble, or tab when `tab` is set. */
  readonly clef?: Clef;
  /** Write this part as tablature for this fretted instrument; every note
   * then needs its `positions`. `tabPart` in the fretboard module builds
   * such a part, fingering included. */
  readonly tab?: FrettedInstrument;
}

/** Front matter shared by single- and multi-part scores. */
export interface ScoreFrontMatter {
  readonly title?: string;
  /** Default 4/4. */
  readonly timeSignature?: TimeSignatureLike;
  /** Key for the key signature, e.g. `"Bb major"`. Default C major. */
  readonly key?: KeyLike;
  /** Tempo in quarter-note beats per minute, emitted when given. */
  readonly tempo?: number;
}

/** A single-part score: events plus front matter. */
export interface Score extends ScoreFrontMatter {
  readonly events: readonly ScoreEvent[];
}

/** A score of several parts (instruments, staves), each with one or more
 * voices. Key, time-signature, tempo, and mark changes on the first part's
 * first voice apply to every part. */
export interface MultiPartScore extends ScoreFrontMatter {
  readonly parts: readonly ScorePart[];
}

/** What the exporters accept: a full {@link Score}, a {@link Scale} (a run of
 * its notes), a {@link Chord} (one stacked event), or an array mixing note
 * names, {@link Note}s, and {@link ScoreEvent}s. */
export type ScoreInput =
  | Score
  | MultiPartScore
  | Scale
  | Chord
  | ReadonlyArray<NoteInput | ScoreEvent>;

/** Options for the notation exporters. A full {@link Score} input wins over
 * these field by field. */
export interface NotationOptions {
  readonly title?: string;
  /** Default 4/4. */
  readonly timeSignature?: TimeSignatureLike;
  /** Key for the key signature. Default C major. */
  readonly key?: KeyLike;
  /** Tempo in quarter-note beats per minute. */
  readonly tempo?: number;
  /** Duration for events that don't carry their own. Default a quarter
   * (a bare {@link Chord} input defaults to a whole note instead). */
  readonly duration?: DurationLike;
}

/** A normalised event: concrete pitches (empty = rest), duration, and
 * whatever is written with it. */
export interface NormalEvent {
  readonly pitches: readonly Note[];
  readonly duration: Duration;
  readonly symbol?: Chord;
  readonly lyric?: string;
  readonly mark?: string;
  readonly key?: Key;
  readonly timeSignature?: TimeSignature;
  readonly tempo?: number;
  /** Tab positions, one per pitch, for tab parts. */
  readonly positions?: readonly TabPosition[];
}

/** A normalised part. */
export interface NormalPart {
  readonly name?: string;
  readonly clef: Clef;
  readonly voices: readonly (readonly NormalEvent[])[];
  readonly tab?: FrettedInstrument;
}

/** A normalised score, ready to render. */
export interface NormalScore {
  readonly title?: string;
  readonly timeSignature: TimeSignature;
  readonly key: Key;
  readonly tempo?: number;
  /** The first part's first voice (the whole music of a one-part score). */
  readonly events: readonly NormalEvent[];
  readonly parts: readonly NormalPart[];
}

function isScoreEvent(value: unknown): value is ScoreEvent {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof Note) &&
    !("step" in value) &&
    ("notes" in value ||
      "chord" in value ||
      "duration" in value ||
      "symbol" in value ||
      "lyric" in value ||
      "mark" in value)
  );
}

function normalEvent(event: ScoreEvent, fallback: DurationLike): NormalEvent {
  const pitches =
    event.chord !== undefined
      ? Chord.from(event.chord).notes
      : (event.notes ?? []).map((n) => Note.from(n));
  if (
    event.positions !== undefined &&
    event.positions.length !== pitches.length
  ) {
    throw new RangeError(
      `an event has ${pitches.length} notes but ${event.positions.length} tab positions`
    );
  }
  return {
    pitches,
    duration: asDuration(event.duration ?? fallback),
    ...(event.symbol !== undefined && { symbol: Chord.from(event.symbol) }),
    ...(event.lyric !== undefined && { lyric: event.lyric }),
    ...(event.mark !== undefined && { mark: event.mark }),
    ...(event.key !== undefined && { key: toKey(event.key) }),
    ...(event.timeSignature !== undefined && {
      timeSignature: asTimeSignature(event.timeSignature),
    }),
    ...(event.tempo !== undefined && { tempo: event.tempo }),
    ...(event.positions !== undefined && { positions: event.positions }),
  };
}

/** A tab part's events must place every note on the instrument. */
function checkTabVoice(
  events: readonly NormalEvent[],
  instrument: FrettedInstrument
): void {
  for (const e of events) {
    if (e.pitches.length === 0) continue;
    if (e.positions === undefined) {
      throw new RangeError(
        "a tab part needs string and fret positions for every note; build it with tabPart() from the fretboard module"
      );
    }
    for (const p of e.positions) {
      if (
        !Number.isInteger(p.string) ||
        p.string < 0 ||
        p.string >= instrument.strings.length ||
        !Number.isInteger(p.fret) ||
        p.fret < 0
      ) {
        throw new RangeError(
          `tab position { string: ${p.string}, fret: ${p.fret} } is not on the ${instrument.name}`
        );
      }
    }
  }
}

/** Normalise any {@link ScoreInput} to a {@link NormalScore}. */
export function asScore(
  input: ScoreInput,
  options: NotationOptions = {}
): NormalScore {
  let score: Score | MultiPartScore;
  if (input instanceof Scale) {
    score = { events: input.notes.map((n) => ({ notes: [n] })) };
  } else if (input instanceof Chord) {
    score = {
      events: [{ notes: input.notes, duration: options.duration ?? 1 }],
    };
  } else if (Array.isArray(input)) {
    score = {
      events: (input as ReadonlyArray<NoteInput | ScoreEvent>).map((item) =>
        isScoreEvent(item) ? item : { notes: [item] }
      ),
    };
  } else {
    score = input as Score | MultiPartScore;
  }

  const fallback = options.duration ?? 4;
  const partInputs: readonly ScorePart[] =
    "parts" in score && score.parts.length > 0
      ? score.parts
      : [{ events: "events" in score ? score.events : [] }];
  const parts: NormalPart[] = partInputs.map((part) => {
    const voiceInputs =
      part.voices !== undefined && part.voices.length > 0
        ? part.voices
        : [part.events ?? []];
    const instrument = part.tab;
    const voices = voiceInputs.map((voice) => {
      const events = voice.map((e) => normalEvent(e, fallback));
      if (instrument !== undefined) checkTabVoice(events, instrument);
      return events;
    });
    return {
      ...(part.name !== undefined && { name: part.name }),
      clef: part.clef ?? (instrument !== undefined ? "tab" : "treble"),
      voices,
      ...(instrument !== undefined && { tab: instrument }),
    };
  });

  return {
    ...((score.title ?? options.title)
      ? { title: score.title ?? options.title }
      : {}),
    timeSignature: asTimeSignature(
      score.timeSignature ?? options.timeSignature ?? "4/4"
    ),
    key: toKey(score.key ?? options.key ?? "C major"),
    ...((score.tempo ?? options.tempo) !== undefined
      ? { tempo: score.tempo ?? options.tempo }
      : {}),
    events: (parts[0] as NormalPart).voices[0] ?? [],
    parts,
  };
}

const EPS = 1e-9;

/** Plain and dotted note values, longest first, for greedy decomposition. */
const CANDIDATES: readonly Duration[] = [0.5, 1, 2, 4, 8, 16, 32, 64, 128]
  .flatMap((value) => [2, 1, 0].map((dots) => ({ value, dots })))
  .sort((a, b) => wholeNotes(b) - wholeNotes(a));

/**
 * Decompose a span of whole notes into plain/dotted values, longest first —
 * the pieces of a note split across a barline, or the rests that pad out a
 * measure. Residues below a 128th are dropped.
 */
export function decomposeWholeNotes(span: number): Duration[] {
  const out: Duration[] = [];
  let rest = span;
  while (rest > 1 / 128 - EPS) {
    const picked = CANDIDATES.find((c) => wholeNotes(c) <= rest + EPS);
    if (picked === undefined) break;
    out.push(picked);
    rest -= wholeNotes(picked);
  }
  return out;
}

/** A rendered piece of an event after barline splitting: its duration,
 * whether a tie continues into the next piece, and whether it is the
 * event's first piece (where symbols, lyrics, and marks are written). */
export interface EventPiece {
  readonly event: NormalEvent;
  readonly duration: Duration;
  readonly tie: boolean;
  readonly first: boolean;
}

/** One measure of pieces. The last measure of a score may run short. */
export type Measure = EventPiece[];

/** The meter of each measure, for scores whose time signature changes. */
export interface LaidOutVoice {
  readonly measures: Measure[];
  readonly meters: TimeSignature[];
}

const barWhole = (ts: TimeSignature): number => ts.numerator / ts.denominator;

/**
 * Lay a voice into measures, following time-signature changes on its
 * events, and splitting events that cross a barline into tied pieces.
 * Rests split without ties.
 * @throws {RangeError} when a tuplet crosses a barline, or a key or time
 *   change falls inside a measure.
 */
export function layoutVoice(
  events: readonly NormalEvent[],
  timeSignature: TimeSignature,
  schedule?: readonly TimeSignature[]
): LaidOutVoice {
  // With a schedule (another voice's meters), measure i takes schedule[i]
  // and changes on this voice's own events are ignored.
  const scheduled = (index: number): TimeSignature =>
    schedule?.[index] ?? schedule?.[schedule.length - 1] ?? timeSignature;
  let meter = schedule ? scheduled(0) : timeSignature;
  let barLength = barWhole(meter);
  const measures: Measure[] = [[]];
  const meters: TimeSignature[] = [meter];
  let used = 0; // whole notes used in the current measure

  const push = (piece: EventPiece, length: number) => {
    (measures[measures.length - 1] as Measure).push(piece);
    used += length;
    if (used >= barLength - EPS) {
      measures.push([]);
      if (schedule) {
        meter = scheduled(measures.length - 1);
        barLength = barWhole(meter);
      }
      meters.push(meter);
      used = 0;
    }
  };

  for (const event of events) {
    if (event.timeSignature !== undefined || event.key !== undefined) {
      if (used > EPS) {
        throw new RangeError(
          "a key or time-signature change must start a measure"
        );
      }
      if (event.timeSignature !== undefined && !schedule) {
        meter = event.timeSignature;
        barLength = barWhole(meter);
        meters[meters.length - 1] = meter;
      }
    }
    let remaining = wholeNotes(event.duration);
    const room = barLength - used;
    if (remaining <= room + EPS) {
      push(
        { event, duration: event.duration, tie: false, first: true },
        remaining
      );
      continue;
    }
    if (event.duration.tuplet !== undefined) {
      throw new RangeError(
        "a tuplet crosses a barline; re-group the tuplet or change the meter"
      );
    }
    const isRest = event.pitches.length === 0;
    // Fill the current measure, then whole measures, then the remainder —
    // each span decomposed into plain/dotted values, tied (unless a rest).
    const spans: number[] = [room];
    remaining -= room;
    while (remaining > barLength + EPS) {
      spans.push(barLength);
      remaining -= barLength;
    }
    if (remaining > EPS) spans.push(remaining);
    const pieces = spans.flatMap((span) => decomposeWholeNotes(span));
    pieces.forEach((duration, i) => {
      push(
        {
          event,
          duration,
          tie: !isRest && i < pieces.length - 1,
          first: i === 0,
        },
        wholeNotes(duration)
      );
    });
  }

  const last = measures[measures.length - 1] as Measure;
  if (last.length === 0 && measures.length > 1) {
    measures.pop();
    meters.pop();
  }
  return { measures, meters };
}
