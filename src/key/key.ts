/**
 * `Key` — a tonic and a mode (major or natural minor), with the harmony that
 * follows from it: a key signature, diatonic chords, and Roman-numeral analysis.
 *
 * Because keys are built on the correctly-spelled {@link Scale}, everything
 * downstream spells correctly too — G major's signature is one sharp (F#), and
 * the ii chord in C major is `Dm`, not `Ebbm`.
 */

import { Chord, type ChordLike } from "../chord/chord.js";
import type { ChordQuality } from "../chord/templates.js";
import {
  type Interval,
  interval,
  intervalBetween,
  transpose,
} from "../interval/interval.js";
import { type IntervalLike, asInterval } from "../interval/parse.js";
import { mod } from "../math/index.js";
import { Note, type NoteInput, type NoteLike } from "../note/note.js";
import { tryParseNote } from "../pitch/parse.js";
import { chroma } from "../pitch/spelled.js";
import { scaleChord } from "../scale/harmony.js";
import { Scale } from "../scale/scale.js";

export type Mode = "major" | "minor";

/** The three classical minor-scale variants. */
export type MinorVariant = "natural" | "harmonic" | "melodic";

/** Harmonic function of a scale degree: tonic, subdominant, dominant, or none. */
export type HarmonicFunction = "T" | "SD" | "D" | "";

/** Per-degree harmonic-function tables, following the common convention. */
const FUNCTION_TABLES: Readonly<
  Record<"major" | MinorVariant, readonly HarmonicFunction[]>
> = {
  major: ["T", "SD", "T", "SD", "D", "T", "D"],
  natural: ["T", "SD", "T", "SD", "D", "SD", "SD"],
  harmonic: ["T", "SD", "T", "SD", "D", "SD", "D"],
  melodic: ["T", "SD", "T", "SD", "D", "", ""],
};

/** Scale template for each minor variant. */
const VARIANT_TEMPLATES: Readonly<Record<MinorVariant, string>> = {
  natural: "minor",
  harmonic: "harmonicMinor",
  melodic: "melodicMinor",
};

/** A key described as plain data. `mode` defaults to major. */
export interface KeySpec {
  readonly tonic: NoteInput;
  readonly mode?: Mode;
}

/** Anything the ergonomic layer accepts as a key: a {@link Key}, a string
 * like `"C major"`, `"f# minor"`, or `"Eb"` (major), or a {@link KeySpec}. */
export type KeyLike = Key | string | KeySpec;

function keyFromString(input: string): Key {
  const parts = input.trim().split(/\s+/);
  const [tonicRaw = "", modeRaw] = parts;
  const tonic = tryParseNote(tonicRaw);
  const mode =
    modeRaw === undefined || modeRaw === "major"
      ? "major"
      : modeRaw === "minor"
        ? "minor"
        : null;
  if (!tonic || mode === null || parts.length > 2) {
    throw new SyntaxError(
      `invalid key: "${input}" (expected "<tonic>", "<tonic> major", or "<tonic> minor")`
    );
  }
  return new Key(Note.of(tonic), mode);
}

/** The accidentals that make up a key signature. */
export interface KeySignature {
  /** Net accidental count: positive = sharps, negative = flats, 0 = none. */
  readonly count: number;
  /** The altered notes, in scale order. */
  readonly accidentals: ReadonlyArray<{ letter: string; alteration: number }>;
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"] as const;

/**
 * How each pitch class relative to the tonic is spelled: the harmonic
 * chromatic scale of the key. Diatonic degrees come out exactly as the scale
 * spells them, in both modes. Chromatic degrees follow the standard
 * convention — in major: ♭2, ♭3, ♯4, ♭6, ♭7; in minor the same intervals
 * read as ♭2, raised 3rd, ♯4, raised 6th, raised 7th.
 */
const HARMONIC_CHROMATIC: readonly Interval[] = [
  interval(1, "P"),
  interval(2, "m"),
  interval(2, "M"),
  interval(3, "m"),
  interval(3, "M"),
  interval(4, "P"),
  interval(4, "A"),
  interval(5, "P"),
  interval(6, "m"),
  interval(6, "M"),
  interval(7, "m"),
  interval(7, "M"),
];

/**
 * The suffix a quality contributes to a Roman numeral. The numeral's *case*
 * (major vs minor) is derived separately from the chord's actual triad, so
 * qualities not listed here still get the right case.
 */
const AUG6_NAMES: Readonly<Record<string, string>> = {
  it6: "It+6",
  fr6: "Fr+6",
  ger6: "Ger+6",
};

function romanSuffix(quality: ChordQuality | undefined): string {
  switch (quality) {
    case "dim":
      return "°";
    case "aug":
      return "+";
    case "dom7":
    case "min7":
      return "7";
    case "maj7":
    case "minMaj7":
      return "maj7";
    case "dim7":
      return "°7";
    case "min7b5":
      return "ø7";
    case "aug7":
      return "7#5";
    // Never a bare "6": that is the first-inversion figure, so "iv6" would
    // read as Fm/Ab. Matches chordToRoman ("IVadd6", "ivm6").
    case "maj6":
      return "add6";
    case "min6":
      return "m6";
    case "dom9":
    case "min9":
      return "9";
    case "maj9":
      return "maj9";
    case "add9":
      return "add9";
    case "sus2":
      return "sus2";
    case "sus4":
      return "sus4";
    default:
      return "";
  }
}

export class Key {
  readonly tonic: Note;
  readonly mode: Mode;
  readonly scale: Scale;

  constructor(tonic: NoteInput, mode: Mode = "major") {
    this.tonic = Note.from(tonic);
    this.mode = mode;
    this.scale = Scale.from(this.tonic, mode);
  }

  static major(tonic: NoteInput): Key {
    return new Key(tonic, "major");
  }

  static minor(tonic: NoteInput): Key {
    return new Key(tonic, "minor");
  }

  /** Build a key from any {@link KeyLike}: an existing key, a string like
   * `"C major"` / `"F#"` (major implied), or a `{tonic, mode}` object. */
  static from(input: KeyLike): Key {
    if (input instanceof Key) return input;
    if (typeof input === "string") return keyFromString(input);
    return new Key(input.tonic, input.mode ?? "major");
  }

  /** The seven diatonic notes, correctly spelled. */
  get notes(): Note[] {
    return this.scale.notes;
  }

  /** The key signature derived from the scale's accidentals. */
  get signature(): KeySignature {
    const accidentals = this.scale.notes
      .filter((n) => n.alteration !== 0)
      .map((n) => ({ letter: n.letter, alteration: n.alteration }));
    const count = accidentals.reduce((sum, a) => sum + a.alteration, 0);
    return { count, accidentals };
  }

  /** The note at a (1-based) scale degree. */
  degree(n: number): Note {
    return this.scale.degree(n);
  }

  /**
   * Respell a note the way this key would write it, preserving the sounding
   * pitch. Diatonic notes take their scale spelling (F# stays F# in G major,
   * never Gb); chromatic notes follow the key's harmonic chromatic scale
   * (in C major, G# respells to Ab; in A minor, the leading tone stays G#).
   */
  respell(note: NoteInput): Note {
    const n = Note.from(note);
    const relativePc = mod(n.pitchClass - this.tonic.pitchClass, 12);
    const spelled = transpose(
      this.tonic,
      HARMONIC_CHROMATIC[relativePc] as Interval
    );
    // Same pitch class, so the chroma difference is a whole octave count.
    const octaveShift = (chroma(n) - chroma(spelled)) / 12;
    return Note.of({
      step: spelled.step,
      alteration: spelled.alteration,
      octave: spelled.octave + octaveShift,
    });
  }

  /**
   * The scale a minor variant names, rooted on this key's tonic: natural,
   * harmonic, or melodic minor.
   * @throws {RangeError} for major keys — variants apply to minor keys only.
   */
  variantScale(variant: MinorVariant): Scale {
    if (this.mode !== "minor") {
      throw new RangeError(
        `minor-scale variant "${variant}" applies only to minor keys, not ${this.toString()}`
      );
    }
    return Scale.from(this.tonic, VARIANT_TEMPLATES[variant] as "minor");
  }

  /** The scale for an optional variant: the key's own scale when omitted. */
  private scaleFor(variant?: MinorVariant): Scale {
    if (variant === undefined) return this.scale;
    return this.variantScale(variant);
  }

  /**
   * The diatonic chord rooted on scale degree `n` (1-based), built by stacking
   * thirds from within the key. Pass `seventh: true` for a four-note seventh
   * chord. In minor keys, `variant` harmonizes the harmonic or melodic minor
   * scale instead of the natural minor.
   */
  chord(
    n: number,
    options: { seventh?: boolean; variant?: MinorVariant } = {}
  ): Chord {
    return scaleChord(
      this.scaleFor(options.variant),
      n,
      options.seventh === undefined ? {} : { seventh: options.seventh }
    );
  }

  /**
   * The harmonic function of scale degree `n`: `"T"` (tonic), `"SD"`
   * (subdominant), `"D"` (dominant), or `""` where the convention assigns
   * none. Minor keys default to the natural-minor table; pass `variant` for
   * the harmonic or melodic reading.
   */
  harmonicFunction(
    n: number,
    options: { variant?: MinorVariant } = {}
  ): HarmonicFunction {
    if (options.variant !== undefined && this.mode !== "minor") {
      throw new RangeError(
        `minor-scale variant "${options.variant}" applies only to minor keys, not ${this.toString()}`
      );
    }
    const table =
      this.mode === "major"
        ? FUNCTION_TABLES.major
        : FUNCTION_TABLES[options.variant ?? "natural"];
    return table[mod(n - 1, 7)] as HarmonicFunction;
  }

  /**
   * The secondary dominant of scale degree `n` — the V7 of that degree's
   * chord (`V7/V` in C major is `D7`). `null` when the degree's triad is
   * neither major nor minor (nothing to tonicize) or when the dominant is
   * already diatonic (V7 of the tonic is just the key's own V7).
   */
  secondaryDominant(n: number): Chord | null {
    const target = this.chord(n);
    // Only true major/minor triads are tonicized (isMinor() alone would let
    // diminished triads through — they contain a minor third too).
    if (target.quality !== "maj" && target.quality !== "min") return null;
    const domRoot = target.root.transpose(interval(5, "P"));
    for (let degree = 1; degree <= this.scale.size; degree++) {
      const diatonic = this.chord(degree, { seventh: true });
      if (
        diatonic.quality === "dom7" &&
        diatonic.root.step === domRoot.step &&
        diatonic.root.alteration === domRoot.alteration
      ) {
        return null;
      }
    }
    return Chord.of(domRoot, "dom7");
  }

  /**
   * The "related ii" of degree `n`'s secondary dominant — the supertonic
   * that pairs with it in a ii–V of the tonicized degree: `m7` when the
   * target chord is major, `m7b5` when it is minor. `null` whenever
   * {@link Key.secondaryDominant} is.
   */
  relatedTwo(n: number): Chord | null {
    if (this.secondaryDominant(n) === null) return null;
    const target = this.chord(n);
    const root = target.root.transpose(interval(2, "M"));
    return Chord.of(root, target.quality === "maj" ? "min7" : "min7b5");
  }

  /**
   * The tritone substitute for the dominant of degree `n`: the dominant
   * seventh a diminished fifth above that dominant's root (sharing its
   * tritone). Unlike {@link Key.secondaryDominant}, this is defined even
   * where the plain dominant is diatonic — the substitute never is — so
   * `tritoneSubstitute(1)` in C major is `Db7`. `null` only when the
   * degree's triad is neither major nor minor.
   */
  tritoneSubstitute(n: number): Chord | null {
    const target = this.chord(n);
    if (target.quality !== "maj" && target.quality !== "min") return null;
    const spelled = target.root
      .transpose(interval(5, "P"))
      .transpose(interval(5, "d"));
    // The literal d5 spelling turns absurd in flat keys (Abb7 in Gb major);
    // charts write the enharmonic simple root (G7), so respell when the
    // construction needs a double accidental.
    const subRoot =
      Math.abs(spelled.alteration) >= 2 ? spelled.enharmonic("flat") : spelled;
    return Chord.of(subRoot, "dom7");
  }

  /** The Roman numeral for a chord in this key (e.g. `"ii"`, `"V7"`, `"bVII"`). */
  romanNumeral(input: ChordLike): string {
    const chord = Chord.from(input);
    const root = chord.root;
    const idx = this.scale.notes.findIndex((n) => n.letter === root.letter);
    if (idx === -1) {
      throw new Error(
        `chord root ${root.toString()} has no diatonic letter in ${this.toString()}`
      );
    }
    const scaleAlt = (this.scale.notes[idx] as Note).alteration;
    const diff = root.alteration - scaleAlt;
    const prefix =
      diff > 0 ? "#".repeat(diff) : diff < 0 ? "b".repeat(-diff) : "";

    // Case comes from the chord's actual triad: minor/diminished chords are
    // lowercase, major/augmented uppercase. This works even for qualities
    // (min6, min9, …) or an undefined quality (from an inversion) that a fixed
    // quality→case table would miss.
    const minorish = chord.isMinor() || chord.isDiminished();
    const base = ROMAN[idx] as string;
    const numeral = minorish ? base.toLowerCase() : base;
    // Augmented sixths go by name: plain on the lowered sixth, where they
    // belong, and after their degree elsewhere (never as "bVI", which is the
    // major chord).
    const aug6 = AUG6_NAMES[chord.quality ?? ""];
    if (aug6 !== undefined) {
      const flatSix = this.tonic.transpose(interval(6, "m"));
      const onFlatSix =
        flatSix.letter === root.letter &&
        flatSix.alteration === root.alteration;
      return onFlatSix ? aug6 : `${prefix}${numeral}(${aug6})`;
    }
    return `${prefix}${numeral}${romanSuffix(chord.quality)}`;
  }

  /** The chord denoted by a Roman numeral in this key (e.g. `chordFromRoman("V7")`). */
  chordFromRoman(roman: string): Chord {
    const parsed = parseRoman(roman);
    let root = this.scale.degree(parsed.degree);
    if (parsed.alteration !== 0) {
      root = root.sharpen(parsed.alteration);
    }
    return Chord.of(root, parsed.quality);
  }

  /**
   * Parse a Roman-numeral progression (space/dash/comma separated) into chords,
   * e.g. `progression("I V vi IV")` or `"ii7-V7-Imaj7"`.
   */
  progression(input: string): Chord[] {
    return input
      .split(/[\s,|-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0)
      .map((t) => this.chordFromRoman(t));
  }

  /** The relative key (same signature, other mode). */
  relative(): Key {
    if (this.mode === "major") {
      return new Key(this.scale.degree(6), "minor");
    }
    return new Key(this.scale.degree(3), "major");
  }

  /** The parallel key (same tonic, other mode). */
  parallel(): Key {
    return new Key(this.tonic, this.mode === "major" ? "minor" : "major");
  }

  /** The same key on a transposed tonic. Accepts a spelled interval, an
   * interval name (`"P4"`), or a semitone count. */
  transpose(iv: IntervalLike): Key {
    return new Key(this.tonic.transpose(asInterval(iv)), this.mode);
  }

  toString(): string {
    return `${this.tonic.toString({ octave: false })} ${this.mode}`;
  }

  /** Plain-data form: tonic notation and mode. Round-trips through
   * {@link Key.fromJSON}. */
  toJSON(): { tonic: string; mode: Mode } {
    return { tonic: this.tonic.toString(), mode: this.mode };
  }

  /** Rebuild a key from its {@link toJSON} form (object or JSON string). */
  static fromJSON(json: string | KeySpec): Key {
    const spec: KeySpec = typeof json === "string" ? JSON.parse(json) : json;
    return new Key(spec.tonic, spec.mode ?? "major");
  }
}

/**
 * Functional shorthand for {@link Key.from}.
 *
 * @example
 * ```ts
 * import { key } from "musictheoryjs";
 * key("Eb").signature.count; // => -3
 * key("f# minor").toString(); // => "F# minor"
 * ```
 */
export function key(input: KeyLike): Key {
  return Key.from(input);
}

/**
 * The diatonic chord on degree `n` of any {@link KeyLike} —
 * see {@link Key.chord}.
 *
 * @example
 * ```ts
 * import { keyChord } from "musictheoryjs";
 * keyChord("C major", 5, { seventh: true }).toString(); // => "G7"
 * ```
 */
export function keyChord(
  k: KeyLike,
  n: number,
  options: { seventh?: boolean; variant?: MinorVariant } = {}
): Chord {
  return Key.from(k).chord(n, options);
}

/**
 * All seven diatonic chords of a key, in degree order. Pass `seventh: true`
 * for seventh chords; in minor keys, `variant` harmonizes the harmonic or
 * melodic minor scale.
 *
 * @example
 * ```ts
 * import { diatonicChords } from "musictheoryjs";
 * diatonicChords("C major").map(String); // => ["C","Dm","Em","F","G","Am","Bdim"]
 * diatonicChords("A minor")[4].toString(); // => "Em"
 * diatonicChords("A minor", { variant: "harmonic" })[4].toString(); // => "E"
 * ```
 */
export function diatonicChords(
  k: KeyLike,
  options: { seventh?: boolean; variant?: MinorVariant } = {}
): Chord[] {
  const theKey = Key.from(k);
  return Array.from({ length: theKey.scale.size }, (_, i) =>
    theKey.chord(i + 1, options)
  );
}

/**
 * The key signature of any {@link KeyLike}.
 *
 * @example
 * ```ts
 * import { keySignatureOf } from "musictheoryjs";
 * keySignatureOf("D major").count; // => 2
 * ```
 */
export function keySignatureOf(k: KeyLike): KeySignature {
  return Key.from(k).signature;
}

/**
 * The Roman numeral of a chord in any {@link KeyLike} —
 * see {@link Key.romanNumeral}.
 *
 * @example
 * ```ts
 * import { keyRomanNumeral } from "musictheoryjs";
 * keyRomanNumeral("C major", "G7"); // => "V7"
 * keyRomanNumeral("C major", "Dm"); // => "ii"
 * ```
 */
export function keyRomanNumeral(k: KeyLike, chord: ChordLike): string {
  return Key.from(k).romanNumeral(chord);
}

/**
 * The chord a Roman numeral denotes in any {@link KeyLike}.
 *
 * @example
 * ```ts
 * import { keyChordFromRoman } from "musictheoryjs";
 * keyChordFromRoman("C major", "vi").toString(); // => "Am"
 * ```
 */
export function keyChordFromRoman(k: KeyLike, roman: string): Chord {
  return Key.from(k).chordFromRoman(roman);
}

/**
 * Parse a Roman-numeral progression in any {@link KeyLike} —
 * see {@link Key.progression}.
 *
 * @example
 * ```ts
 * import { keyProgression } from "musictheoryjs";
 * keyProgression("C major", "I V vi IV").map(String); // => ["C","G","Am","F"]
 * ```
 */
export function keyProgression(k: KeyLike, input: string): Chord[] {
  return Key.from(k).progression(input);
}

/**
 * The harmonic function (`"T"`, `"SD"`, `"D"`, or `""`) of every scale degree
 * of a key, in degree order — see {@link Key.harmonicFunction}.
 *
 * @example
 * ```ts
 * import { harmonicFunctions } from "musictheoryjs";
 * harmonicFunctions("C major"); // => ["T","SD","T","SD","D","T","D"]
 * harmonicFunctions("A minor"); // => ["T","SD","T","SD","D","SD","SD"]
 * harmonicFunctions("A minor", { variant: "harmonic" }); // => ["T","SD","T","SD","D","SD","D"]
 * ```
 */
export function harmonicFunctions(
  k: KeyLike,
  options: { variant?: MinorVariant } = {}
): HarmonicFunction[] {
  const theKey = Key.from(k);
  return Array.from({ length: 7 }, (_, i) =>
    theKey.harmonicFunction(i + 1, options)
  );
}

/**
 * The secondary dominant of every degree of a key (`null` where there is
 * none) — see {@link Key.secondaryDominant}.
 *
 * @example
 * ```ts
 * import { secondaryDominants } from "musictheoryjs";
 * secondaryDominants("C major").map((c) => (c ? c.toString() : null)); // => [null,"A7","B7","C7","D7","E7",null]
 * secondaryDominants("A minor")[3]?.toString(); // => "A7"
 * ```
 */
export function secondaryDominants(k: KeyLike): (Chord | null)[] {
  const theKey = Key.from(k);
  return Array.from({ length: theKey.scale.size }, (_, i) =>
    theKey.secondaryDominant(i + 1)
  );
}

/**
 * Respell a note (or several) the way a key would write it, preserving the
 * sounding pitch — see {@link Key.respell}. The plain enharmonic simplifier
 * on `Note` only knows "prefer sharps" or "prefer flats"; this uses the key's
 * scale for diatonic notes and its harmonic chromatic scale for the rest.
 *
 * @example
 * ```ts
 * import { respellInKey } from "musictheoryjs";
 * respellInKey("Gb4", "G major").toString(); // => "F#4"
 * respellInKey("G#4", "C major").toString(); // => "Ab4"
 * respellInKey("G#4", "A minor").toString(); // => "G#4"
 * respellInKey("D#4", "c minor").toString(); // => "Eb4"
 * respellInKey("A#3", "F major").toString(); // => "Bb3"
 * ```
 */
export function respellInKey(note: NoteInput, k: KeyLike): Note {
  return Key.from(k).respell(note);
}

/**
 * The relative key of any {@link KeyLike}.
 *
 * @example
 * ```ts
 * import { relativeKey } from "musictheoryjs";
 * relativeKey("C major").toString(); // => "A minor"
 * ```
 */
export function relativeKey(k: KeyLike): Key {
  return Key.from(k).relative();
}

/**
 * The parallel key of any {@link KeyLike}.
 *
 * @example
 * ```ts
 * import { parallelKey } from "musictheoryjs";
 * parallelKey("C major").toString(); // => "C minor"
 * ```
 */
export function parallelKey(k: KeyLike): Key {
  return Key.from(k).parallel();
}

/** A Roman numeral broken into its scale degree, accidental, and chord quality. */
export interface ParsedRoman {
  /** 1-based scale degree (I = 1 … VII = 7). */
  degree: number;
  /** Accidental applied to the degree: positive = sharps, negative = flats. */
  alteration: number;
  /** The chord quality implied by the numeral's case and suffix. */
  quality: ChordQuality;
}

/** Parse a Roman numeral into a scale degree, accidental, and chord quality. */
export function parseRoman(roman: string): ParsedRoman {
  const match = /^([#b♯♭]*)([ivxIVX]+)(.*)$/.exec(roman.trim());
  if (!match) {
    throw new SyntaxError(`invalid Roman numeral: "${roman}"`);
  }
  const [, accidentals = "", numeralRaw = "", suffixRaw = ""] = match;

  const alteration = [...accidentals].reduce(
    (sum, ch) => sum + (ch === "#" || ch === "♯" ? 1 : -1),
    0
  );

  const degree = ROMAN.indexOf(
    numeralRaw.toUpperCase() as (typeof ROMAN)[number]
  );
  if (degree === -1) {
    throw new SyntaxError(`invalid Roman numeral: "${roman}"`);
  }
  const upper = numeralRaw === numeralRaw.toUpperCase();
  const suffix = suffixRaw.trim();

  return {
    degree: degree + 1,
    alteration,
    quality: romanQuality(upper, suffix),
  };
}

/** Determine chord quality from a Roman numeral's case and suffix. */
function romanQuality(upper: boolean, suffix: string): ChordQuality {
  if (suffix.includes("°7") || suffix === "o7") return "dim7";
  if (suffix.includes("ø")) return "min7b5";
  if (suffix.startsWith("°") || suffix === "o") return "dim";
  if (
    suffix.includes("maj7") ||
    suffix.includes("M7") ||
    suffix.includes("Δ")
  ) {
    return upper ? "maj7" : "minMaj7";
  }
  if (suffix.includes("+") || suffix.includes("#5")) {
    return suffix.includes("7") ? "aug7" : "aug";
  }
  if (suffix.includes("7")) return upper ? "dom7" : "min7";
  return upper ? "maj" : "min";
}
