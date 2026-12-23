/**
 * Scale tags: the size, third, and symmetry tags every template earns from
 * its intervals, plus the family and tradition tags assigned by hand. Kept
 * apart from the dictionary so that importing `Scale` doesn't carry the
 * tag tables; they load only with the tag functions.
 */

import { type TagQuery, matchesTags } from "../collection/tags.js";
import { pcsetMask } from "../pitch/pcset.js";
import {
  type BuiltinCanonicalScaleName,
  type CanonicalScaleName,
  SCALE_DEFINITIONS,
  type ScaleDefinition,
  type ScaleName,
  type ScaleTag,
  type ScaleTemplate,
  scaleDictionaryVersion,
} from "./templates.js";

/** Hand-assigned tags per built-in scale; size, third, and symmetry tags
 * are derived from the intervals and added on top. */
const HAND_TAGS: Readonly<
  Record<BuiltinCanonicalScaleName, readonly ScaleTag[]>
> = {
  major: ["diatonic"],
  dorian: ["diatonic"],
  phrygian: ["diatonic"],
  lydian: ["diatonic"],
  mixolydian: ["diatonic"],
  minor: ["diatonic"],
  locrian: ["diatonic"],
  harmonicMinor: ["harmonic-minor"],
  melodicMinor: ["melodic-minor", "jazz"],
  harmonicMajor: ["harmonic-major"],
  dorianb2: ["melodic-minor", "jazz"],
  lydianAugmented: ["melodic-minor", "jazz"],
  lydianDominant: ["melodic-minor", "jazz"],
  mixolydianb6: ["melodic-minor", "jazz"],
  halfDiminished: ["melodic-minor", "jazz"],
  altered: ["melodic-minor", "jazz", "altered"],
  locrian6: ["harmonic-minor"],
  majorAugmented: ["harmonic-minor"],
  romanian: ["harmonic-minor", "eastern-european"],
  lydians2: ["harmonic-minor"],
  lydianDiminished: ["harmonic-major"],
  ultralocrian: ["harmonic-minor", "altered"],
  phrygianDominant: ["harmonic-minor", "jazz", "spanish", "middle-eastern"],
  majorPentatonic: ["chinese"],
  minorPentatonic: ["chinese"],
  ionianPentatonic: [],
  mixolydianPentatonic: ["indian"],
  neapolitanMajorPentatonic: [],
  chinese: ["chinese"],
  lydianAugmentedPentatonic: [],
  lydianDominantPentatonic: [],
  locrianPentatonic: [],
  minorSixPentatonic: [],
  minorMaj7Pentatonic: [],
  flatSixPentatonic: [],
  superLocrianPentatonic: ["altered"],
  wholeTonePentatonic: [],
  scriabin: [],
  egyptian: ["chinese"],
  yo: ["japanese", "chinese"],
  hirajoshi: ["japanese"],
  insen: ["japanese"],
  iwato: ["japanese"],
  kumoi: ["japanese"],
  kumoijoshi: ["japanese"],
  vietnamese: ["vietnamese"],
  malkosRaga: ["indian", "chinese"],
  pelog: ["indonesian"],
  minorBlues: ["blues"],
  majorBlues: ["blues", "major"],
  compositeBlues: ["blues"],
  wholeTone: ["messiaen", "jazz"],
  augmented: ["jazz"],
  prometheus: [],
  prometheusNeapolitan: [],
  minorHexatonic: [],
  piongio: [],
  sixToneSymmetric: [],
  mystery: [],
  messiaen5: ["messiaen"],
  enigmatic: [],
  doubleHarmonic: ["double-harmonic", "middle-eastern"],
  doubleHarmonicLydian: [],
  hungarianMinor: ["double-harmonic", "eastern-european"],
  hungarianMajor: ["eastern-european"],
  neapolitanMinor: [],
  neapolitanMajor: [],
  persian: ["middle-eastern"],
  arabian: ["middle-eastern"],
  oriental: ["double-harmonic"],
  flamenco: ["spanish"],
  todiRaga: ["indian"],
  lydianMinor: [],
  leadingWholeTone: [],
  augmentedHeptatonic: [],
  diminished: ["jazz"],
  dominantDiminished: ["messiaen", "jazz"],
  bebopDominant: ["bebop", "jazz"],
  bebopMajor: ["bebop", "jazz"],
  bebopMinor: ["bebop", "jazz", "minor"],
  bebopHarmonicMinor: ["bebop", "jazz"],
  bebopLocrian: ["bebop", "jazz"],
  minorSixDiminished: ["bebop", "jazz"],
  ichikosucho: ["japanese"],
  spanishHeptatonic: ["spanish"],
  kafiRaga: ["indian"],
  purviRaga: ["indian"],
  messiaen3: ["messiaen"],
  messiaen4: ["messiaen"],
  messiaen6: ["messiaen"],
  messiaen7: ["messiaen"],
  chromatic: [],
};

const SIZE_TAGS: Readonly<Record<number, ScaleTag>> = {
  3: "tritonic",
  4: "tetratonic",
  5: "pentatonic",
  6: "hexatonic",
  7: "heptatonic",
  8: "octatonic",
  9: "nonatonic",
  10: "decatonic",
  11: "hendecatonic",
  12: "dodecatonic",
};

/** The tags a template earns from its intervals alone. */
function derivedTags(intervals: ScaleTemplate): ScaleTag[] {
  const tags: ScaleTag[] = [];
  const mask = pcsetMask(intervals.map((iv) => iv.semitones));
  const count = new Set(intervals.map((iv) => ((iv.semitones % 12) + 12) % 12))
    .size;
  const size = SIZE_TAGS[count];
  if (size !== undefined) tags.push(size);
  // Past eight notes a scale holds nearly every third, so the tag would say
  // nothing about its character.
  if (count <= 8) {
    const third = (semis: number) =>
      intervals.some((iv) => iv.steps === 2 && iv.semitones === semis);
    const hasMajor = third(4);
    const hasMinor = third(3);
    if (hasMajor && !hasMinor) tags.push("major");
    if (hasMinor && !hasMajor) tags.push("minor");
  }
  for (let shift = 1; shift < 12; shift++) {
    const rotated = ((mask << shift) | (mask >>> (12 - shift))) & 0xfff;
    if (rotated === mask) {
      tags.push("symmetric");
      break;
    }
  }
  return tags;
}

/** Derived tags first, then hand tags not already present. */
function combineTags(
  intervals: ScaleTemplate,
  extra: readonly string[]
): ScaleTag[] {
  const tags = derivedTags(intervals);
  for (const tag of extra) if (!tags.includes(tag)) tags.push(tag);
  return tags;
}

let cache = new Map<ScaleDefinition, readonly ScaleTag[]>();
let cacheVersion = -1;

/** A definition's tags: derived and hand tags, then any it was registered
 * with. */
function tagsOf(def: ScaleDefinition): readonly ScaleTag[] {
  const version = scaleDictionaryVersion();
  if (version !== cacheVersion) {
    cache = new Map();
    cacheVersion = version;
  }
  let tags = cache.get(def);
  if (tags === undefined) {
    const hand =
      (HAND_TAGS as Readonly<Record<string, readonly ScaleTag[]>>)[def.name] ??
      [];
    tags = combineTags(def.intervals, [...hand, ...(def.tags ?? [])]);
    cache.set(def, tags);
  }
  return tags;
}

/** The definition for a canonical name or alias, or `undefined`. */
function definitionOf(name: string): ScaleDefinition | undefined {
  return SCALE_DEFINITIONS.find(
    (def) => def.name === name || def.aliases.includes(name)
  );
}

/**
 * The tags of a scale template, by canonical name or alias — see
 * {@link ScaleTag} for the vocabulary.
 * @throws {RangeError} when the name is not in the dictionary.
 *
 * @example
 * ```ts
 * import { scaleTags } from "musictheoryjs";
 * scaleTags("major"); // => ["heptatonic", "major", "diatonic"]
 * scaleTags("hirajoshi"); // => ["pentatonic", "minor", "japanese"]
 * scaleTags("wholeTone"); // => ["hexatonic", "major", "symmetric", "messiaen", "jazz"]
 * scaleTags("gong"); // => ["pentatonic", "major", "chinese"]
 * scaleTags("nope"); // => throws "unknown scale template"
 * ```
 */
export function scaleTags(name: ScaleName): readonly ScaleTag[] {
  const def = definitionOf(name);
  if (def === undefined) {
    throw new RangeError(`unknown scale template: "${name}"`);
  }
  return tagsOf(def);
}

/**
 * The canonical names of every scale template matching a tag query, in
 * dictionary order. A query is one tag, a list of tags that must all
 * match, or `{ all, any, none }`. Scales registered with
 * {@link addScaleType} are included.
 *
 * @example
 * ```ts
 * import { scaleTypesByTag } from "musictheoryjs";
 * scaleTypesByTag("bebop"); // => ["bebopDominant","bebopMajor","bebopMinor","bebopHarmonicMinor","bebopLocrian","minorSixDiminished"]
 * scaleTypesByTag(["japanese", "minor"]); // => ["hirajoshi","kumoi"]
 * scaleTypesByTag({ all: ["chinese"], none: ["minor"] }); // => ["majorPentatonic","chinese","egyptian","yo"]
 * scaleTypesByTag("symmetric").includes("diminished"); // => true
 * ```
 */
export function scaleTypesByTag(query: TagQuery): CanonicalScaleName[] {
  return SCALE_DEFINITIONS.filter((def) => matchesTags(tagsOf(def), query)).map(
    (def) => def.name
  );
}

/**
 * Every tag used in the scale dictionary, sorted — runtime additions
 * included.
 *
 * @example
 * ```ts
 * import { allScaleTags } from "musictheoryjs";
 * allScaleTags().includes("pentatonic"); // => true
 * allScaleTags().includes("chinese"); // => true
 * ```
 */
export function allScaleTags(): ScaleTag[] {
  const seen = new Set<string>();
  for (const def of SCALE_DEFINITIONS) for (const t of tagsOf(def)) seen.add(t);
  return [...seen].sort();
}
