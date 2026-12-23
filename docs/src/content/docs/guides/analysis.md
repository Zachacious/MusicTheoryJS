---
title: Symbolic Analysis
description: "Work backward from notes: detect keys, build chord timelines with Roman numerals, and find cadences and modulations."
---

The analysis module turns notes and note streams into music theory: it detects
keys, identifies chords over time, labels progressions with Roman numerals,
finds cadences, and computes set-theory fingerprints. It is **purely symbolic**
— it never touches audio. A client app supplies timed `NoteEvent`s (from MIDI, a
transcriber, a sequencer, live input, …) and gets analysis back.

## The input: note streams

```ts
import type { NoteEvent, NoteStream } from "musictheoryjs";
import { Note } from "musictheoryjs";

const stream: NoteStream = [
  { pitch: new Note("C4"), start: 0, duration: 1, velocity: 100 },
  { pitch: new Note("E4"), start: 0, duration: 1 },
  { pitch: new Note("G4"), start: 0, duration: 1 },
];
```

`start` and `duration` are in whatever unit you choose (seconds, beats, ticks) —
the analysis is unit-agnostic.

## Key detection

`detectKey` uses the Krumhansl–Schmuckler algorithm: it correlates a
pitch-class histogram against major/minor key profiles for all 24 keys and
returns them ranked, best first.

```ts
import { detectKey } from "musictheoryjs";

detectKey(["C4", "E4", "G4", "A4", "D5", "F5"])[0].key.toString(); // "C major"
detectKey(["A4", "C5", "E5"])[0].mode; // "minor"
```

You can pass a note list (counted once each), a raw 12-bin histogram, or a
duration-weighted histogram from a stream:

```ts
import { detectKey, pitchClassWeightsFromStream } from "musictheoryjs";

const weights = pitchClassWeightsFromStream(stream);
detectKey(weights)[0].key.toString();
```

::: tip
`detectKey` works on pitch-class *distribution*, not cadential order, so short
or ambiguous passages can favour the dominant. For chords, use
`detectProgressionKey` below.
:::

### The key of a chord progression

Note counts misread many progressions: I–vi–ii–V in C reads as G, and a
secondary dominant adds an accidental that pulls the estimate away.
`detectProgressionKey` reads the key the way a musician does, from what the
chords do in each candidate key. Diatonic chords count fully. Secondary
dominants, borrowed chords and other chromatic colors count partly. A V–I
cadence onto the tonic, and starting or ending on the tonic chord, add
weight.

```ts
import { detectProgressionKey } from "musictheoryjs";

detectProgressionKey(["Cmaj7", "A7", "Dm7", "G7"])[0].key.toString(); // "C major"
detectProgressionKey(["C", "Am", "Dm", "G"])[0].key.toString();       // "C major"
detectProgressionKey(["Am", "Dm", "E7", "Am"])[0].key.toString();     // "A minor"

// Weight chords by how long they last; null or "N.C." is a no-chord slot.
detectProgressionKey([{ chord: "G", duration: 8 }, { chord: "D", duration: 1 }, null]);
```

It returns all 24 keys ranked, with scores from 0 to 1, like `detectKey`.
The test suite checks it on 144 progressions (12 shapes in every key), and
it names all of them. A pitch profile of the same music, weighted the way it
sounds, misses about one in six.

## Chords over time

Find the notes sounding at a moment, or segment a stream into a chord timeline:

```ts
import { detectChordAt, onsetTimes, segmentChords } from "musictheoryjs";

detectChordAt(stream, 0.5)?.toString(); // the chord sounding at t = 0.5

const boundaries = [...onsetTimes(stream), /* final time */ 4];
segmentChords(stream, boundaries);
// [{ start, end, chord: Chord | null }, …]
```

## Full harmonic analysis in one call

`analyzeHarmony` ties it together: detect the key (unless you provide one),
segment into chords, label each with a Roman numeral, and locate cadences.
Without a key, it reads one from the chords when the music has them
(`detectProgressionKey`), and from the notes when it is a single line.

```ts
import { analyzeHarmony } from "musictheoryjs";

const { key, timeline, cadences } = analyzeHarmony(iiVIStream);
// key:      C major
// timeline: [{ …, roman: "ii" }, { …, roman: "V" }, { …, roman: "I" }]
// cadences: [{ type: "authentic", index: 1 }]
```

Cadence types are `"authentic"` (V→I), `"plagal"` (IV→I), `"deceptive"` (V→vi),
and `"half"` (ending on V). You can also call the pieces directly:

```ts
import { romanProgression, detectCadences, harmonicRhythm } from "musictheoryjs";

romanProgression([Chord.from("C"), Chord.from("G"), Chord.from("Am"), Chord.from("F")], Key.major("C"));
// ["I", "V", "vi", "IV"]
```

## Modulation detection

Where does the music change key? `detectModulations` scans the stream with
overlapping windows, ranks each window's pitch-class histogram against the
key profiles, and merges agreeing windows into segments — transitional
windows that fit neither key are recognized as such rather than reported as
spurious keys:

```ts
import { detectModulations } from "musictheoryjs";

const segments = detectModulations(stream);
// [{ key: C major, start: 0, end: 8, score: 0.9 },
//  { key: G major, start: 8, end: 16, score: 0.9 }]
```

Window and hop sizes adapt to the stream's density by default and can be set
explicitly (`{ windowSize, hopSize, minSegment }`); time stays in whatever
unit the stream uses.

## Pitch-class set theory

Transposition/inversion-invariant fingerprints for a sonority:

```ts
import { pitchClasses, intervalClassVector } from "musictheoryjs";

pitchClasses(["C4", "E4", "G4", "C5"]);         // [0, 4, 7]
intervalClassVector(["C4", "E4", "G4"]);        // [0, 0, 1, 1, 1, 0]  (major triad)
intervalClassVector(["C4", "Eb4", "Gb4", "A4"]); // [0, 0, 4, 0, 0, 2]  (dim7)
```

A pitch-class set is also available as a **12-bit mask** — bit *n* set means
pitch class *n* is present — which turns set comparisons into single integer
operations. Chord and scale detection run on these masks internally, and
they're handy for your own subset queries:

```ts
import { pcsetOf, pcsetMask, pcsetIsSubset, pcsetTranspose, pcsetSize } from "musictheoryjs";

const triad = pcsetOf(["C4", "E4", "G4"]);   // === pcsetMask([0, 4, 7])
const scale = pcsetMask([0, 2, 4, 5, 7, 9, 11]);

pcsetIsSubset(triad, scale);                 // true — C major contains C E G
pcsetTranspose(triad, 2) === pcsetMask([2, 6, 9]); // true — up a whole step
pcsetSize(scale);                            // 7
```

### Rotations, snapping, and walking a set

A set's rotations are its modes. By default only rotations that begin on a pitch
class actually present are returned, which for a seven-note scale gives the
seven modes:

```ts
import { pcsetMask, pcsetModes, pcsetPitchClasses } from "musictheoryjs";

const major = pcsetMask([0, 2, 4, 5, 7, 9, 11]);
pcsetModes(major).length;                          // 7
pcsetPitchClasses(pcsetModes(major)[1]);           // [0,2,3,5,7,9,10] — dorian
pcsetModes(major, false).length;                   // 12 — every rotation
```

`pcsetNearest` snaps a MIDI note to the closest member of a set, which is how
you constrain arbitrary input — a controller, a random generator, a detected
pitch — to a scale or chord. Ties resolve upward:

```ts
import { pcsetMask, pcsetNearest } from "musictheoryjs";

const triad = pcsetMask([0, 4, 7]);
pcsetNearest(triad, 61); // 60 — C♯ snaps down to C
pcsetNearest(triad, 66); // 67 — F♯ snaps up to G
```

`pcsetStep` and `pcsetDegree` walk a set as though it were a scale, climbing
through octaves indefinitely. `pcsetStep` counts from 0; `pcsetDegree` numbers
the way musicians do, from 1, and rejects 0 rather than guessing:

```ts
import { pcsetMask, pcsetStep, pcsetDegree } from "musictheoryjs";

const triad = pcsetMask([0, 4, 7]);
pcsetStep(triad, 60, 1);    // 64 — one step up from C4 is E4
pcsetStep(triad, 60, 3);    // 72 — a full turn is exactly an octave
pcsetStep(triad, 60, -1);   // 55 — negative steps descend
pcsetDegree(triad, 60, 4);  // 72 — the same note, numbered from 1
```

Together these are an arpeggiator in three functions: pick a set, walk it by
step, and let a [rhythm pattern](/guides/patterns/) decide the timing.

### Normal form, prime form, and Forte names

The canonical operations of set theory: `pcsetNormalForm` finds a set's most
compact rotation, `pcsetPrimeForm` collapses every transposition and
inversion of a set to one zero-based representative (Rahn's convention), and
`forteName` looks that representative up in the catalog — all 224 set
classes have their name:

```ts
import { pcsetMask, pcsetNormalForm, pcsetPrimeForm, forteName, fortePrimeForm, forteZMate } from "musictheoryjs";

pcsetNormalForm(pcsetMask([0, 7, 8, 11])); // [7, 8, 11, 0] — most compact rotation
pcsetPrimeForm(pcsetMask([0, 4, 7]));      // [0, 3, 7] — major and minor collapse together

forteName(pcsetMask([0, 4, 7]));                   // "3-11" — the consonant triad
forteName(pcsetMask([2, 4, 6, 7, 9, 11, 1]));      // "7-35" — any major scale
fortePrimeForm("5-35");                            // [0, 2, 4, 7, 9] — the pentatonic
forteZMate("4-z15");                               // "4-z29" — same intervals, different set
```

`pcsetInvert`, `pcsetComplement`, and `pcsetIntervalVector` round out the
toolbox — inversion around any axis, the notes a set leaves out, and the
interval-class census z-relations are defined by.

## Counterpoint checking

The [voicing engine](/guides/chords/) avoids parallels when it writes;
`checkCounterpoint` is the other direction — two existing lines, examined
against the classroom rules. It reports parallel fifths and octaves
(antiparallels included), direct fifths and octaves (similar motion into a
perfect interval with a leap in the upper voice), voice crossing, and voice
overlap, each with the time and the two notes involved:

```ts
import { checkCounterpoint, melody } from "musictheoryjs";

const soprano = melody(["C5", "D5"], "q");
const alto = melody(["F4", "G4"], "q");

checkCounterpoint(soprano, alto).map((i) => i.type); // ["parallel-fifths"]
checkCounterpoint(melody(["C5", "B4"], "q"), alto);  // [] — contrary motion is fine
```

An empty array is a clean pass. Unisons count as octaves and compound
intervals as their simple class, the way the rules are actually taught.

## Twelve-tone rows

A row is the twelve pitch classes in a fixed order; `rowTransform` produces
any of its forty-eight forms, `rowMatrix` the full twelve-by-twelve, and
`identifyRowForm` names what a passage states:

```ts
import { toneRow, rowTransform, rowMatrix, identifyRowForm } from "musictheoryjs";

// Schoenberg's op. 25 row.
const row = toneRow([4, 5, 7, 1, 6, 3, 8, 2, 11, 0, 9, 10]);

rowTransform(row, "I4")[0];  // 4 — inversions begin on their label
rowMatrix(row).length;       // 12 — P forms across, I forms down
identifyRowForm(row, rowTransform(row, "RI7")); // "RI7"
```

## From MIDI and audio

The pieces that produce a `NoteStream` — reading a MIDI file, or detecting a
pitch from audio samples — live in the [MIDI](/guides/midi/) and
[Audio](/guides/audio/) modules. `Note.fromMidi` and `Note.fromFrequency` bridge
raw numbers into spelled notes.

## What a chord is doing

`chordFunction` says how a chord works in a key — diatonic, an applied
dominant or leading-tone chord, a tritone substitute, the Neapolitan, an
augmented sixth, borrowed from a parallel mode, or chromatic — with a
figured Roman numeral and a one-line reason. Give it the next chord and it
can confirm resolutions.

```ts
import { chordFunction, figuredRoman } from "musictheoryjs";

chordFunction("D7", "C major", { next: "G" }).explanation;
// "V7/V: a secondary dominant, the V7 of V, resolving to it"
chordFunction("Bb", "C major").explanation;  // "bVII: borrowed from the parallel minor"
chordFunction("Db/F", "C major").roman;      // "N6"
chordFunction("Ab7", "C major", { next: "G" }).roman; // "Ger+6"
chordFunction("F#dim7", "C major").roman;    // "vii°7/V"
figuredRoman("G7/F", "C major");             // "V42"
```

`analyzeHarmony` puts one of these on every span of its timeline, using the
following chord as context.

## Naming sonorities

Some sounds are not chords. `detectSonority` gives any set of notes its
Forte name and prime form, plus established names: set classes such as the
Viennese trichord, the dream chord, the Petrushka chord, the mystic chord,
and the whole-tone and octatonic collections; exact voicings such as the So
What, Tristan, and Farben chords; and tone clusters.

```ts
import { detectSonority } from "musictheoryjs";

detectSonority(["C4", "F#4", "B4"]).names;                     // ["Viennese trichord"]
detectSonority(["C4", "F#4", "Bb4", "E5", "A5", "D6"]).names;  // ["mystic chord"]
detectSonority(["C4", "C#4", "D4"]).forte;                     // "3-1"
```

## Try it live

```ts live
const melody = [
  { pitch: "C4", start: 0, duration: 0.4 },
  { pitch: "E4", start: 0.4, duration: 0.4 },
  { pitch: "G4", start: 0.8, duration: 0.6 },
];
log("key:", detectKey(["C4", "E4", "G4"])[0].key.toString());
play(melody);
```
