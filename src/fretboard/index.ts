/**
 * The fretboard module: fretted instruments and tunings, the note at any
 * string and fret, tab fingering for melodies and chords, chord shapes for
 * chord diagrams, capo suggestions, and plain-text tab.
 *
 * @example
 * ```ts
 * import { chordShapes, formatChordShape, renderTab, tabFingering } from "musictheoryjs/fretboard";
 * chordShapes("Am").map(formatChordShape)[0]; // => "x02210"
 * renderTab(tabFingering(["A3", "C4", "E4"])).split("\n").length; // => 6
 * ```
 *
 * @module
 */

export {
  FRETTED_TUNINGS,
  type FretPosition,
  type FrettedInstrument,
  type FrettedLike,
  type FrettedPreset,
  type FrettedSpec,
  type FrettedTuning,
  type StringPitchInput,
  fretNote,
  fretPositions,
  fretted,
  openStrings,
} from "./instrument.js";
export {
  type TabEvent,
  type TabFingeringOptions,
  type TabNoteInput,
  type Tablature,
  tabFingering,
} from "./fingering.js";
export {
  type Barre,
  type ChordShape,
  type ChordShapeOptions,
  chordShapes,
  formatChordShape,
} from "./shapes.js";
export {
  type CapoChord,
  type CapoOptions,
  type CapoSuggestion,
  suggestCapo,
} from "./capo.js";
export { type RenderTabOptions, renderTab } from "./tab.js";
export { type TabPartOptions, tabPart } from "./part.js";
