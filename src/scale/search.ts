/**
 * Searching the scale dictionary by degree: which scales have a ♭3 and a
 * ♯4, and which degree a note is in every scale on a given tonic.
 *
 * Degrees are written the way musicians name them — an accidental and a
 * number measured against the major scale (`"b3"`, `"#4"`, `"5"`, `"b7"`) —
 * or as interval names (`"m3"`, `"A4"`). Matching is by pitch class by
 * default, so `"#4"` also finds scales that spell that note as a ♭5 (the
 * blues scale's d5). Pass `exact: true` to require the spelling as well.
 */

import type { TagQuery } from "../collection/tags.js";
import { matchesTags } from "../collection/tags.js";
import {
  type Interval,
  intervalBetween,
  makeInterval,
  transpose,
} from "../interval/interval.js";
import { tryParseInterval } from "../interval/parse.js";
import { mod } from "../math/index.js";
import { Note, type NoteInput, type NoteLike } from "../note/note.js";
import { STEP_SEMITONES } from "../pitch/spelled.js";
import { scaleTags } from "./tags.js";
import {
  type CanonicalScaleName,
  SCALE_DEFINITIONS,
  type ScaleTemplate,
} from "./templates.js";

/** A scale degree: `"b3"`, `"#4"`, `"5"`, an interval name, or an interval. */
export type DegreeLike = string | Interval;

const DEGREE_PATTERN = /^([#b♯♭]*)(\d+)$/u;

/**
 * Read a scale degree as the simple interval it names above the tonic:
 * the number picks the letter, measured on the major scale, and each `#` or
 * `b` raises or lowers it a semitone. Numbers past 7 reduce to the octave
 * (`"9"` is a major second, `"#11"` an augmented fourth). Interval names
 * (`"m3"`) and intervals are accepted as they are.
 * @throws {SyntaxError} when the input is neither a degree nor an interval
 *   name.
 *
 * @example
 * ```ts
 * import { parseScaleDegree, intervalName } from "musictheoryjs";
 * intervalName(parseScaleDegree("b3")); // => "m3"
 * intervalName(parseScaleDegree("#4")); // => "A4"
 * intervalName(parseScaleDegree("5")); // => "P5"
 * intervalName(parseScaleDegree("b9")); // => "m2"
 * intervalName(parseScaleDegree("A4")); // => "A4"
 * parseScaleDegree("x"); // => throws "invalid scale degree"
 * ```
 */
export function parseScaleDegree(input: DegreeLike): Interval {
  if (typeof input !== "string") return input;
  const trimmed = input.trim();
  const m = DEGREE_PATTERN.exec(trimmed);
  if (m !== null) {
    const [, prefix = "", numberRaw = ""] = m;
    const number = Number(numberRaw);
    const sharps = /[#♯]/u.test(prefix);
    const flats = /[b♭]/u.test(prefix);
    if (number >= 1 && !(sharps && flats)) {
      const steps = mod(number - 1, 7);
      const alteration = sharps ? prefix.length : -prefix.length;
      return makeInterval(
        steps,
        (STEP_SEMITONES[steps] as number) + alteration
      );
    }
  }
  const named = tryParseInterval(trimmed);
  if (named !== null) return named;
  throw new SyntaxError(
    `invalid scale degree: "${input}" (expected forms like "b3", "#4", "5", or an interval name like "m3")`
  );
}

/** Does the template hold this degree (by pitch class, or spelled too)? */
function holds(
  template: ScaleTemplate,
  degree: Interval,
  exact: boolean
): boolean {
  const pc = mod(degree.semitones, 12);
  const step = mod(degree.steps, 7);
  return template.some(
    (iv) =>
      mod(iv.semitones, 12) === pc && (!exact || mod(iv.steps, 7) === step)
  );
}

/** Options shared by the degree searches. */
export interface DegreeSearchOptions {
  /** Require the spelling to match, not just the pitch class. Default
   * `false`. */
  readonly exact?: boolean;
  /** Only search scales matching this tag query. */
  readonly tags?: TagQuery;
}

/**
 * The canonical names of every scale template containing all the given
 * degrees (and none of the `without` degrees), in dictionary order. Degrees
 * are relative to the tonic — see {@link parseScaleDegree} — and match by
 * pitch class unless `exact` is set, so `"#4"` finds the blues scale's ♭5
 * too.
 *
 * @example
 * ```ts
 * import { scalesWithDegrees } from "musictheoryjs";
 * scalesWithDegrees(["b3", "#4"], { tags: "diatonic" }); // => ["locrian"]
 * scalesWithDegrees(["b3", "#4"], { tags: "diatonic", exact: true }); // => []
 * scalesWithDegrees(["b3", "#4", "7"], { tags: "heptatonic" }); // => ["lydians2","lydianDiminished","hungarianMinor","todiRaga"]
 * scalesWithDegrees(["b3", "#4", "7"], { tags: "heptatonic", exact: true }); // => ["lydianDiminished","hungarianMinor","todiRaga"]
 * scalesWithDegrees(["3", "#4"], { tags: "diatonic" }); // => ["lydian"]
 * scalesWithDegrees(["b3", "6"], { tags: "diatonic" }); // => ["dorian"]
 * scalesWithDegrees(["b3", "#4"]).includes("minorBlues"); // => true
 * scalesWithDegrees(["b3", "#4"], { exact: true }).includes("minorBlues"); // => false
 * scalesWithDegrees(["b7"], { without: ["3", "b3"], tags: "pentatonic" }); // => ["egyptian","insen","iwato"]
 * ```
 */
export function scalesWithDegrees(
  degrees: readonly DegreeLike[],
  options: DegreeSearchOptions & {
    /** Degrees the scale must not contain. */
    readonly without?: readonly DegreeLike[];
  } = {}
): CanonicalScaleName[] {
  const exact = options.exact ?? false;
  const required = degrees.map(parseScaleDegree);
  const excluded = (options.without ?? []).map(parseScaleDegree);
  return SCALE_DEFINITIONS.filter(
    (def) =>
      (options.tags === undefined ||
        matchesTags(scaleTags(def.name), options.tags)) &&
      required.every((d) => holds(def.intervals, d, exact)) &&
      !excluded.some((d) => holds(def.intervals, d, exact))
  ).map((def) => def.name);
}

/** A note's place in one scale template — see {@link noteDegreeInScales}. */
export interface ScaleDegreeMatch {
  /** Canonical template name. */
  readonly name: CanonicalScaleName;
  /** 1-based degree of the note in that scale. */
  readonly degree: number;
  /** The scale's interval from the tonic to that degree. */
  readonly interval: Interval;
  /** The note as that scale spells it, in the tonic's octave. */
  readonly note: Note;
}

/**
 * The note's degree in every scale template that contains it on the given
 * tonic, in dictionary order. Matches by pitch class unless `exact` is set,
 * so E♭ over C is degree 3 of C minor and also degree 2 of C lydian ♯2
 * (spelled D♯ there); each match reports the scale's own spelling.
 *
 * @example
 * ```ts
 * import { noteDegreeInScales } from "musictheoryjs";
 * const hits = noteDegreeInScales("Eb", "C", { tags: "diatonic" });
 * hits.map((h) => `${h.name}:${h.degree}`); // => ["dorian:3","phrygian:3","minor:3","locrian:3"]
 * const sharp = noteDegreeInScales("Eb", "C").find((h) => h.name === "lydians2");
 * sharp?.degree; // => 2
 * sharp?.note.toString(); // => "D#4"
 * noteDegreeInScales("Eb", "C", { exact: true }).some((h) => h.name === "lydians2"); // => false
 * ```
 */
export function noteDegreeInScales(
  note: NoteInput,
  tonic: NoteInput,
  options: DegreeSearchOptions = {}
): ScaleDegreeMatch[] {
  const exact = options.exact ?? false;
  const root = Note.from(tonic);
  const target = intervalBetween(root, Note.from(note));
  const pc = mod(target.semitones, 12);
  const step = mod(target.steps, 7);
  const out: ScaleDegreeMatch[] = [];
  for (const def of SCALE_DEFINITIONS) {
    if (
      options.tags !== undefined &&
      !matchesTags(scaleTags(def.name), options.tags)
    ) {
      continue;
    }
    const index = def.intervals.findIndex(
      (iv) =>
        mod(iv.semitones, 12) === pc && (!exact || mod(iv.steps, 7) === step)
    );
    if (index === -1) continue;
    const interval = def.intervals[index] as Interval;
    out.push({
      name: def.name,
      degree: index + 1,
      interval,
      note: Note.of(transpose(root, interval)),
    });
  }
  return out;
}
