/**
 * Chord modifiers: the parts of a symbol after the quality that change its
 * tones — `no5`, `add9`, `b9`, `#11`, `sus4`, `(maj7)` — read from text and
 * applied to a list of intervals. Shared by the symbol parser and by the
 * `Chord` methods (`omit`, `add`, `alter`, `sus`).
 */

import type { Interval } from "../interval/interval.js";
import { STEP_SEMITONES } from "../pitch/spelled.js";

/** One change to a chord's tones. */
export type ChordModifier =
  | { readonly kind: "omit"; readonly degree: number }
  | { readonly kind: "add"; readonly degree: number; readonly shift: number }
  | { readonly kind: "alter"; readonly degree: number; readonly shift: number }
  | { readonly kind: "sus"; readonly degree: 2 | 4 }
  | { readonly kind: "major"; readonly degree: number };

const stepClass = (iv: Interval): number => ((iv.steps % 7) + 7) % 7;

const ORDINAL: Readonly<Record<number, string>> = {
  1: "root",
  2: "2nd",
  3: "3rd",
  4: "4th",
  5: "5th",
  6: "6th",
  7: "7th",
  9: "9th",
  11: "11th",
  13: "13th",
};

/** The interval of a degree (1-13) with an accidental shift. A bare 7 is
 * the minor seventh, as in chord symbols. */
export function degreeInterval(degree: number, shift = 0): Interval {
  const index = (degree - 1) % 7;
  const major =
    (STEP_SEMITONES[index] as number) + 12 * Math.floor((degree - 1) / 7);
  const base = index === 6 ? major - 1 : major;
  return { steps: degree - 1, semitones: base + shift };
}

function accidentalShift(text: string): number {
  let shift = 0;
  for (const ch of text) {
    if (ch === "#" || ch === "♯" || ch === "+") shift++;
    else if (ch === "b" || ch === "♭" || ch === "-") shift--;
  }
  return shift;
}

const OMIT = /^(?:no|omit)\s*(root|\d+)/i;
const ADD = /^add\s*([#b♯♭+-]?)(\d+)/i;
const SUS = /^sus\s*([24])?/i;
const MAJOR = /^(?:maj|Maj|ma|M|Δ|\^)(7|9|11|13)/;
const ALTER = /^([#b♯♭+-])(\d+)/;
const BARE = /^(\d+)/;

const OMITTABLE = new Set([1, 3, 5, 7, 9, 11, 13]);
const ADDABLE = new Set([2, 4, 6, 7, 9, 11, 13]);
const ALTERABLE = new Set([2, 4, 5, 6, 9, 11, 13]);

/** Read one modifier at the start of `text`: the modifier (or `null` for
 * one that parsed but names an impossible degree, which fails the whole
 * symbol) and how many characters it took. */
function readModifier(
  text: string,
  inParentheses: boolean
): { readonly mod: ChordModifier | null; readonly length: number } | null {
  const omit = OMIT.exec(text);
  if (omit) {
    const degree = omit[1]?.toLowerCase() === "root" ? 1 : Number(omit[1]);
    if (!OMITTABLE.has(degree)) return null;
    return { mod: { kind: "omit", degree }, length: omit[0].length };
  }
  const add = ADD.exec(text);
  if (add) {
    const degree = Number(add[2]);
    if (!ADDABLE.has(degree)) return null;
    return {
      mod: { kind: "add", degree, shift: accidentalShift(add[1] ?? "") },
      length: add[0].length,
    };
  }
  const sus = SUS.exec(text);
  if (sus) {
    return {
      mod: { kind: "sus", degree: sus[1] === "2" ? 2 : 4 },
      length: sus[0].length,
    };
  }
  const major = MAJOR.exec(text);
  if (major) {
    return {
      mod: { kind: "major", degree: Number(major[1]) },
      length: major[0].length,
    };
  }
  const alter = ALTER.exec(text);
  if (alter) {
    const degree = Number(alter[2]);
    if (!ALTERABLE.has(degree)) return null;
    return {
      mod: { kind: "alter", degree, shift: accidentalShift(alter[1] ?? "") },
      length: alter[0].length,
    };
  }
  const bare = inParentheses ? BARE.exec(text) : null;
  if (bare) {
    const degree = Number(bare[1]);
    if (!ADDABLE.has(degree)) return null;
    return { mod: { kind: "add", degree, shift: 0 }, length: bare[0].length };
  }
  return null;
}

/**
 * Read a run of modifiers (`"no5"`, `"(b9,#11)"`, `"add13"`, `"sus2"`), or
 * `null` when the text is not one. Commas, spaces, and parentheses separate
 * modifiers; a bare number is only read as an added tone inside
 * parentheses (`"C7(13)"`).
 */
export function parseChordModifiers(text: string): ChordModifier[] | null {
  const mods: ChordModifier[] = [];
  let rest = text;
  let depth = 0;
  while (rest.length > 0) {
    const ch = rest[0] as string;
    if (ch === "(") {
      depth++;
      rest = rest.slice(1);
      continue;
    }
    if (ch === ")") {
      if (depth === 0) return null;
      depth--;
      rest = rest.slice(1);
      continue;
    }
    if (ch === "," || ch === " " || ch === "/") {
      // A slash inside modifiers only separates them ("6/9" is handled as a
      // quality suffix before modifiers are read).
      if (ch === "/" && depth === 0) return null;
      rest = rest.slice(1);
      continue;
    }
    const read = readModifier(rest, depth > 0);
    if (read === null) return null;
    if (read.mod !== null) mods.push(read.mod);
    rest = rest.slice(read.length);
  }
  return depth === 0 && mods.length > 0 ? mods : null;
}

function byPitch(a: Interval, b: Interval): number {
  return a.semitones - b.semitones || a.steps - b.steps;
}

/** Remove every tone on a degree (any octave); the removed count. */
function removeDegree(list: Interval[], degree: number): number {
  const cls = (degree - 1) % 7;
  let removed = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    if (stepClass(list[i] as Interval) === cls) {
      list.splice(i, 1);
      removed++;
    }
  }
  return removed;
}

function addTone(list: Interval[], iv: Interval, label: string): void {
  const pc = ((iv.semitones % 12) + 12) % 12;
  if (list.some((t) => ((t.semitones % 12) + 12) % 12 === pc)) {
    throw new RangeError(`the chord already contains the ${label}`);
  }
  list.push(iv);
}

/**
 * Apply modifiers to a chord's intervals and return the new, sorted list.
 * @throws {RangeError} when a modifier cannot apply — omitting a tone the
 *   chord lacks, or adding one it already has.
 */
export function applyChordModifiers(
  intervals: readonly Interval[],
  mods: readonly ChordModifier[]
): Interval[] {
  const list = [...intervals];
  for (const mod of mods) {
    switch (mod.kind) {
      case "omit": {
        if (removeDegree(list, mod.degree) === 0) {
          throw new RangeError(
            `the chord has no ${ORDINAL[mod.degree] ?? mod.degree} to omit`
          );
        }
        break;
      }
      case "add": {
        const iv = degreeInterval(mod.degree, mod.shift);
        addTone(list, iv, `tone ${mod.degree}`);
        break;
      }
      case "alter": {
        removeDegree(list, mod.degree);
        const iv = degreeInterval(mod.degree, mod.shift);
        addTone(list, iv, `tone ${mod.degree}`);
        break;
      }
      case "sus": {
        removeDegree(list, 3);
        const iv = degreeInterval(mod.degree);
        removeDegree(list, mod.degree);
        list.push(iv);
        break;
      }
      case "major": {
        removeDegree(list, 7);
        list.push({ steps: 6, semitones: 11 });
        for (const extension of [9, 11, 13]) {
          if (extension > mod.degree) break;
          if (extension === 11 && mod.degree === 13) continue;
          const iv = degreeInterval(extension);
          if (
            !list.some(
              (t) =>
                ((t.semitones % 12) + 12) % 12 ===
                ((iv.semitones % 12) + 12) % 12
            )
          ) {
            list.push(iv);
          }
        }
        break;
      }
    }
  }
  return list.sort(byPitch);
}
