/**
 * Chord tags: size, family, alteration, and commonness, read off each
 * quality's intervals on demand. Kept apart from the dictionary so that
 * importing `Chord` doesn't carry the derivation; it loads only with the
 * tag functions.
 */

import { type TagQuery, matchesTags } from "../collection/tags.js";
import type { Interval } from "../interval/interval.js";
import {
  CHORD_DEFINITIONS,
  type ChordDefinition,
  type ChordQuality,
  chordCommonness,
  chordDictionaryVersion,
} from "./templates.js";

/** The template's tone on a given chord degree (1, 3, 5, 7, 9, 11, 13; 6 is
 * read as 13 and 2 as 9 when there is no 7th to make them extensions). */
function degreeTone(
  intervals: readonly Interval[],
  simpleNumber: number
): Interval | undefined {
  return intervals.find((iv) => (iv.steps % 7) + 1 === simpleNumber);
}

/** Tags read off a template's intervals, plus the curated common/rare
 * flags. */
function deriveChordTags(
  name: string,
  intervals: readonly Interval[]
): string[] {
  const tags: string[] = [];
  const third = degreeTone(intervals, 3);
  const fifth = degreeTone(intervals, 5);
  const seventh = degreeTone(intervals, 7);
  const sixth = degreeTone(intervals, 6);
  const second = degreeTone(intervals, 2);
  const fourth = degreeTone(intervals, 4);
  const s = (iv: Interval | undefined) =>
    iv === undefined ? undefined : ((iv.semitones % 12) + 12) % 12;

  const augmentedSixth = sixth !== undefined && s(sixth) === 10;
  const nonTertian = augmentedSixth || name === "quartal" || name === "quintal";

  const hasExtension = intervals.some(
    (iv) => iv.steps > 6 && (iv.steps % 7) % 2 === 1
  );
  if (intervals.length === 2) tags.push("dyad");
  else if (seventh !== undefined) {
    tags.push(hasExtension ? "extended" : "seventh");
  } else if (!nonTertian) {
    tags.push(intervals.length === 3 ? "triad" : "added-tone");
  }

  if (nonTertian) tags.push("non-tertian");
  if (augmentedSixth) tags.push("augmented-sixth");
  if (name === "power") tags.push("power");
  if (name === "quartal") tags.push("quartal");
  if (name === "quintal") tags.push("quintal");
  if (name === "splitThird") tags.push("split-third", "blues");

  if (!nonTertian) {
    if (third === undefined) {
      if (fourth !== undefined || (second !== undefined && name !== "power")) {
        tags.push("suspended");
      }
    } else if (s(third) === 4) {
      if (s(fifth) === 8 && seventh === undefined) tags.push("augmented");
      else if (s(seventh) === 10) tags.push("dominant");
      else tags.push("major");
    } else if (s(third) === 3) {
      if (s(fifth) === 6 && s(seventh) === 10) tags.push("half-diminished");
      else if (s(fifth) === 6) tags.push("diminished");
      else tags.push("minor");
    }
    if (sixth !== undefined && seventh === undefined && s(sixth) === 9) {
      tags.push("sixth");
    }
    const alteredFifth =
      fifth !== undefined &&
      s(fifth) !== 7 &&
      !tags.includes("diminished") &&
      !tags.includes("half-diminished") &&
      !tags.includes("augmented");
    // A b6 over a 7th is a b13, written short.
    const alteredExtension = intervals.some(
      (iv) =>
        (iv.steps > 6 &&
          ((iv.steps % 7 === 1 && s(iv) !== 2) ||
            (iv.steps % 7 === 3 && s(iv) !== 5) ||
            (iv.steps % 7 === 5 && s(iv) !== 9))) ||
        (seventh !== undefined && iv.steps === 5 && s(iv) === 8)
    );
    if (alteredFifth || alteredExtension) tags.push("altered");
  }

  const common = chordCommonness(name);
  if (common === 0) tags.push("common");
  if (common === 2) tags.push("rare");
  return tags;
}

let cache = new Map<ChordDefinition, readonly string[]>();
let cacheVersion = -1;

/** A definition's derived tags, then any it was registered with. */
function tagsOf(def: ChordDefinition): readonly string[] {
  const version = chordDictionaryVersion();
  if (version !== cacheVersion) {
    cache = new Map();
    cacheVersion = version;
  }
  let tags = cache.get(def);
  if (tags === undefined) {
    tags = [
      ...new Set([
        ...deriveChordTags(def.name, def.intervals),
        ...(def.tags ?? []),
      ]),
    ];
    cache.set(def, tags);
  }
  return tags;
}

/**
 * The tags of a chord quality: its size (`dyad`, `triad`, `seventh`,
 * `extended`, `added-tone`), its family (`major`, `minor`, `dominant`,
 * `diminished`, `half-diminished`, `augmented`, `suspended`, `sixth`,
 * `power`), `altered` for raised or lowered fifths and extensions,
 * `non-tertian` (with `augmented-sixth`, `quartal`, `quintal`,
 * `split-third`), and `common` or `rare` for how often musicians meet it.
 *
 * @throws {RangeError} when the quality is not in the dictionary.
 *
 * @example
 * ```ts
 * import { chordTags } from "musictheoryjs";
 * chordTags("min7"); // => ["seventh", "minor", "common"]
 * chordTags("dom7s9").includes("altered"); // => true
 * chordTags("ger6").includes("augmented-sixth"); // => true
 * ```
 */
export function chordTags(quality: ChordQuality): readonly string[] {
  const def = CHORD_DEFINITIONS.find((d) => d.name === quality);
  if (!def) throw new RangeError(`unknown chord quality: "${quality}"`);
  return tagsOf(def);
}

/**
 * The chord qualities matching a tag query, in dictionary order: one tag, a
 * list that must all match, or `{ all, any, none }` (see `matchesTags`).
 *
 * @example
 * ```ts
 * import { chordTypesByTag } from "musictheoryjs";
 * chordTypesByTag("augmented-sixth"); // => ["it6", "fr6", "ger6"]
 * chordTypesByTag(["seventh", "minor"]).includes("min7"); // => true
 * chordTypesByTag("half-diminished"); // => ["min7b5", "min9b5"]
 * chordTypesByTag({ all: ["dominant", "seventh"], none: ["altered"] }); // => ["dom7", "dom7no5"]
 * ```
 */
export function chordTypesByTag(query: TagQuery): ChordQuality[] {
  return CHORD_DEFINITIONS.filter((def) => matchesTags(tagsOf(def), query)).map(
    (def) => def.name
  );
}

/**
 * Every tag used in the chord dictionary, sorted.
 *
 * @example
 * ```ts
 * import { allChordTags } from "musictheoryjs";
 * allChordTags().includes("suspended"); // => true
 * ```
 */
export function allChordTags(): string[] {
  return [...new Set(CHORD_DEFINITIONS.flatMap((def) => tagsOf(def)))].sort();
}
