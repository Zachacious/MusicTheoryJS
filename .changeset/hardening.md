---
"musictheoryjs": minor
---

Fixes for wrong answers in Roman numerals, audio beats and chords, and voice
leading, plus a key finder that reads chord progressions the way musicians
do.

- **Key detection from chords.** `detectProgressionKey(chords)` ranks keys by
  what each chord does in them: diatonic chords count fully; secondary
  dominants and borrowed chords count partly; a V–I cadence and starting or
  ending on the tonic add weight. `C Am Dm G` reads as C major, where note
  counts say G. Chords can carry a `duration`. No-chord slots can be `null`
  or `"N.C."`, as in `parseProgression`. `analyzeHarmony` uses it when
  no key is given and the music has chords, and so does `detectAudioKey`
  (turn that off with `harmony: false`).
- **Roman numerals that round-trip.** `chordToRoman` now reads inversions
  from the slash bass or the lowest note (`C/E` → `I6`, `G7/F` → `V42`).
  A bass that figures can't express goes after a slash (`I/D`), and that
  form parses back. Augmented sixths go by name (`Ger+6`, or `Ger+6/V` when
  applied). `chordToRoman(chord, key, { applied: false })` reads
  chromatically (`VI7` instead of `V7/ii`). `chordFunction`, `figuredRoman`,
  and `chordToRoman` now give the same label for the same chord.
- **Faster fretboard and harmony analysis.** `chordShapes` is about 3.5×
  faster and `suggestCapo` about 4× faster, with identical results.
  `segmentChords` and `analyzeHarmony` now take time in proportion to the
  number of notes instead of its square: 8,000 notes take under 20 ms
  instead of about 850 ms.

These changes fix wrong answers from earlier versions:

- `chordToRoman` ignored a slash chord's bass and every inversion: `C/E`
  gave `I` and `G7/F` gave `V7`.
- Sixth chords printed as `iv6` and `IV6` from `Key.romanNumeral` and
  `chordFunction`, which in figured bass means a first inversion (Fm/Ab).
  They now print as `ivm6` and `IVadd6`, as `chordToRoman` already did.
- The Italian sixth printed as `bVIIt+6`, which didn't parse back, and every
  augmented sixth printed as `bVI` from `Key.romanNumeral`.
- In minor keys, `romanToChord` read `vii°` and `vi°` on the natural-minor
  root: G#dim in A minor came back as Gdim. It now uses the harmonic or
  melodic minor root these numerals are written for. A diminished triad on
  G natural in A minor is now `bvii°`.
- `trackBeats` missed an attack at the very start of a recording, and
  dropped beats where a chord rang on without a new attack. Because of that,
  `detectAudioChords` lost the first and last chords: a clip of C C F G read
  as C F. Beats and the chord timeline now cover the recording from its
  first sound to its last. Beats you pass in are still used exactly as
  given.
- `voiceProgression` and `nextVoicing` could put two voices on the same pitch
  (C to F gave `F3 F3 A3 C4`). They now do so only when no other voicing
  fits the range without parallels.
- `chordFunction` threw on chords with tones left out, such as
  `Cmaj7(no5)` from chord recognition. They now read as the chord they're
  built on.
