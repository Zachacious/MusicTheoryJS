/**
 * What a chord is doing in a key: diatonic, an applied (secondary) dominant
 * or leading-tone chord, a tritone substitute, the Neapolitan, an augmented
 * sixth, borrowed from a parallel mode, or simply chromatic — with a
 * figured Roman numeral and a one-line plain-language reason.
 */

import { Chord, type ChordLike } from "../chord/chord.js";
import { Key, type KeyLike } from "../key/key.js";
import { chordToRoman } from "../key/roman.js";
import type { Note } from "../note/note.js";
import { Scale } from "../scale/scale.js";

/** The kinds of job a chord can do in a key. */
export type ChordFunctionKind =
  | "diatonic"
  | "secondary-dominant"
  | "secondary-leading-tone"
  | "tritone-substitute"
  | "neapolitan"
  | "augmented-sixth"
  | "borrowed"
  | "chromatic";

/** The tonic/subdominant/dominant family of a chord. */
export type HarmonicRole = "tonic" | "subdominant" | "dominant";

/** What {@link chordFunction} reports. */
export interface ChordFunction {
  /** Figured Roman numeral: `"V65/V"`, `"N6"`, `"Ger+6"`, `"bVII"`. */
  readonly roman: string;
  readonly kind: ChordFunctionKind;
  /** The family the chord belongs to, when it has one. */
  readonly role?: HarmonicRole;
  /** For applied chords and tritone substitutes: the chord they point at,
   * as a Roman numeral (`"V"`, `"ii"`). */
  readonly target?: string;
  /** For borrowed chords: where they come from (`"the parallel minor"`,
   * `"Mixolydian"`). */
  readonly source?: string;
  /** One line saying why: `"bVII: borrowed from the parallel minor"`. */
  readonly explanation: string;
}

/** Options for {@link chordFunction}. */
export interface ChordFunctionOptions {
  /** The chord that follows. It confirms resolutions — an A♭7 that moves
   * to V is working as a German sixth, a D♭7 that moves to C as a tritone
   * substitute. */
  readonly next?: ChordLike | null;
}

const mod12 = (n: number): number => ((n % 12) + 12) % 12;

const ROLE_BY_DEGREE: Readonly<Record<number, HarmonicRole>> = {
  1: "tonic",
  2: "subdominant",
  3: "tonic",
  4: "subdominant",
  5: "dominant",
  6: "tonic",
  7: "dominant",
};

const AUG_SIXTH_NAMES: Readonly<Record<string, string>> = {
  it6: "It+6",
  fr6: "Fr+6",
  ger6: "Ger+6",
};

const AUG_SIXTH_LONG: Readonly<Record<string, string>> = {
  "It+6": "an Italian augmented sixth",
  "Fr+6": "a French augmented sixth",
  "Ger+6": "a German augmented sixth",
};

function pcMask(notes: readonly Note[]): number {
  let mask = 0;
  for (const n of notes) mask |= 1 << n.pitchClass;
  return mask;
}

function scaleMask(tonic: Note, name: string): number {
  return pcMask(Scale.from(tonic, name).notes);
}

/** The degree (1-7) of a root by letter in the key's scale. */
function degreeOf(key: Key, root: Note): number {
  return key.scale.notes.findIndex((n) => n.letter === root.letter) + 1;
}

/** The Roman numeral of a chord without its figures or quality marks —
 * `"V7"` → `"V"`, `"viiø7"` → `"vii"`. */
function bareNumeral(roman: string): string {
  const match = /^[b#]*[ivIV]+/.exec(roman);
  return match ? match[0] : roman;
}

/**
 * Inversion figures for a chord whose slash bass is one of its tones:
 * `""`/`"6"`/`"64"` for triads, `"7"`/`"65"`/`"43"`/`"42"` for sevenths.
 * Returns `null` for a bass outside the chord.
 */
function inversionIndex(chord: Chord): number | null {
  if (chord.bass === undefined) return 0;
  const pc = chord.bass.pitchClass;
  const tone = chord.intervals.find(
    (iv) => mod12(chord.root.pitchClass + iv.semitones) === pc
  );
  if (tone === undefined) return null;
  const cls = ((tone.steps % 7) + 7) % 7;
  return cls === 2 ? 1 : cls === 4 ? 2 : cls === 6 ? 3 : null;
}

/** Add figured-bass inversion figures to a root-position numeral. */
function figure(numeral: string, chord: Chord): string {
  const inversion = inversionIndex(chord);
  if (inversion === null) {
    return `${numeral}/${(chord.bass as Note).toString({ octave: false })}`;
  }
  if (inversion === 0) return numeral;
  // Seventh figures only for plain sevenths ("V7", "viiø7"), not "Imaj7".
  const seventh = /^[b#]*[ivIV]+[°ø+]?7$/.test(numeral);
  if (seventh) {
    const figures = ["7", "65", "43", "42"][inversion] as string;
    return numeral.replace(/7$/, figures);
  }
  if (/\d/.test(numeral)) {
    return `${numeral}/${(chord.bass as Note).toString({ octave: false })}`;
  }
  return `${numeral}${["", "6", "64"][inversion] as string}`;
}

/** The chromatic Roman numeral with figures, or the display label as a fallback. */
function readPlain(chord: Chord, key: Key): string {
  try {
    return chordToRoman(chord, key, { applied: false }).symbol;
  } catch {
    return figure(key.romanNumeral(chord.withBass(null)), chord);
  }
}

/**
 * A chord's Roman numeral in a key with figured-bass inversion figures:
 * `C/E` in C is `I6`, `G7/F` is `V42`. A slash bass from outside the chord
 * is written after a slash (`I/D`).
 *
 * @example
 * ```ts
 * import { figuredRoman } from "musictheoryjs";
 * figuredRoman("C/E", "C major"); // => "I6"
 * figuredRoman("C/G", "C major"); // => "I64"
 * figuredRoman("G7/F", "C major"); // => "V42"
 * figuredRoman("Bm7b5/D", "C major"); // => "viiø65"
 * figuredRoman("C/D", "C major"); // => "I/D"
 * ```
 */
export function figuredRoman(input: ChordLike, k: KeyLike): string {
  const chord = Chord.from(input);
  const key = Key.from(k);
  return readPlain(chord, key);
}

function isDominantShape(c: Chord): boolean {
  const pcs = new Set(c.intervals.map((iv) => mod12(iv.semitones)));
  return (
    pcs.has(4) && (pcs.has(10) || (pcs.has(7) && c.intervals.length === 3))
  );
}

function isLeadingToneShape(c: Chord): boolean {
  const pcs = new Set(c.intervals.map((iv) => mod12(iv.semitones)));
  return pcs.has(3) && pcs.has(6) && !pcs.has(7);
}

function isMajorTriad(c: Chord): boolean {
  const pcs = c.intervals
    .map((iv) => mod12(iv.semitones))
    .sort((a, b) => a - b);
  return pcs.length === 3 && pcs[0] === 0 && pcs[1] === 4 && pcs[2] === 7;
}

/** The diatonic chord on a degree, if its triad can be tonicised (not
 * diminished). */
function tonicisable(key: Key, relPc: number): string | null {
  const scale = key.scale.notes;
  const index = scale.findIndex(
    (n) => mod12(n.pitchClass - key.tonic.pitchClass) === relPc
  );
  if (index <= 0) return null;
  const triad = key.chord(index + 1);
  if (triad.isDiminished()) return null;
  return bareNumeral(key.romanNumeral(triad));
}

/**
 * What a chord does in a key, with a figured Roman numeral and a short
 * reason. In order of precedence:
 *
 * - augmented sixths (spelled as such, or a dominant seventh on ♭6 that
 *   moves to V);
 * - the Neapolitan (a major triad on ♭2);
 * - diatonic chords (in minor, any of natural, harmonic, or melodic);
 * - tritone substitutes (a dominant seventh a half step above where it
 *   resolves; on ♭2 when there is no next chord);
 * - applied dominants (`V7/V`) and leading-tone chords (`vii°7/V`) of any
 *   degree whose triad is not diminished;
 * - chords borrowed from the parallel key or a parallel mode;
 * - anything else is chromatic.
 *
 * @example
 * ```ts
 * import { chordFunction } from "musictheoryjs";
 * chordFunction("D7", "C major").roman; // => "V7/V"
 * chordFunction("Bb", "C major").explanation; // => "bVII: borrowed from the parallel minor"
 * chordFunction("Db/F", "C major").roman; // => "N6"
 * chordFunction("AbGer+6", "C major").kind; // => "augmented-sixth"
 * chordFunction("Ab7", "C major", { next: "G" }).roman; // => "Ger+6"
 * chordFunction("Db7", "C major", { next: "C" }).roman; // => "subV7"
 * chordFunction("F#dim7", "C major").roman; // => "vii°7/V"
 * chordFunction("G7", "C major").explanation; // => "V7: diatonic, dominant function"
 * ```
 */
export function chordFunction(
  input: ChordLike,
  k: KeyLike,
  options: ChordFunctionOptions = {}
): ChordFunction {
  const chord = Chord.from(input);
  const key = Key.from(k);
  const tonic = key.tonic;
  const rel = (n: Note): number => mod12(n.pitchClass - tonic.pitchClass);
  const rootRel = rel(chord.root);
  const tones = pcMask(chord.tones);
  const next =
    options.next === undefined || options.next === null
      ? null
      : Chord.from(options.next);
  const nextRel = next === null ? null : rel(next.root);
  const root = chord.withBass(null);
  // chordFunction answers for any chord. One the Roman numeral layer cannot
  // name (an interval stack matching no quality) falls back to the key's
  // display label, as it always did.
  const plain = readPlain(root, key);
  // The plain reading with its inversion or slash bass, as chordToRoman
  // writes it, so every label agrees with the Roman numeral layer.
  const figuredPlain =
    chord.bass === undefined || chord.bass === null
      ? plain
      : readPlain(chord, key);

  // Augmented sixths, spelled or implied by resolution to V.
  const spelledAug6 = chord.quality
    ? AUG_SIXTH_NAMES[chord.quality]
    : undefined;
  let aug6 = spelledAug6;
  if (
    aug6 === undefined &&
    rootRel === 8 &&
    nextRel === 7 &&
    isDominantShape(chord)
  ) {
    const pcs = new Set(chord.intervals.map((iv) => mod12(iv.semitones)));
    aug6 = pcs.has(6) ? "Fr+6" : pcs.has(7) ? "Ger+6" : "It+6";
  }
  if (aug6 !== undefined) {
    const respelled = spelledAug6 === undefined;
    // On the key's lowered sixth it leads to V; on another root it is
    // applied, leading to the dominant of that root's key ("Ger+6/V").
    const applied =
      !respelled && rootRel !== 8 ? chordToRoman(root, key) : null;
    const target = applied?.secondary ? `V/${applied.secondary.symbol}` : "V";
    return {
      roman: applied ? applied.symbol : aug6,
      kind: "augmented-sixth",
      role: "subdominant",
      target,
      explanation: `${applied ? applied.symbol : aug6}: ${AUG_SIXTH_LONG[aug6]}${applied?.secondary ? ` applied to ${applied.secondary.symbol}` : ""}${respelled ? ` (written as ${root.toString()})` : ""}; its b6 and #4 spread outward to ${target === "V" ? "the dominant" : target}`,
    };
  }

  // The Neapolitan.
  if (rootRel === 1 && isMajorTriad(chord)) {
    const roman = figure("N", chord);
    return {
      roman,
      kind: "neapolitan",
      role: "subdominant",
      explanation: `${roman}: the Neapolitan, a major chord on the lowered second degree`,
    };
  }

  // Diatonic.
  const diatonicScales =
    key.mode === "minor"
      ? ["minor", "harmonicMinor", "melodicMinor"]
      : ["major"];
  if (diatonicScales.some((name) => (tones & ~scaleMask(tonic, name)) === 0)) {
    const roman = figuredPlain;
    const role = ROLE_BY_DEGREE[degreeOf(key, chord.root)];
    return {
      roman,
      kind: "diatonic",
      ...(role && { role }),
      explanation: `${roman}: diatonic${role ? `, ${role} function` : ""}`,
    };
  }

  // Tritone substitutes: a dominant seventh that resolves down a half step.
  const hasSeventh = chord.intervals.some((iv) => mod12(iv.semitones) === 10);
  if (isDominantShape(chord) && hasSeventh) {
    const resolvesDown =
      nextRel !== null ? nextRel === mod12(rootRel - 1) : rootRel === 1;
    if (resolvesDown) {
      const targetRel = mod12(rootRel - 1);
      const target = targetRel === 0 ? "I" : tonicisable(key, targetRel);
      if (target !== null) {
        const roman = figure(
          target === "I" ? "subV7" : `subV7/${target}`,
          chord
        );
        return {
          roman,
          kind: "tritone-substitute",
          role: "dominant",
          target: target === "I" ? (key.mode === "minor" ? "i" : "I") : target,
          explanation: `${roman}: a tritone substitute, the dominant a tritone away, resolving down a half step`,
        };
      }
    }
  }

  // Applied dominants and leading-tone chords.
  // A major triad on the tonic is a secondary dominant only when it moves
  // to IV; otherwise it is the tonic borrowed from the parallel major (a
  // Picardy third). A dominant seventh on the tonic always points to IV.
  const tonicTriadUnconfirmed = rootRel === 0 && !hasSeventh && nextRel !== 5;
  if (isDominantShape(chord) && !tonicTriadUnconfirmed) {
    const target = tonicisable(key, mod12(rootRel + 5));
    if (target !== null) {
      const dominant = hasSeventh ? "V7" : "V";
      const roman = `${figure(dominant, chord)}/${target}`;
      const resolves = nextRel !== null && nextRel === mod12(rootRel + 5);
      return {
        roman,
        kind: "secondary-dominant",
        role: "dominant",
        target,
        explanation: `${roman}: a secondary dominant, the ${dominant} of ${target}${resolves ? ", resolving to it" : ""}`,
      };
    }
  }
  if (isLeadingToneShape(chord)) {
    const target = tonicisable(key, mod12(rootRel + 1));
    if (target !== null) {
      const pcs = new Set(chord.intervals.map((iv) => mod12(iv.semitones)));
      const mark = pcs.has(9) ? "°7" : pcs.has(10) ? "ø7" : "°";
      const roman = `${figure(`vii${mark}`, chord)}/${target}`;
      return {
        roman,
        kind: "secondary-leading-tone",
        role: "dominant",
        target,
        explanation: `${roman}: a secondary leading-tone chord, a half step below ${target}`,
      };
    }
  }

  // Borrowed from the parallel key or a parallel mode.
  const sources: readonly (readonly [string, string])[] =
    key.mode === "minor"
      ? [
          ["major", "the parallel major"],
          ["dorian", "Dorian"],
          ["phrygian", "Phrygian"],
        ]
      : [
          ["minor", "the parallel minor"],
          ["harmonicMinor", "the parallel minor"],
          ["mixolydian", "Mixolydian"],
          ["dorian", "Dorian"],
          ["phrygian", "Phrygian"],
          ["lydian", "Lydian"],
        ];
  for (const [name, source] of sources) {
    if ((tones & ~scaleMask(tonic, name)) === 0) {
      const roman = figuredPlain;
      const role = ROLE_BY_DEGREE[degreeOf(key, chord.root)];
      return {
        roman,
        kind: "borrowed",
        ...(role && { role }),
        source,
        explanation: `${roman}: borrowed from ${source}`,
      };
    }
  }

  const roman = figuredPlain;
  return {
    roman,
    kind: "chromatic",
    explanation: `${roman}: a chromatic chord outside the key and its parallel modes`,
  };
}
