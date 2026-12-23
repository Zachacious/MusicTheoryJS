/**
 * General MIDI instruments: the 128 program names and lookups between names
 * and 0-based program numbers, for program changes (see
 * {@link MidiProgramChange}). Drums are not programs in General MIDI; they
 * play on channel 9 and pick instruments by note number (see `GM_DRUMS`).
 */

import type { MidiProgramChange } from "./types.js";

/**
 * The 128 General MIDI program names, indexed by 0-based program number.
 *
 * @example
 * ```ts
 * import { GM_PROGRAM_NAMES } from "musictheoryjs";
 * GM_PROGRAM_NAMES.length; // => 128
 * GM_PROGRAM_NAMES[0]; // => "Acoustic Grand Piano"
 * GM_PROGRAM_NAMES[32]; // => "Acoustic Bass"
 * ```
 */
export const GM_PROGRAM_NAMES: readonly string[] = [
  // Piano
  "Acoustic Grand Piano",
  "Bright Acoustic Piano",
  "Electric Grand Piano",
  "Honky-tonk Piano",
  "Electric Piano 1",
  "Electric Piano 2",
  "Harpsichord",
  "Clavinet",
  // Chromatic percussion
  "Celesta",
  "Glockenspiel",
  "Music Box",
  "Vibraphone",
  "Marimba",
  "Xylophone",
  "Tubular Bells",
  "Dulcimer",
  // Organ
  "Drawbar Organ",
  "Percussive Organ",
  "Rock Organ",
  "Church Organ",
  "Reed Organ",
  "Accordion",
  "Harmonica",
  "Tango Accordion",
  // Guitar
  "Acoustic Guitar (nylon)",
  "Acoustic Guitar (steel)",
  "Electric Guitar (jazz)",
  "Electric Guitar (clean)",
  "Electric Guitar (muted)",
  "Overdriven Guitar",
  "Distortion Guitar",
  "Guitar Harmonics",
  // Bass
  "Acoustic Bass",
  "Electric Bass (finger)",
  "Electric Bass (pick)",
  "Fretless Bass",
  "Slap Bass 1",
  "Slap Bass 2",
  "Synth Bass 1",
  "Synth Bass 2",
  // Strings
  "Violin",
  "Viola",
  "Cello",
  "Contrabass",
  "Tremolo Strings",
  "Pizzicato Strings",
  "Orchestral Harp",
  "Timpani",
  // Ensemble
  "String Ensemble 1",
  "String Ensemble 2",
  "Synth Strings 1",
  "Synth Strings 2",
  "Choir Aahs",
  "Voice Oohs",
  "Synth Voice",
  "Orchestra Hit",
  // Brass
  "Trumpet",
  "Trombone",
  "Tuba",
  "Muted Trumpet",
  "French Horn",
  "Brass Section",
  "Synth Brass 1",
  "Synth Brass 2",
  // Reed
  "Soprano Sax",
  "Alto Sax",
  "Tenor Sax",
  "Baritone Sax",
  "Oboe",
  "English Horn",
  "Bassoon",
  "Clarinet",
  // Pipe
  "Piccolo",
  "Flute",
  "Recorder",
  "Pan Flute",
  "Blown Bottle",
  "Shakuhachi",
  "Whistle",
  "Ocarina",
  // Synth lead
  "Lead 1 (square)",
  "Lead 2 (sawtooth)",
  "Lead 3 (calliope)",
  "Lead 4 (chiff)",
  "Lead 5 (charang)",
  "Lead 6 (voice)",
  "Lead 7 (fifths)",
  "Lead 8 (bass + lead)",
  // Synth pad
  "Pad 1 (new age)",
  "Pad 2 (warm)",
  "Pad 3 (polysynth)",
  "Pad 4 (choir)",
  "Pad 5 (bowed)",
  "Pad 6 (metallic)",
  "Pad 7 (halo)",
  "Pad 8 (sweep)",
  // Synth effects
  "FX 1 (rain)",
  "FX 2 (soundtrack)",
  "FX 3 (crystal)",
  "FX 4 (atmosphere)",
  "FX 5 (brightness)",
  "FX 6 (goblins)",
  "FX 7 (echoes)",
  "FX 8 (sci-fi)",
  // Ethnic
  "Sitar",
  "Banjo",
  "Shamisen",
  "Koto",
  "Kalimba",
  "Bagpipe",
  "Fiddle",
  "Shanai",
  // Percussive
  "Tinkle Bell",
  "Agogo",
  "Steel Drums",
  "Woodblock",
  "Taiko Drum",
  "Melodic Tom",
  "Synth Drum",
  "Reverse Cymbal",
  // Sound effects
  "Guitar Fret Noise",
  "Breath Noise",
  "Seashore",
  "Bird Tweet",
  "Telephone Ring",
  "Helicopter",
  "Applause",
  "Gunshot",
];

/** A program name as a lookup key: lower case, with brackets, `+`, and
 * runs of spaces, hyphens, or underscores reduced to single hyphens. */
function programKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[()+]/g, " ")
    .trim()
    .replace(/[\s_-]+/g, "-");
}

/**
 * General MIDI program numbers (0-based) by kebab-case name:
 * `"acoustic-grand-piano"` = 0, `"acoustic-bass"` = 32,
 * `"electric-bass-finger"` = 33. {@link gmProgram} accepts these and the
 * names in {@link GM_PROGRAM_NAMES}, in any letter case.
 *
 * @example
 * ```ts
 * import { GM_PROGRAMS } from "musictheoryjs";
 * GM_PROGRAMS["acoustic-bass"]; // => 32
 * GM_PROGRAMS["acoustic-guitar-nylon"]; // => 24
 * GM_PROGRAMS["lead-8-bass-lead"]; // => 87
 * ```
 */
export const GM_PROGRAMS: Readonly<Record<string, number>> = Object.fromEntries(
  GM_PROGRAM_NAMES.map((name, i) => [programKey(name), i])
);

/** A program as a number (0–127) or a General MIDI name. */
export type ProgramLike = number | string;

/**
 * The 0-based General MIDI program number for a name or number. Names match
 * {@link GM_PROGRAM_NAMES} or {@link GM_PROGRAMS} ignoring letter case,
 * brackets, and the difference between spaces, hyphens, and underscores.
 * Numbers pass through after a range check.
 *
 * @example
 * ```ts
 * import { gmProgram } from "musictheoryjs";
 * gmProgram("acoustic bass"); // => 32
 * gmProgram("Electric Bass (finger)"); // => 33
 * gmProgram("string-ensemble-1"); // => 48
 * gmProgram(0); // => 0
 * gmProgram("kazoo"); // => throws "unknown General MIDI program"
 * gmProgram(128); // => throws "0–127"
 * ```
 */
export function gmProgram(program: ProgramLike): number {
  if (typeof program === "number") {
    if (!Number.isInteger(program) || program < 0 || program > 127) {
      throw new RangeError(`program must be an integer 0–127, got ${program}`);
    }
    return program;
  }
  if (typeof program !== "string") {
    throw new TypeError(
      `program must be a number or a General MIDI name, got ${typeof program}`
    );
  }
  const found = GM_PROGRAMS[programKey(program)];
  if (found === undefined) {
    throw new RangeError(
      `unknown General MIDI program "${program}"; use a GM_PROGRAM_NAMES name or a number 0–127`
    );
  }
  return found;
}

/**
 * The General MIDI name of a 0-based program number.
 *
 * @example
 * ```ts
 * import { gmProgramName } from "musictheoryjs";
 * gmProgramName(32); // => "Acoustic Bass"
 * gmProgramName(-1); // => throws "0–127"
 * ```
 */
export function gmProgramName(program: number): string {
  const name = Number.isInteger(program)
    ? GM_PROGRAM_NAMES[program]
    : undefined;
  if (name === undefined) {
    throw new RangeError(`program must be an integer 0–127, got ${program}`);
  }
  return name;
}

/**
 * The program in effect on a channel at a tick, from a track's program
 * changes: the last change at or before the tick, or `undefined` when none
 * has happened yet (players then default to program 0).
 *
 * @example
 * ```ts
 * import { programAt } from "musictheoryjs";
 * const programs = [
 *   { tick: 0, channel: 0, program: 0 },
 *   { tick: 960, channel: 0, program: 32 },
 *   { tick: 0, channel: 1, program: 40 },
 * ];
 * programAt(programs, 0, 480); // => 0
 * programAt(programs, 0, 960); // => 32
 * programAt(programs, 1, 0); // => 40
 * programAt(programs, 2, 0); // => undefined
 * ```
 */
export function programAt(
  programs: readonly MidiProgramChange[],
  channel: number,
  tick: number
): number | undefined {
  let best: MidiProgramChange | undefined;
  for (const p of programs) {
    if (p.channel !== channel || p.tick > tick) continue;
    if (best === undefined || p.tick >= best.tick) best = p;
  }
  return best?.program;
}
