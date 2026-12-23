/**
 * The dictionary quality a chord's symbol is built on, for chords whose
 * tones match no quality exactly (`Dmaj7no5` is built on `maj7`). Recorded
 * by the parser, the building methods, and recognition, so `toString` can
 * print `Dmaj7(no5)` without loading the recognition engine. Internal: not
 * exported from the package.
 */

import type { ChordQuality } from "./templates.js";

const BASES = new WeakMap<object, ChordQuality>();

/** Remember that `chord`'s symbol is built on `quality`; returns `chord`. */
export function withBaseQuality<T extends object>(
  chord: T,
  quality: ChordQuality | undefined
): T {
  if (quality !== undefined) BASES.set(chord, quality);
  return chord;
}

/** The quality `chord`'s symbol is built on, if one was recorded. */
export function baseQualityOf(chord: object): ChordQuality | undefined {
  return BASES.get(chord);
}
