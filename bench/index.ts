/**
 * Benchmark suite (dev-only): run with `bun run bench`.
 *
 * Tracks the hot paths so perf work in later phases (memoization, bitmask
 * pitch-class sets) has a before/after. Numbers are machine-relative; compare
 * runs on the same machine, not across machines.
 */

import { Bench } from "tinybench";
import { chordFunction } from "../src/analysis/function.js";
import { analyzeHarmony } from "../src/analysis/harmony.js";
import { detectKey } from "../src/analysis/key.js";
import { detectProgressionKey } from "../src/analysis/progression-key.js";
import { detectChord } from "../src/chord/analysis.js";
import { Chord } from "../src/chord/chord.js";
import { suggestCapo } from "../src/fretboard/capo.js";
import { chordShapes } from "../src/fretboard/shapes.js";
import { interval, transpose } from "../src/interval/interval.js";
import { parseInterval } from "../src/interval/parse.js";
import { chordToRoman } from "../src/key/roman.js";
import { Note, transposeNotes } from "../src/note/note.js";
import { noteRange } from "../src/note/range.js";
import { parseNote } from "../src/pitch/parse.js";
import { detectScales } from "../src/scale/detection.js";
import { Scale } from "../src/scale/scale.js";

const P5 = interval(5, "P");
const C4 = parseNote("C4");
const WHITE_KEYS = ["C4", "D4", "E4", "F4", "G4", "A4", "B4"];
const G7 = ["G4", "B4", "D5", "F5"];
const CHART = ["Cmaj7", "A7", "Dm7", "G7", "Em7", "A7", "Dm7", "G7"];
// 2,000 eighth notes up and down a C major scale: one chord span per note.
const MELODY = Array.from({ length: 2000 }, (_, i) => ({
  pitch: Note.fromMidi([60, 62, 64, 65, 67, 69, 71, 72][i % 8] ?? 60),
  start: i / 2,
  duration: 0.5,
}));

const bench = new Bench({ time: 250 });

bench
  .add("parseNote C#4", () => parseNote("C#4"))
  .add("parseInterval P5", () => parseInterval("P5"))
  .add("transpose spelled", () => transpose(C4, P5))
  .add("Note.from + transpose by name", () => Note.from("C4").transpose("P5"))
  .add("Chord.from symbol", () => Chord.from("Cmaj7"))
  .add("Chord notes", () => Chord.from("Cmaj7").noteNames())
  .add("Scale notes", () => Scale.from("D4", "dorian").noteNames())
  .add("detectChord G7", () => detectChord(G7))
  .add("detectScales white keys", () => detectScales(WHITE_KEYS))
  .add("detectKey white keys", () => detectKey(WHITE_KEYS))
  .add("noteRange two octaves", () => noteRange("C3", "C5"))
  .add("transposeNotes 7 notes", () => transposeNotes(WHITE_KEYS, "M2"))
  .add("chordToRoman G7/F", () => chordToRoman("G7/F", "C major"))
  .add("chordFunction A7 → Dm7", () =>
    chordFunction("A7", "C major", { next: "Dm7" })
  )
  .add("detectProgressionKey 8 chords", () => detectProgressionKey(CHART))
  .add("chordShapes E7 (top 3)", () => chordShapes("E7", { limit: 3 }))
  .add("suggestCapo 4 chords", () => suggestCapo(["Eb", "Ab", "Bb", "Cm"]))
  .add("analyzeHarmony 2,000 notes", () => analyzeHarmony(MELODY));

await bench.run();
// biome-ignore lint/suspicious/noConsole: the table is the bench's output
console.table(bench.table());
