/**
 * Describing an arbitrary set of chord tones in terms of the dictionary:
 * which quality it is closest to, which of that quality's tones are missing,
 * and which tones were added. This one comparison drives three things that
 * must agree with each other — printing a chord that matches no quality
 * exactly (`Cmaj7(no5)`), parsing symbols with modifiers, and ranking the
 * readings of a set of notes.
 *
 * Tones are compared by pitch class relative to the root, so a misspelled
 * input still finds its chord; a spelling that differs from the template
 * (an A6 where a dominant seventh has m7) costs a little, which is what lets
 * a correctly spelled German sixth win over the dominant seventh it sounds
 * like.
 */

import type { Interval } from "../interval/interval.js";
import {
  CHORD_DEFINITIONS,
  type ChordQuality,
  chordCommonness,
  chordDictionaryVersion,
} from "./templates.js";

const pcOf = (iv: Interval): number => ((iv.semitones % 12) + 12) % 12;
const stepClass = (iv: Interval): number => ((iv.steps % 7) + 7) % 7;

/** What recognition and printing know about one reading of a set of tones. */
export interface ChordDescription {
  /** The dictionary quality the description is built on. */
  readonly quality: ChordQuality;
  /** Tones of that quality the set lacks, in the quality's spelling. */
  readonly omitted: readonly Interval[];
  /** Tones the set has beyond the quality, in their own spelling. */
  readonly added: readonly Interval[];
  /** The tones actually present, the quality's spelling where it agrees. */
  readonly intervals: readonly Interval[];
  /** True when the bass is a tone outside the chord (a slash bass such as
   * the D of C/D) rather than one of its tones. */
  readonly bassOutside: boolean;
  /** How far the set is from the quality; 0 is an exact, common match. */
  readonly cost: number;
  /** The quality's position in the dictionary (ties go to the earlier). */
  readonly order: number;
}

/** Options for {@link describeChordTones}. */
export interface DescribeOptions {
  /** False when the tones came from bare numbers (MIDI) and carry no
   * spelling of their own; spelling differences then cost nothing. */
  readonly spelled?: boolean;
  /** Pitch class of the bass relative to the root, when it isn't the root. */
  readonly bassPc?: number;
}

/** Cost of each way a set can differ from a quality. */
const COST = {
  omitFifth: 0.4,
  omitNinth: 0.8,
  omitThird: 1.5,
  added: 1,
  addedSeventh: 2,
  respelled: 0.5,
  bassOutside: 1.1,
  commonness: [0, 0.3, 0.8] as const,
};

/** Readings further than this from every quality are not chords. */
const MAX_COST = 2.2;

/** One dictionary quality, preprocessed for comparison. */
interface TemplateInfo {
  readonly quality: ChordQuality;
  readonly mask: number;
  readonly byPc: ReadonlyMap<number, Interval>;
  /** Diatonic step class (0-6) of the tone on each pitch class, -1 if none. */
  readonly stepByPc: Int8Array;
  readonly hasSeventh: boolean;
  readonly hasUpperExtension: boolean;
  readonly hasFifth: boolean;
  readonly hasMajorThird: boolean;
  /** Tones that may be left out: the perfect fifth, the third, and a 9th
   * under an 11th or 13th. */
  readonly omittable: number;
  /** The third and fifth: never both left out. */
  readonly core: number;
  /** Cost of leaving out the tone on each pitch class. */
  readonly omitCost: Float64Array;
  /** Added tones this quality can't take (b9 and maj7 without a 7th). */
  readonly forbiddenExtra: number;
  readonly commonnessCost: number;
  readonly order: number;
}

let templateCache: readonly TemplateInfo[] = [];
let templateCacheVersion = -1;

function templates(): readonly TemplateInfo[] {
  const version = chordDictionaryVersion();
  if (version === templateCacheVersion) return templateCache;
  templateCache = CHORD_DEFINITIONS.map((def, order) => {
    const byPc = new Map<number, Interval>();
    const stepByPc = new Int8Array(12).fill(-1);
    let mask = 0;
    for (const iv of def.intervals) {
      const pc = pcOf(iv);
      mask |= 1 << pc;
      if (!byPc.has(pc)) {
        byPc.set(pc, iv);
        stepByPc[pc] = stepClass(iv);
      }
    }
    const hasSeventh = def.intervals.some((iv) => stepClass(iv) === 6);
    const hasUpperExtension = def.intervals.some(
      (iv) => iv.steps > 8 && stepClass(iv) !== 1
    );
    let omittable = 0;
    let core = 0;
    const omitCost = new Float64Array(12);
    for (const [pc, iv] of byPc) {
      const cls = stepClass(iv);
      if (cls === 4 && pc === 7) {
        omittable |= 1 << pc;
        omitCost[pc] = COST.omitFifth;
      } else if (cls === 2) {
        omittable |= 1 << pc;
        omitCost[pc] = COST.omitThird;
      } else if (cls === 1 && hasUpperExtension) {
        omittable |= 1 << pc;
        omitCost[pc] = COST.omitNinth;
      }
      if (cls === 2 || cls === 4) core |= 1 << pc;
    }
    return {
      quality: def.name,
      mask,
      byPc,
      stepByPc,
      hasSeventh,
      hasUpperExtension,
      hasFifth: def.intervals.some((iv) => stepClass(iv) === 4),
      hasMajorThird: def.intervals.some(
        (iv) => stepClass(iv) === 2 && pcOf(iv) === 4
      ),
      omittable,
      core,
      omitCost,
      forbiddenExtra: hasSeventh ? 0 : (1 << 1) | (1 << 11),
      commonnessCost: COST.commonness[chordCommonness(def.name)],
      order,
    };
  });
  templateCacheVersion = version;
  describeCache.clear();
  return templateCache;
}

function popcount(x: number): number {
  let n = x - ((x >> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >> 2) & 0x33333333);
  return (((n + (n >> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** The interval a bare pitch class most likely means above a root, given
 * the quality it is being added to. */
function defaultSpelling(pc: number, t: TemplateInfo): Interval {
  switch (pc) {
    case 1:
      return { steps: 8, semitones: 13 };
    case 2:
      return { steps: 8, semitones: 14 };
    case 3:
      return t.hasMajorThird
        ? { steps: 8, semitones: 15 }
        : { steps: 2, semitones: 3 };
    case 4:
      return { steps: 2, semitones: 4 };
    case 5:
      return { steps: 10, semitones: 17 };
    case 6:
      return t.hasFifth
        ? { steps: 10, semitones: 18 }
        : { steps: 4, semitones: 6 };
    case 7:
      return { steps: 4, semitones: 7 };
    case 8:
      return t.hasFifth
        ? { steps: 12, semitones: 20 }
        : { steps: 4, semitones: 8 };
    case 9:
      return t.hasSeventh
        ? { steps: 12, semitones: 21 }
        : { steps: 5, semitones: 9 };
    case 10:
      return { steps: 6, semitones: 10 };
    case 11:
      return { steps: 6, semitones: 11 };
    default:
      return { steps: 0, semitones: 0 };
  }
}

/** An added tone written as an extension where that is the convention: a
 * 2nd or 4th above the root is a 9th or 11th, a 6th is a 13th over a 7th. */
function asExtension(iv: Interval, t: TemplateInfo): Interval {
  const cls = stepClass(iv);
  if (iv.steps >= 7) return iv;
  if (cls === 1 || cls === 3 || (cls === 5 && t.hasSeventh)) {
    return { steps: iv.steps + 7, semitones: iv.semitones + 12 };
  }
  return iv;
}

/** Move `iv` into the octave `like` sits in, keeping its own spelling. */
function inOctaveOf(iv: Interval, like: Interval): Interval {
  const octaves = Math.floor(like.steps / 7) - Math.floor(iv.steps / 7);
  return {
    steps: iv.steps + 7 * octaves,
    semitones: iv.semitones + 12 * octaves,
  };
}

function byPitch(a: Interval, b: Interval): number {
  return a.semitones - b.semitones || a.steps - b.steps;
}

const describeCache = new Map<number, ChordDescription | null>();

/**
 * Describe tones above a root (the root itself included, as P1) by the
 * dictionary quality they come closest to. Returns `null` when no quality is
 * a sensible fit — when more than two tones would have to be added, a tone
 * other than the fifth, third, or a 9th under a 13th would have to be
 * missing, or only the root would be left of the quality.
 */
export function describeChordTones(
  tones: readonly Interval[],
  options: DescribeOptions = {}
): ChordDescription | null {
  const steps = new Int8Array(12).fill(-1);
  let mask = 0;
  for (const iv of tones) {
    const pc = pcOf(iv);
    if (mask & (1 << pc)) continue;
    mask |= 1 << pc;
    steps[pc] = stepClass(iv);
  }
  return describeMask(mask, steps, options.spelled ?? true, options.bassPc);
}

/**
 * {@link describeChordTones} on raw data: a pitch-class mask relative to the
 * root and the diatonic step class (0-6) of the tone on each present pitch
 * class. `steps` is only read during the call, so callers may reuse it.
 */
export function describeMask(
  mask: number,
  steps: Int8Array,
  spelled: boolean,
  bassPc: number | undefined
): ChordDescription | null {
  if ((mask & 1) === 0) return null;
  const list = templates();
  // A numeric key: mask (12 bits), spelled flag, bass (4 bits), and the
  // step class of every present tone (3 bits each) when spelling counts.
  let stepHash = 0;
  if (spelled) {
    for (let pc = 11; pc >= 0; pc--) {
      stepHash = stepHash * 8 + (steps[pc] === -1 ? 7 : (steps[pc] as number));
    }
  }
  const key =
    mask + (spelled ? 4096 : 0) + (bassPc ?? 15) * 8192 + stepHash * 131072;
  const cached = describeCache.get(key);
  if (cached !== undefined) return cached;

  const bassBit = bassPc === undefined ? 0 : 1 << bassPc;
  let best: TemplateInfo | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  let bestBassOutside = false;

  for (const t of list) {
    const present = mask & t.mask;
    if ((present & ~1) === 0) continue;
    const missing = t.mask & ~mask;
    if ((missing & ~t.omittable) !== 0) continue;
    let cost = t.commonnessCost;
    if (missing !== 0) {
      const lost = popcount(missing);
      if (lost > 2) continue;
      // Keep the chord's identity: never both the third and the fifth, and
      // something left out means at least three of the quality's tones stay.
      if (popcount(missing & t.core) > 1 || popcount(present) < 3) continue;
      for (let m = missing; m !== 0; m &= m - 1) {
        cost += t.omitCost[31 - Math.clz32(m & -m)] as number;
      }
    }
    let extra = mask & ~t.mask;
    let bassOutside = false;
    if ((extra & bassBit) !== 0) {
      bassOutside = true;
      extra &= ~bassBit;
      cost += COST.bassOutside;
    }
    if ((extra & t.forbiddenExtra) !== 0) continue;
    const added = popcount(extra);
    if (added > 2) continue;
    // A 7th belongs to the quality: reading one as an added tone over a
    // seventh-less chord is a last resort.
    cost +=
      added * COST.added +
      popcount(extra & 0xc00) * (COST.addedSeventh - COST.added);
    if (spelled) {
      for (let p = present; p !== 0; p &= p - 1) {
        const pc = 31 - Math.clz32(p & -p);
        if (steps[pc] !== t.stepByPc[pc]) cost += COST.respelled;
      }
    }
    if (cost > MAX_COST) continue;
    if (cost < bestCost - 1e-9) {
      best = t;
      bestCost = cost;
      bestBassOutside = bassOutside;
    }
  }

  let result: ChordDescription | null = null;
  if (best !== null) {
    const t = best;
    const presentList: Interval[] = [];
    const omitted: Interval[] = [];
    const givenAt = (pc: number): Interval | undefined =>
      mask & (1 << pc)
        ? { steps: steps[pc] as number, semitones: pc }
        : undefined;
    for (const [pc, iv] of t.byPc) {
      const g = givenAt(pc);
      if (g === undefined) {
        omitted.push(iv);
        continue;
      }
      presentList.push(
        spelled && stepClass(g) !== stepClass(iv) ? inOctaveOf(g, iv) : iv
      );
    }
    const added: Interval[] = [];
    for (let e = mask & ~t.mask; e !== 0; e &= e - 1) {
      const pc = 31 - Math.clz32(e & -e);
      if (bestBassOutside && pc === bassPc) continue;
      const g = givenAt(pc) as Interval;
      added.push(asExtension(spelled ? g : defaultSpelling(pc, t), t));
    }
    result = {
      quality: t.quality,
      omitted,
      added,
      intervals: [...presentList, ...added].sort(byPitch),
      bassOutside: bestBassOutside,
      cost: bestCost,
      order: t.order,
    };
  }
  describeCache.set(key, result);
  return result;
}
