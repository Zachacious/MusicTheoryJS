---
title: Guitar, bass & ukulele
description: "Fretted instruments in any tuning: chord shapes ready for diagrams, tab fingering that keeps the hand still, capo suggestions, and plain-text tab."
---

The `fretboard` module knows where notes live on a fretted instrument. It
finds playable chord shapes, picks a string and fret for every note of a
melody, suggests where to put a capo, and prints tab.

```ts
import { chordShapes, formatChordShape, tabFingering, renderTab, suggestCapo } from "musictheoryjs/fretboard";
```

## Instruments and tunings

An instrument is its open strings, lowest first, plus a fret count and an
optional capo. String 0 is the string nearest the player's chin (low E on a
guitar); frets count from the capo, so fret 0 is the open (capoed) string.

```ts
import { fretted, openStrings, fretNote, fretPositions } from "musictheoryjs";

openStrings("guitar").map(String);        // ["E2", "A2", "D3", "G3", "B3", "E4"]
openStrings("guitar-drop-d").map(String); // ["D2", "A2", "D3", "G3", "B3", "E4"]
openStrings("ukulele").map(String);       // ["G4", "C4", "E4", "A4"]  (re-entrant)

fretNote("guitar", 5, 3).toString();      // "G4"  (high E string, 3rd fret)
fretPositions("guitar", "E4").map((p) => [p.string, p.fret]);
// [[1, 19], [2, 14], [3, 9], [4, 5], [5, 0]]

openStrings(fretted("guitar", { capo: 2 })).map(String);
// ["F#2", "B2", "E3", "A3", "C#4", "F#4"]
```

Built-in tunings are in `FRETTED_TUNINGS`: `guitar`, `guitar-drop-d`,
`guitar-dadgad`, `guitar-open-g`, `guitar-open-d`, `guitar-7-string`, `bass`,
`bass-5-string`, `ukulele`, `ukulele-baritone`, `mandolin`, and `banjo` (open
G, with its short fifth string). Any other tuning is a list of notes:
`fretted({ strings: "D2 A2 D3 F#3 A3 D4" })`.

## Chord shapes

`chordShapes` returns every playable way to hold a chord, easiest first,
as data for a chord diagram: a fret per string (`0` open, `null` muted),
suggested fingers, the base fret, and any barre.

```ts
chordShapes("C").slice(0, 3).map(formatChordShape); // ["x32010", "x35553", "875558"]
formatChordShape(chordShapes("Bm")[0]);             // "x24432"
formatChordShape(chordShapes("C/E")[0]);            // "032010"  (the slash bass is lowest)
formatChordShape(chordShapes("C", { instrument: "ukulele" })[0]); // "0003"

const f = chordShapes("F")[0];
f.frets;   // [1, 3, 3, 2, 1, 1]
f.fingers; // [1, 3, 4, 2, 1, 1]
f.barres;  // [{ fret: 1, fromString: 0, toString: 5, finger: 1 }]
```

Every chord tone sounds (a perfect fifth may be dropped from chords of four
or more notes), the fretted notes fit in four frets, and the lowest note is
the root — or the slash bass. Shapes are ranked by fingers, stretch,
position, and muted strings, and on a standard-tuned guitar the familiar
open and barre forms (the C, A, G, E, and D shapes) come first. Options:
`maxSpan`, `maxFret`, `inversions`, `omitFifth`, `maxFingers`, `bass`, and
`limit`.

## Tab fingering

`tabFingering` places each note of a melody — note names, chords as inner
arrays, or a timed stream — on a string and fret, choosing the path that
moves the hand least.

```ts
const tab = tabFingering(["E4", "F4", "G4", "A4", "B4", "C5"]);
tab.events.map((e) => [e.notes[0].string, e.notes[0].fret]);
// [[4, 5], [4, 6], [4, 8], [5, 5], [5, 7], [5, 8]]  — one hand position

renderTab(tab);
// e|-------5-7-8-|
// B|-5-6-8-------|
// G|-------------|
// D|-------------|
// A|-------------|
// E|-------------|
```

Pass a timed stream and a meter to get bar lines:

```ts
import { melody } from "musictheoryjs";

const riff = melody(["E3", "G3", "A3", "E3", "G3", "Bb3", "A3"], ["8", "8", "q", "8", "8", "8", "q."]);
renderTab(tabFingering(riff), { meter: "4/4" });
// e|---------------|
// B|---------------|
// G|---0-2---0-3-2-|
// D|-2-----2-------|
// A|---------------|
// E|---------------|
```

For a score, `tabPart` turns the same input into a tablature part for
[`toMusicXML`](/guides/notation/):

```ts
import { tabPart, toMusicXML } from "musictheoryjs";

toMusicXML({ parts: [tabPart(riff, { instrument: "guitar", name: "Guitar" })] });
```

## Capo suggestions

Give `suggestCapo` the chords of a song and it ranks capo positions by how
easy the shapes become, with the key the shapes are in:

```ts
suggestCapo(["Eb", "Ab", "Bb", "Cm"], { key: "Eb major" })
  .slice(0, 3)
  .map((s) => [s.capo, s.shapeKey]);
// [[3, "C major"], [6, "A major"], [1, "D major"]]

suggestCapo(["G", "C", "D", "Em"])[0].capo; // 0 — already easy
```

## Try it live

```ts live
log(chordShapes("G").slice(0, 3).map(formatChordShape));
log(renderTab(tabFingering(["E2", "G2", "A2", "C3", "D3", "E3"])));
play(Chord.from("G"));
```
