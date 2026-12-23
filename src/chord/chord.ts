/**
 * `Chord` — a root plus a set of spelled intervals, yielding correctly spelled
 * chord tones.
 *
 * Chords can be built from a symbol (`Chord.from("Cmaj7")`), from a root and a
 * quality (`Chord.of("C4", "min7")`), or from arbitrary intervals. Instances
 * are immutable; inversions and quality changes return new chords.
 */

import { PERFECT_OCTAVE } from "../interval/constants.js";
import {
  type Interval,
  addIntervals,
  intervalName,
  intervalNumber,
  transpose,
} from "../interval/interval.js";
import {
  type IntervalLike,
  asInterval,
  intervalFromSemitones,
} from "../interval/parse.js";
import {
  type EnharmonicPreference,
  Note,
  type NoteInput,
  type NoteLike,
} from "../note/note.js";
import { chroma } from "../pitch/spelled.js";
import { detectQuality } from "./analysis.js";
import { baseQualityOf, withBaseQuality } from "./base.js";
import { type ChordModifier, applyChordModifiers } from "./modify.js";
import { normalizeChordQuality, parseChordSymbol } from "./parse.js";
import { describedSuffix, diffFromQuality, exactQuality } from "./symbol.js";
import {
  CHORD_SUFFIXES,
  CHORD_TEMPLATES,
  type ChordQuality,
  chordTemplate,
} from "./templates.js";

/** A chord described as plain data: a root plus a canonical quality and/or
 * explicit intervals (spelled or named). */
export interface ChordSpec {
  readonly root: NoteInput;
  readonly quality?: string;
  readonly intervals?: ReadonlyArray<Interval | string>;
  /** A slash bass, e.g. `"E3"` for C/E. */
  readonly bass?: NoteInput;
}

/** Anything the ergonomic layer accepts as a chord: a {@link Chord}, a symbol
 * string like `"Cmaj7"`, or a {@link ChordSpec} object. */
export type ChordLike = Chord | string | ChordSpec;

function chordFromSpec(spec: ChordSpec): Chord {
  // Accept canonical names and symbol-suffix aliases ("min7" and "m7") alike.
  const quality =
    spec.quality !== undefined
      ? (normalizeChordQuality(spec.quality) ?? undefined)
      : undefined;
  if (spec.intervals !== undefined) {
    return new Chord(
      spec.root,
      spec.intervals.map(asInterval),
      quality,
      spec.bass
    );
  }
  if (quality !== undefined) {
    return new Chord(spec.root, chordTemplate(quality), quality, spec.bass);
  }
  throw new RangeError(
    `chord spec needs intervals or a known quality, got "${spec.quality}"`
  );
}

function sameIntervals(
  a: readonly Interval[],
  b: readonly Interval[]
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (iv, i) =>
        iv.steps === (b[i] as Interval).steps &&
        iv.semitones === (b[i] as Interval).semitones
    )
  );
}

/** A modifier given to a {@link Chord} method: `"b9"`, `"#11"`, `9`. */
function readDegree(
  input: string | number,
  method: string
): {
  degree: number;
  shift: number;
} {
  const text = String(input).trim();
  const match = /^([#b♯♭+-]*)(\d+)$/u.exec(text);
  if (!match) {
    throw new RangeError(
      `${method}() takes a chord degree such as 9, "b9" or "#11", got "${text}"`
    );
  }
  let shift = 0;
  for (const ch of match[1] as string) {
    shift += ch === "#" || ch === "♯" || ch === "+" ? 1 : -1;
  }
  return { degree: Number(match[2]), shift };
}

/** Place a slash bass below the root: the highest octave of its spelling
 * that still sounds lower. */
function bassBelow(root: Note, bass: Note): Note {
  let octave = root.octave;
  while (
    chroma({ step: bass.step, alteration: bass.alteration, octave }) >=
    chroma(root)
  ) {
    octave--;
  }
  return bass.octave === octave ? bass : bass.withOctave(octave);
}

export class Chord {
  readonly root: Note;
  readonly intervals: readonly Interval[];
  /** Canonical quality when the chord was built from one; `undefined` for inversions/custom voicings. */
  readonly quality: ChordQuality | undefined;
  /**
   * The slash bass (`"C/E"` → E3): a note that sounds below the root, either
   * one of the chord's tones or another note. `undefined` when the root is
   * in the bass.
   */
  readonly bass: Note | undefined;

  constructor(
    root: NoteInput,
    intervals: readonly Interval[],
    quality?: ChordQuality,
    bass?: NoteInput
  ) {
    this.root = Note.from(root);
    this.intervals = intervals;
    this.quality = quality;
    let slash: Note | undefined;
    if (bass !== undefined) {
      const b = Note.from(bass);
      if (b.step !== this.root.step || b.alteration !== this.root.alteration) {
        slash = bassBelow(this.root, b);
      }
    }
    this.bass = slash;
  }

  /** Build a chord from a root and a canonical quality, e.g. `Chord.of("C4", "min7")`. */
  static of(root: NoteInput, quality: ChordQuality): Chord {
    return new Chord(root, chordTemplate(quality), quality);
  }

  /**
   * Build a chord from any {@link ChordLike}: a symbol such as `"Cmaj7"`,
   * `"F#m"`, `"Bb7"` (root octave defaults to 4), an existing chord, or a
   * `{root, quality}` / `{root, intervals}` object.
   */
  static from(input: ChordLike): Chord {
    if (input instanceof Chord) return input;
    if (typeof input === "string") {
      const parsed = parseChordSymbol(input);
      const c = new Chord(
        Note.of(parsed.root),
        parsed.intervals,
        parsed.exact ? parsed.quality : undefined,
        parsed.bass === undefined ? undefined : Note.of(parsed.bass)
      );
      return parsed.exact ? c : withBaseQuality(c, parsed.quality);
    }
    return chordFromSpec(input);
  }

  /**
   * Build a chord from a root and semitone offsets, e.g.
   * `Chord.fromSemitones("C4", [0, 4, 7])`. When the offsets match a known
   * quality the chord takes that quality's canonical spelled intervals (so
   * `[0, 3, 6, 9]` really is a dim7 with a diminished seventh, not a sixth);
   * otherwise each offset is spelled conventionally.
   */
  static fromSemitones(
    root: NoteInput,
    semitones: readonly number[],
    options: { prefer?: EnharmonicPreference } = {}
  ): Chord {
    // Only adopt a detected quality when it accounts for every offset —
    // [0,4,7,12] must stay four tones, not collapse to a triad.
    const quality = detectQuality(semitones);
    if (
      quality !== undefined &&
      chordTemplate(quality).length === semitones.length
    ) {
      return Chord.of(root, quality);
    }
    const intervals = semitones.map((s) =>
      intervalFromSemitones(s, options.prefer)
    );
    return new Chord(root, intervals);
  }

  /** The chord tones, correctly spelled, lowest first. A slash bass comes
   * first, below the root-position chord. */
  get notes(): Note[] {
    const tones = this.tones;
    return this.bass === undefined ? tones : [this.bass, ...tones];
  }

  /**
   * The chord's own tones, one per interval and in the same order, without
   * any slash bass — `tones[i]` is `intervals[i]` above the root.
   *
   * @example
   * ```ts
   * import { Chord } from "musictheoryjs";
   * Chord.from("C/E").tones.map(String); // => ["C4","E4","G4"]
   * Chord.from("C/E").notes.map(String); // => ["E3","C4","E4","G4"]
   * ```
   */
  get tones(): Note[] {
    return this.intervals.map((iv) => Note.of(transpose(this.root, iv)));
  }

  /** Note names of the chord tones. */
  noteNames(): string[] {
    return this.notes.map((n) => n.toString());
  }

  /** Number of chord tones. */
  get size(): number {
    return this.intervals.length;
  }

  private nth(number: number): Interval | undefined {
    return this.intervals.find((iv) => intervalNumber(iv) === number);
  }

  /** True if the chord has a major third. */
  isMajor(): boolean {
    const third = this.nth(3);
    return third?.semitones === 4;
  }

  /** True if the chord has a minor third. */
  isMinor(): boolean {
    const third = this.nth(3);
    return third?.semitones === 3;
  }

  /** True if the chord has a minor third and diminished fifth. */
  isDiminished(): boolean {
    return this.nth(3)?.semitones === 3 && this.nth(5)?.semitones === 6;
  }

  /** True if the chord has a major third and augmented fifth. */
  isAugmented(): boolean {
    return this.nth(3)?.semitones === 4 && this.nth(5)?.semitones === 8;
  }

  /**
   * Invert the chord: move the lowest tone up an octave to the top. Returns a
   * new chord; the canonical quality is cleared since the voicing has changed.
   */
  invert(): Chord {
    if (this.intervals.length < 2) return this;
    const [first, ...rest] = this.intervals;
    const raised = addIntervals(first as Interval, PERFECT_OCTAVE);
    return new Chord(this.root, [...rest, raised], undefined, this.bass);
  }

  /** True if `other` has the same root spelling, the same intervals, and
   * the same slash bass (by spelling). */
  equals(other: Chord): boolean {
    const sameBass =
      this.bass === undefined
        ? other.bass === undefined
        : other.bass !== undefined &&
          this.bass.step === other.bass.step &&
          this.bass.alteration === other.bass.alteration;
    return (
      this.root.equals(other.root) &&
      sameIntervals(this.intervals, other.intervals) &&
      sameBass
    );
  }

  /** The same chord on a transposed root. Accepts a spelled interval, an
   * interval name (`"P4"`), or a semitone count. */
  transpose(iv: IntervalLike): Chord {
    const step = asInterval(iv);
    return withBaseQuality(
      new Chord(
        this.root.transpose(step),
        this.intervals,
        this.quality,
        this.bass?.transpose(step)
      ),
      baseQualityOf(this)
    );
  }

  /** A new chord with these intervals, its quality re-read from them; one
   * that matches no quality keeps this chord's quality as its base. */
  private withIntervals(intervals: readonly Interval[]): Chord {
    const exact = exactQuality(intervals);
    const next = new Chord(this.root, intervals, exact, this.bass);
    return exact !== undefined
      ? next
      : withBaseQuality(next, this.quality ?? baseQualityOf(this));
  }

  private modified(mod: ChordModifier, method: string): Chord {
    try {
      return this.withIntervals(applyChordModifiers(this.intervals, [mod]));
    } catch (error) {
      throw new RangeError(`${method}(): ${(error as Error).message}`);
    }
  }

  /**
   * The chord without one of its tones, by degree: `omit(5)` drops the
   * fifth, `omit(9)` the ninth.
   * @throws {RangeError} when the chord has no tone on that degree.
   *
   * @example
   * ```ts
   * import { Chord } from "musictheoryjs";
   * Chord.from("Cmaj7").omit(5).toString(); // => "Cmaj7(no5)"
   * Chord.from("C").omit(7); // => throws "has no 7th to omit"
   * ```
   */
  omit(degree: number): Chord {
    return this.modified({ kind: "omit", degree }, "omit");
  }

  /**
   * The chord with a tone added: `add(9)`, `add("b13")`, `add("#11")`.
   * @throws {RangeError} when the chord already has that pitch.
   *
   * @example
   * ```ts
   * import { Chord } from "musictheoryjs";
   * Chord.from("C").add(9).toString(); // => "Cadd9"
   * Chord.from("Cm7").add(13).toString(); // => "Cm7(add13)"
   * ```
   */
  add(degree: string | number): Chord {
    const { degree: d, shift } = readDegree(degree, "add");
    return this.modified({ kind: "add", degree: d, shift }, "add");
  }

  /**
   * The chord with one degree raised or lowered, replacing the plain tone:
   * `alter("#5")`, `alter("b9")`.
   *
   * @example
   * ```ts
   * import { Chord } from "musictheoryjs";
   * Chord.from("C7").alter("#5").toString(); // => "Caug7"
   * Chord.from("C9").alter("b9").toString(); // => "C7b9"
   * ```
   */
  alter(degree: string): Chord {
    const { degree: d, shift } = readDegree(degree, "alter");
    if (shift === 0) {
      throw new RangeError(
        `alter() needs a raised or lowered degree such as "#5" or "b9", got "${degree}"`
      );
    }
    return this.modified({ kind: "alter", degree: d, shift }, "alter");
  }

  /**
   * The chord with its third replaced by a 4th (`sus(4)`, the default) or a
   * 2nd (`sus(2)`).
   *
   * @example
   * ```ts
   * import { Chord } from "musictheoryjs";
   * Chord.from("G7").sus().toString(); // => "G7sus4"
   * Chord.from("D").sus(2).toString(); // => "Dsus2"
   * ```
   */
  sus(degree: 2 | 4 = 4): Chord {
    if (degree !== 2 && degree !== 4) {
      throw new RangeError(`sus() takes 2 or 4, got ${String(degree)}`);
    }
    return this.modified({ kind: "sus", degree }, "sus");
  }

  /**
   * The same chord over a different bass (a slash chord), or back in root
   * position with `null`.
   *
   * @example
   * ```ts
   * import { Chord } from "musictheoryjs";
   * Chord.from("C").withBass("E").toString(); // => "C/E"
   * Chord.from("C").withBass("E").noteNames(); // => ["E3","C4","E4","G4"]
   * Chord.from("C/E").withBass(null).toString(); // => "C"
   * ```
   */
  withBass(bass: NoteInput | null): Chord {
    return withBaseQuality(
      new Chord(
        this.root,
        this.intervals,
        this.quality,
        bass === null ? undefined : bass
      ),
      baseQualityOf(this)
    );
  }

  /**
   * The chord symbol: the dictionary suffix when the tones match a quality
   * (`"Cmaj7"`); for a chord from a symbol, a building method, or
   * recognition, the quality it is built on with its changes
   * (`"Cmaj7(no5)"`, `"Cm7(add13)"`); and a slash bass when there is one
   * (`"C/E"`). A chord built from bare intervals that match no quality
   * prints as comma-joined note names.
   */
  toString(): string {
    const slash =
      this.bass === undefined
        ? ""
        : `/${this.bass.toString({ octave: false })}`;
    const root = this.root.toString({ octave: false });
    if (this.quality !== undefined) {
      return `${root}${CHORD_SUFFIXES[this.quality]}${slash}`;
    }
    // A chord from a symbol, a building method, or recognition knows the
    // quality its symbol is built on; one built from bare intervals prints
    // its notes.
    const base = baseQualityOf(this);
    if (base !== undefined) {
      return `${root}${describedSuffix(diffFromQuality(base, this.intervals))}${slash}`;
    }
    return this.noteNames().join(",");
  }

  /** Plain-data form: root notation, interval names, the canonical quality
   * when there is one, and the slash bass. Round-trips through
   * {@link Chord.fromJSON}. */
  toJSON(): {
    root: string;
    intervals: string[];
    quality?: ChordQuality;
    bass?: string;
  } {
    const data: {
      root: string;
      intervals: string[];
      quality?: ChordQuality;
      bass?: string;
    } = {
      root: this.root.toString(),
      intervals: this.intervals.map((iv) => intervalName(iv)),
    };
    if (this.quality !== undefined) data.quality = this.quality;
    if (this.bass !== undefined) data.bass = this.bass.toString();
    return data;
  }

  /** Rebuild a chord from its {@link toJSON} form (object or JSON string). */
  static fromJSON(json: string | ChordSpec): Chord {
    const spec: ChordSpec = typeof json === "string" ? JSON.parse(json) : json;
    return chordFromSpec(spec);
  }
}

/**
 * Functional shorthand for {@link Chord.from}.
 *
 * @example
 * ```ts
 * import { chord } from "musictheoryjs";
 * chord("F#m7").noteNames(); // => ["F#4","A4","C#5","E5"]
 * chord({ root: "C4", quality: "min" }).toString(); // => "Cm"
 * ```
 */
export function chord(input: ChordLike): Chord {
  return Chord.from(input);
}

/**
 * The tones of any {@link ChordLike}, correctly spelled.
 *
 * @example
 * ```ts
 * import { chordNotes } from "musictheoryjs";
 * chordNotes("Bb7").map(String); // => ["Bb4","D5","F5","Ab5"]
 * ```
 */
export function chordNotes(c: ChordLike): Note[] {
  return Chord.from(c).notes;
}

/**
 * The tone names of any {@link ChordLike}.
 *
 * @example
 * ```ts
 * import { chordNoteNames } from "musictheoryjs";
 * chordNoteNames({ root: "G4", quality: "dom7" }); // => ["G4","B4","D5","F5"]
 * ```
 */
export function chordNoteNames(c: ChordLike): string[] {
  return Chord.from(c).noteNames();
}

/**
 * Invert any {@link ChordLike} `times` times (default 1).
 *
 * @example
 * ```ts
 * import { invertChord } from "musictheoryjs";
 * invertChord("C").noteNames(); // => ["E4","G4","C5"]
 * invertChord("C", 2).noteNames(); // => ["G4","C5","E5"]
 * ```
 */
export function invertChord(c: ChordLike, times = 1): Chord {
  let result = Chord.from(c);
  for (let i = 0; i < times; i++) result = result.invert();
  return result;
}
