/**
 * The chord module: the {@link Chord} value object, chord templates, and
 * chord-symbol parsing.
 */

export * from "./templates.js";
export * from "./tags.js";
export * from "./parse.js";
export * from "./chord.js";
export * from "./analysis.js";
export {
  type ChordComparison,
  type ChordReading,
  type DetectChordsOptions,
  type KeyContext,
  type WeightedChordOptions,
  type WeightedChordReading,
  compareChord,
  detectChords,
  detectChordsFromWeights,
} from "./recognize.js";
export * from "./simplify.js";
export * from "./names.js";
export * from "./dictionary.js";
export * from "./voicing.js";
export * from "./leading.js";
export * from "./transform.js";
