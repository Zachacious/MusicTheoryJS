---
title: Chords
description: "Build chords from 114 qualities, parse slash chords and symbols with omissions and alterations, recognise chords from notes with ranked readings, and generate voicings with voice leading."
---

A `Chord` is a root plus a set of spelled intervals. Chords can be built from a
symbol, from a root and a quality, or from arbitrary intervals — and their tones
always spell correctly.

## Creating chords

```ts
import { Chord, chord } from "musictheoryjs";

Chord.from("Cmaj7");         // parse a chord symbol (root octave defaults to 4)
Chord.of("C4", "min7");      // root note + canonical quality
chord("F#m7b5");             // `chord(...)` is shorthand for `Chord.from`

Chord.from("Cmaj7").noteNames(); // ["C4", "E4", "G4", "B4"]
Chord.from("Bdim7").noteNames();  // ["B4", "D5", "F5", "Ab5"]  (Ab, not G#)
Chord.of("D4", "min7").noteNames(); // ["D4", "F4", "A4", "C5"]
```

## Chord symbols

Parsing accepts common aliases and accidental roots:

```ts
Chord.from("C");       // C major
Chord.from("Cm");      // C minor  ("min", "-" also work)
Chord.from("CM7");     // C major 7 ("maj7", "Δ" also work)
Chord.from("C7");      // C dominant 7
Chord.from("Cm7b5");   // half-diminished ("ø" also works)
Chord.from("F#dim7");
Chord.from("Bb13");
```

MusicTheoryJS ships **114** chord qualities, defined once in a single
dictionary that also drives symbol parsing, printing, and detection — and
tested against a corpus of real-world chord symbols. The families:

- **Triads and power chords** — `maj`, `min`, `dim`, `aug`, `sus2`, `sus4`,
  `sus24`, `power`, `majb5`, `mins5`, `quartal`
- **Added tones** — `add9`, `addb9`, `minAdd4`, `minAdd9`, `augAdd9`,
  `min7add11`, `maj7add13`, `dom7add6`
- **Sixths** — `maj6`, `min6`, `maj69`, `min69`, `maj6s11`, `maj69s11`
- **Sevenths** — `dom7`, `maj7`, `min7`, `minMaj7`, `dim7`, `dimMaj7`,
  `min7b5`, `aug7`, `dom7b5`, `maj7b5`, `maj7s5`, `maj7b6`, `min7s5`
- **Extended** — ninths, elevenths, and thirteenths in every flavour
  (`dom9`…`min13`), plus suspended dominants (`dom7sus4`, `dom9sus4`,
  `dom13sus4`)
- **Altered dominants** — every practical combination of `b5`/`#5`, `b9`/`#9`,
  `#11`, and `b13` (`dom7b9`, `dom7s9b13`, `dom13b9s11`, `dom7alt`, …)
- **Beyond stacked thirds** — the Italian, French, and German augmented
  sixths (`it6`, `fr6`, `ger6`, written `It+6`, `Fr+6`, `Ger+6` and spelled
  with a real augmented sixth), the split-third chord (`add#9`), and
  `quintal` stacks

Suffix aliases cover what charts actually print: `Δ7`, `ø`, `°7`, `-7`, `^9`,
`h7`, `alt7`, `+`, `2`, unicode accidentals (`C7♭9`), and so on.

```ts
import { CHORD_TEMPLATES, CHORD_DEFINITIONS, parseChordSymbol } from "musictheoryjs";

Object.keys(CHORD_TEMPLATES);      // every canonical quality
CHORD_DEFINITIONS.length;          // 114 — name, intervals, suffix, aliases, tags
parseChordSymbol("F#m7").quality;  // "min7"
parseChordSymbol("Bø").quality;    // "min7b5"
```

## Slash chords

A slash chord names its bass: `C/E` is C major over E. The bass sits in
`chord.bass` and sounds below the root-position chord, so `notes` starts
with it; `tones` gives the chord's own tones, one per interval.

```ts
Chord.from("C/E").noteNames();        // ["E3", "C4", "E4", "G4"]
Chord.from("C/E").tones.map(String);  // ["C4", "E4", "G4"]
Chord.from("C/E").bass?.toString();   // "E3"
Chord.from("C/E").transpose("M2").toString(); // "D/F#"
Chord.from("C").withBass("E").toString();     // "C/E"
```

A bass from outside the chord works the same way (`"C/D"`, `"Am/G"`).

## Omissions, additions, and alterations

Symbols can leave tones out, add them, and raise or lower them, the way
charts write them — `no5` / `omit3`, `add9`, `b9`, `#11`, in parentheses
or not. When the result is a quality in the dictionary, the chord takes it.

```ts
Chord.from("Dmaj7no5").noteNames();      // ["D4", "F#4", "C#5"]
Chord.from("C7(b9,#11)").toString();     // "C7b9#11"  (the dom7b9s11 quality)
Chord.from("Cm(maj7)").toString();       // "CmMaj7"
Chord.from("Cm7(add13)").noteNames();    // ["C4", "Eb4", "G4", "Bb4", "A5"]
Chord.from("C9(no3)").toString();        // "C9(no3)"
```

The same changes are methods, each returning a new chord:

```ts
Chord.from("Cmaj7").omit(5).toString(); // "Cmaj7(no5)"
Chord.from("C").add(9).toString();      // "Cadd9"
Chord.from("C7").add("#11").toString(); // "C7#11"
Chord.from("G7").alter("b9").toString(); // "G7b9"
Chord.from("G7").sus().toString();      // "G7sus4"
```

A change that can't apply throws and says why: `Chord.from("Cno7")` fails
with "the chord has no 7th to omit".

## Simplifying

`simplifyChord` takes a chord one step toward its basic shape — extensions
and alterations off, then the 7th — for beginner charts or a quick read.

```ts
import { simplifyChord } from "musictheoryjs";

simplifyChord("Cmaj9#11").toString();               // "Cmaj7"
simplifyChord("Cmaj7").toString();                  // "C"
simplifyChord("Bm7b5").toString();                  // "Bdim"
simplifyChord("G13b9", { to: "triad" }).toString(); // "G"
simplifyChord("Am7/G").toString();                  // "Am"  (the bass goes too)
```

## Tags

Every quality carries tags — its size (`triad`, `seventh`, `extended`,
`added-tone`), its family (`major`, `minor`, `dominant`, `diminished`,
`half-diminished`, `augmented`, `suspended`), `altered`, `non-tertian`, and
`common` or `rare`:

```ts
import { chordTags, chordTypesByTag } from "musictheoryjs";

chordTags("min7");                  // ["seventh", "minor", "common"]
chordTypesByTag("augmented-sixth"); // ["it6", "fr6", "ger6"]
chordTypesByTag({ all: ["dominant", "seventh"], none: ["altered"] }); // ["dom7", "dom7no5"]
```

## Inspecting quality

```ts
const c = Chord.from("Cm");

c.isMajor();      // false
c.isMinor();      // true
c.isDiminished(); // false
c.isAugmented();  // false
c.quality;        // "min"
c.root;           // Note C4
c.notes;          // Note[]
c.toString();     // "Cm"
```

## Inversions

`invert()` moves the lowest tone up an octave (immutably):

```ts
Chord.from("C").invert().noteNames(); // ["E4", "G4", "C5"]
Chord.from("C").invert().invert().noteNames(); // ["G4", "C5", "E5"]
```

## Voicings

Rearrange chord tones across octaves without changing which notes are present:

```ts
import { Chord, closeVoicing, drop2, drop3, spread } from "musictheoryjs";

const c = Chord.from("Cmaj7"); // C4 E4 G4 B4

closeVoicing(c).map(String); // ["C4","E4","G4","B4"]
drop2(c).map(String);        // ["G3","C4","E4","B4"]  (2nd-from-top down an octave)
drop3(c).map(String);        // ["E3","C4","G4","B4"]
spread(c).map(String);       // widened across octaves
```

## Voice leading

Connect chords the way arrangers do. `voiceChord` builds an initial voicing
(root in the bass, tones covered by priority root > third > seventh > fifth);
`nextVoicing` moves to the next chord with minimal total motion — keeping
voice order, staying in range, never putting two voices on one pitch when
any other voicing fits, and refusing parallel fifths and octaves unless you
ask for them. `voiceProgression` does a whole progression in one
call:

```ts
import { voiceChord, nextVoicing, voiceProgression, findParallels, voiceLeadingCost } from "musictheoryjs";

voiceChord("Cmaj7").map(String);      // ["C3","E3","B3","G4"]

const voicings = voiceProgression(["C", "F", "G7", "C"]);
voicings.map((v) => v.map(String).join(" "));
// ["C3 E3 G3 E4", "F2 F3 A3 C4", "G2 F3 G3 B3", "C3 E3 G3 C4"]

findParallels(voicings[2], voicings[3]);    // [] — never emitted by default
voiceLeadingCost(voicings[0], voicings[1]); // total motion in semitones
```

Parallels are judged on **spelled** intervals (a d5→P5 slide is not a
parallel fifth), and the search is exhaustive per connection: if the
constraints are truly unsatisfiable it throws rather than emit bad
counterpoint — widen `range` or `maxLeap` (default 12, one octave), or pass
`allowParallels: true`.

## Transformations

Neo-Riemannian P/L/R operations on triads — each an involution (applying it
twice returns the original chord, spelling included) — plus chromatic
mediants and negative harmony:

```ts
import { neoRiemannian, parallelTriad, relativeTriad, leadingToneExchange,
         chromaticMediants, negativeChord, negativeNote } from "musictheoryjs";

parallelTriad("C").toString();       // "Cm"
relativeTriad("C").toString();       // "Am"
leadingToneExchange("C").toString(); // "Em"
neoRiemannian("C", "PL").toString(); // "Ab"   (hexatonic mediant)
neoRiemannian("C", "PLP").toString();// "Abm"  (hexatonic pole)

chromaticMediants("C").map(String);  // ["E", "Eb", "A", "Ab"]

// Reflection around the tonic–dominant axis: V7 becomes the classic iv6.
negativeChord("G7", "C").toString(); // "Fm6"
negativeNote("E4", "C").toString();  // "Eb4"
```

## Detecting a chord from notes

The inverse of building from a symbol. `detectChords` gives every sensible
reading of a set of notes, best first: each candidate root is tried, a
reading may leave out the fifth (or, at a cost, the third), add up to two
tones, and have a bass other than the root. Readings that need fewer
changes, use more common qualities, and keep the root in the bass rank
higher.

```ts
import { detectChord, detectChords } from "musictheoryjs";

detectChords(["C4", "E4", "G4", "A4"]).map((r) => r.symbol); // ["C6", "Am7/C"]
const [reading] = detectChords(["C4", "E4", "B4"]);
reading.symbol;   // "Cmaj7(no5)"
reading.omitted;  // ["P5"]
reading.exact;    // false
```

### When the notes are ambiguous

Some note sets really are two chords: C E G A is C6 in C major and Am7/C in
A minor, and the notes alone can't say which. `confidence` measures how
well the notes fit each reading, so readings with close confidence are
ambiguous. The `key` option settles it the way a musician would: readings
rooted on the tonic, or built only from the key's notes, rank higher. A key
changes the order, not the confidence, so in A minor `Am7/C` (0.71) leads
`C6` (1.0) — the notes fit C6 better, the key says Am7. With a key, MIDI numbers are
spelled in it too (G♭ in D♭ major, F♯ in E major).

```ts
detectChords(["C4", "E4", "G4", "A4"], { key: "A minor" })[0].symbol; // "Am7/C"
detectChords(["C4", "E4", "G4", "A4"], { key: "C major" })[0].symbol; // "C6"
detectChord([66, 70, 73], { key: "Db major" })?.toString();          // "Gb"
```

`key` takes a key name, a `Key`, or `{ tonic, mode }`; `root` prefers a
root you already know. `analyzeHarmony` passes its key automatically.

`detectChord` returns the best reading's chord, or `null` when nothing reads
as a chord:

```ts
detectChord(["G4", "B4", "D5", "F5"])?.toString();  // "G7"
detectChord(["E4", "G4", "C5"])?.toString();        // "C/E"
detectChord([70, 74, 77, 80])?.toString();          // "Bb7"  (MIDI numbers, spelled for the chord)
detectChord(["Ab3", "C4", "Eb4", "F#4"])?.toString(); // "AbGer+6"  (the spelling decides)
detectChord(["C4", "C#4", "D4"]);                   // null — a cluster; see detectSonority
```

`compareChord` checks notes against a chord you expected — what's there,
missing, added, or raised and lowered:

```ts
import { compareChord } from "musictheoryjs";

const c = compareChord(["C4", "E4", "G#4", "Bb4", "D5"], "C7");
c.altered.map((a) => `${a.expected} → ${a.found}`); // ["G4 → G#4"]
c.added.map(String);                                 // ["D5"]
```

For audio, `detectChordsFromWeights` ranks chords against twelve
pitch-class weights, such as a chromagram frame:

```ts
import { detectChordsFromWeights } from "musictheoryjs";

detectChordsFromWeights([0.9, 0, 0.1, 0, 0.8, 0, 0, 0.05, 0, 1, 0, 0])[0].symbol; // "Am"
```

Feed a detected chord into a [`Key`](/guides/keys/) to get its Roman numeral, or
segment a whole performance into a chord timeline — see
[Analysis](/guides/analysis/).

## Voicing dictionaries

Beyond the drop and spread voicings above, a *dictionary* maps a chord quality
to named, idiomatic shapes written as intervals above the root. Writing them as
intervals is what makes them portable: the same entry voices the chord on any
root, and the spelling follows from the interval.

Two ship with the library. `LEFTHAND_VOICINGS` holds the rootless left-hand
jazz shapes — the root is left to the bass — with an A and a B form per quality
so a comping part can alternate between them:

```ts
import { voicingsOf, LEFTHAND_VOICINGS } from "musictheoryjs";

voicingsOf("Dm7", LEFTHAND_VOICINGS).map((v) => v.map(String));
// [["F4","A4","C5","E5"], ["C5","E5","F5","A5"]]

voicingsOf("Ebmaj7", LEFTHAND_VOICINGS)[0].map(String);
// ["G4","Bb4","D5","F5"] — transposes with the root, spelling intact
```

`TRIAD_VOICINGS` holds root position and both inversions, voiced close:

```ts
import { voicingsOf, TRIAD_VOICINGS } from "musictheoryjs";

voicingsOf("C", TRIAD_VOICINGS).map((v) => v.map(String));
// [["C4","E4","G4"], ["E4","G4","C5"], ["G4","C5","E5"]]
```

`lookupVoicings` returns the raw intervals instead of notes, and yields an empty
array — rather than `undefined` — for a quality the dictionary does not cover,
so you can fall back without branching:

```ts
import { lookupVoicings, LEFTHAND_VOICINGS, intervalName } from "musictheoryjs";

lookupVoicings("maj7", LEFTHAND_VOICINGS)[0].map(intervalName);
// ["M3", "P5", "M7", "M9"]
lookupVoicings("power", LEFTHAND_VOICINGS); // []
```

Any object of the same shape works, so a house style can be its own dictionary.

## Wider and narrower chords

`chordSupersets` lists the qualities that contain this one — everything you
could extend it into over the same root without dropping a tone — and
`chordSubsets` the reverse, smallest first.

```ts
import { chordSupersets, chordSubsets } from "musictheoryjs";

chordSupersets("maj"); // ["add9", "addb9", "maj6", "maj69", "maj7", …]
chordSubsets("maj7");  // ["power", "maj"]
```

This is the machinery behind "what can I substitute here?" — extend a triad
into the seventh chords that contain it, or reduce a dense voicing to the
smallest chord that still implies it.

## In words, and which inversion

```ts
import { chordLongName, chordInversion } from "musictheoryjs";

chordLongName("F#m7b5");       // "F sharp half-diminished seventh"
chordLongName("Bb7(b9,#11)");  // "B flat dominant seventh flat nine sharp eleven"
chordLongName("C/E");          // "C major over E"
chordInversion("C/E");         // 1
chordInversion("G7/F");        // 3
```

## Try it live

```ts live
const chord = Chord.from("Cmaj9");
log(chord.noteNames());
log("drop 2:", drop2(chord).map(String));
play(chord);
```
