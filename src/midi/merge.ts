/**
 * Combining MIDI files: each part of an arrangement converted on its own
 * (bass, drums, keys) becomes one track of a single multi-track file.
 */

import type { MidiFile } from "./types.js";

/**
 * Merge MIDI files into one format-1 file holding every track, in argument
 * order. All files must share a PPQ. File-wide data — tempo, tempo map, time
 * signature and its map, key signatures, markers — comes from the first file;
 * the rest contribute only their tracks. Give each part its own channel
 * (and program) before merging, since tracks that share a channel also
 * share its instrument and controllers.
 *
 * @example
 * ```ts
 * import { mergeMidi, sequenceToMidi, melody, drumPattern } from "musictheoryjs";
 * const bass = sequenceToMidi(melody(["C2", "G2"], "h"), { channel: 0, program: "acoustic bass", bpm: 100 });
 * const drums = sequenceToMidi(drumPattern({ kick: "x...x..." }), { channel: 9 });
 * const song = mergeMidi(bass, drums);
 * song.format; // => 1
 * song.tracks.length; // => 2
 * song.tracks[0]?.programs; // => [{ tick: 0, channel: 0, program: 32 }]
 * song.tempo; // => 600000
 * mergeMidi(); // => throws "at least one"
 * ```
 */
export function mergeMidi(...files: readonly MidiFile[]): MidiFile {
  const [first] = files;
  if (first === undefined) {
    throw new RangeError("mergeMidi needs at least one file");
  }
  for (const f of files) {
    if (f.ppq !== first.ppq) {
      throw new RangeError(
        `cannot merge MIDI files with different PPQ (${first.ppq} and ${f.ppq}); convert them at one PPQ`
      );
    }
  }
  return {
    ...first,
    format: 1,
    tracks: files.flatMap((f) => f.tracks),
  };
}
