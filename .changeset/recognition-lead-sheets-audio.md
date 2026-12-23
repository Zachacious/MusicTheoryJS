---
"musictheoryjs": minor
---

Chord symbols, recognition, lead sheets, fretted instruments, and audio
analysis of whole recordings.

- **Slash chords and fuller symbols.** `Chord.from("C/E")`, `"Dmaj7no5"`,
  `"C9(no3)"`, `"C7(b9,#11)"`, and `"Cm(maj7)"` now parse. A chord's slash
  bass is `chord.bass`; `notes` starts with it and the new `tones` leaves it
  out. Chords gain `.omit(5)`, `.add(9)`, `.alter("#5")`, `.sus(4)`, and
  `.withBass("E")`, and `simplifyChord("Cmaj9#11")` gives `Cmaj7`.
  Errors name the problem: `"Cno7"` fails with "the chord has no 7th to
  omit".
- **Ranked chord recognition.** `detectChords(notes)` returns every sensible
  reading, best first, with its root, bass, omitted and added tones, and a
  confidence: `C E G A` reads as `C6`, then `Am7/C`. The spelling counts, so
  `Ab C Eb F#` is a German sixth and `Ab C Eb Gb` is A♭7. Pass the `key`
  when you know it: `C E G A` in A minor reads as `Am7/C`, and MIDI numbers
  are spelled in the key. `analyzeHarmony`, `segmentChords`, and
  `detectChordAt` use it.
  `compareChord(notes, chord)` reports missing, added, and altered tones,
  and `detectChordsFromWeights` ranks chords against twelve pitch-class
  weights, such as a chromagram frame.
- **New chord qualities and tags.** The Italian, French, and German
  augmented sixths, the split-third chord, quintal stacks, and `7sus2`, for
  114 qualities. Every quality is tagged (`chordTags`, `chordTypesByTag`,
  `allChordTags`), and `addChordType` takes `tags`.
- **What a chord is doing.** `chordFunction("D7", "C major")` gives
  `V7/V` with the reason; it also recognises borrowed chords (naming the
  mode they come from), applied leading-tone chords, tritone substitutes,
  the Neapolitan, and augmented sixths. `analyzeHarmony` adds one to every
  span. `figuredRoman("G7/F", "C major")` gives `V42`.
- **Named sonorities.** `detectSonority` gives any set of notes its Forte
  name and established names: the Viennese trichord, dream, Petrushka,
  mystic, So What, Tristan, and Farben chords, tone clusters, and the
  whole-tone and octatonic collections.
- **Keys and the circle of fifths.** `keyFromSignature(-3)` gives E♭ major
  and C minor. Also new: `circleOfFifths`, `enharmonicKey`, `practicalKey`
  (G♯ major → A♭ major), `neighborKeys`, `keyDistance`, and
  `closelyRelatedKeys`. Nashville number charts are formatted and parsed with
  `formatNashville` and `parseNashville`.
- **Scales.** The Chinese pentatonic modes (gong, shang, jue, zhi, yu) and
  their qingyue, yayue, and yanyue heptatonic forms, by pinyin or
  characters. Also new: scale tags (`scaleTags`, `scaleTypesByTag`), search
  by degree (`scalesWithDegrees`, `noteDegreeInScales`), and seeded random
  notes, intervals, chords, scales, and keys.
- **Notes and intervals.** MIDI numbers work anywhere a note does
  (`Note.from(61)` is C♯4). `noteSpellings("C4")` lists every spelling, and
  `intervalSpellings(6)` gives A4 and d5. Also new: `augmentInterval`,
  `diminishInterval`, and `isPerfect`. Intervals now print their names, and
  `transpose("Eb4", "P5")` accepts note names and MIDI numbers (returning a
  `Note`) and interval names or semitone counts; pitch objects still come
  back as plain spelled pitches.
- **Names in words and other systems.** `chordLongName("F#m7b5")` gives
  "F sharp half-diminished seventh", `intervalLongName("m10")` gives "minor
  tenth", and `intervalConsonance` classifies intervals as perfect or
  imperfect consonances or dissonances. `chordInversion` says which
  inversion a chord is in. `formatNoteIn` and `parseNoteIn` read and write
  German (H, B, Fis, Es) and fixed-do (Do, Sol♯) note names, and
  `solfege(note, key)` gives movable-do syllables (do, fi, te), with do- or
  la-based minor.
- **Faster `chordScales`.** It now spells only the avoid notes instead of
  every scale it returns.
- **Fretted instruments.** A new `musictheoryjs/fretboard` subpath covers
  guitar, bass, ukulele, mandolin, banjo, or any tuning, with a capo:
  - `chordShapes("Bm")` gives playable shapes as diagram data (`x24432`
    first).
  - `tabFingering` picks a string and fret for every note.
  - `suggestCapo` ranks capo positions for a song.
  - `renderTab` prints plain-text tab.
- **Lead sheets and multi-part notation.** Score events take a chord
  `symbol`, a `lyric`, a rehearsal `mark`, and key, time, and tempo changes.
  `toMusicXML` and `toABC` write them, and scores can have several `parts`
  with several voices each. `tabPart(riff, { instrument: "guitar" })` in
  the fretboard module builds a tablature part that MusicXML writes as a
  tab staff. `fromMusicXML` and `fromABC` read all of it back, and
  `fromABC` returns each voice.
- **MIDI.** Files keep program changes, controllers, key signatures,
  markers, lyrics, and every time signature, and write them back.
  - Give a converted part an instrument with `program: "acoustic bass"`
    (see `gmProgram`, `GM_PROGRAM_NAMES`), and combine parts with
    `mergeMidi`.
  - Apply the sustain pedal with `applySustain`, or with `sustain: true`
    on `midiToSequence` and `midiToNoteStream`.
  - `quantizeMidi` now snaps those events with the notes.
- **Audio analysis.**
  - Beats and timing: `trackBeats` and `detectTempo`, `quantizeToBeats` for
    snapping to a drifting tempo, and `hpss` to separate harmonic and
    percussive sound.
  - Harmony and structure: `detectAudioChords` builds a beat-aligned chord
    timeline, `detectAudioKey` and `detectAudioModulations` find the key and
    its changes, and `analyzeStructure` labels song sections.
  - Tuning: `estimateTuning` finds the reference pitch, and `fitTunings`
    measures the fit to tuning systems.
  - Melody and transcription: `extractMelody` follows the melody of a full
    mix, and `transcribePolyphonic` is experimental.
  - Files and sound: `parseWav`, `writeWav`, `toMono`, `resample`, and the
    `renderStream` synth.

These changes fix wrong or useless answers from earlier versions:

- `detectChord` now returns the best ranked reading. Inversions come back
  as slash chords (`E G C` gave `Em#5` and now gives `C/E`), and a chord
  with its fifth left out now reads (`C E B` gave `null` and now gives
  `Cmaj7(no5)`).
- Bad note input now throws a message that names the problem. Before,
  `Note.from(60)` printed `undefined4` and `detectChord([60, 64, 67])`
  returned `null`; MIDI numbers are now accepted.
- `scaleDegree("C major", "E")` returns 3. It used to crash.
- A chord built from intervals that match no single quality now prints its
  nearest symbol: C, E, and B print as `Cmaj7(no5)` instead of
  `C4,E4,B4`. Voicings that double a pitch class (C4 E4 G4 C5) still print
  their note names.
- ABC tunes with several voices (`V:`) now read with the voices sounding
  together. Before, each voice was played after the one before it.
- MIDI track names longer than 127 bytes, or written outside Latin-1, now
  round-trip correctly.
