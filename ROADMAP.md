# Roadmap

Where the library is and where it's going. The work is organized into phases,
each shippable on its own; no dates, just order.

## Shipped (3.0)

- Spelled pitch model: notes keep letter, accidental, and octave; correct
  enharmonics, interval spelling, and key signatures.
- Notes, intervals (spelled + generic), transposition.
- Scales: 46 templates, modes, detection from a set of notes.
- Chords: 32 qualities, symbol parsing, detection, voicings (drop2/drop3/spread).
- Keys: signatures, diatonic chords, Roman numerals both directions,
  progression parsing, relative/parallel.
- Tuning: pluggable system with equal temperaments, Pythagorean, meantone, Just
  Intonation, custom cents/ratio tables, and Scala (`.scl`) import.
- Analysis: Krumhansl–Schmuckler key detection, chord-over-time, cadence
  detection, pitch-class set theory.
- MIDI: Standard MIDI File read/write, tick/second conversion.
- Audio (dependency-free DSP over sample buffers): FFT, YIN pitch detection,
  chroma, spectral-flux onset detection.
- Packaging: ESM + CJS, full types, nine tree-shakable entry points, zero
  runtime dependencies, provenance on publish.
- Docs site (Astro + Starlight + Tailwind) with guides and a TypeDoc API
  reference; end-to-end tested against the built package.

## Phase 1 — Open the API

Nothing in the library should require constructing a class instance, and no
value should be a dead end.

- [x] Parse interval names (`"P5"`, `"-m3"`) the way note names parse today.
- [x] Numbers as a first-class path: transpose by a bare semitone count,
      intervals from a semitone count with a sensible default spelling, scale
      and chord templates from semitone patterns like `[0, 4, 7]`, and
      diatonic movement — "up two scale steps" — within any scale. Spelling
      stays automatic (with a sharp/flat preference) when numeric values come
      back out as names.
- [x] Accept a symbol string or a plain object anywhere a chord, scale, or key
      is expected, the way note functions already take `"C#4"` or
      `{step, alteration}`.
- [x] Free-function equivalents of the class methods.
- [x] `transpose` for Scale, Chord, and Key, plus a bulk transpose for arrays
      of notes.
- [x] `toJSON`/`fromJSON` round-trips for Note, Scale, Chord, and Key.
- [x] A `frequency` getter on Note; analysis functions accept plain note
      objects, not only Note instances.
- [x] Ranges: generate runs of notes between two pitches, chromatic or
      filtered through a scale.
- [x] Test infrastructure: doctests that execute every `@example` block in the
      source, differential tests against a reference implementation
      (dev-dependency only, never shipped), and a benchmark suite.

## Phase 2 — Dictionaries and detection

Recognize what musicians actually write.

- [x] Grow from 32 chord qualities and 46 scales to 108 and 92, generated
      from one source of truth and tested against a corpus of real-world
      chord symbols.
- [x] Pitch-class sets as 12-bit masks, so detection and subset queries
      ("which scales contain these notes") are single integer operations.
- [x] Scale detection matches subsets, not only exact note counts.
- [x] Key-aware enharmonic respelling (the current simplifier ignores
      context).

## Phase 3 — Harmony everywhere

Answer harmony questions in any key or scale, not only major and minor.

- [x] Diatonic chords for each degree of any scale template.
- [x] Deeper keys: tonic/subdominant/dominant labels, secondary dominants with
      their related ii chords, tritone substitutes, and natural/harmonic/
      melodic variants for minor keys.
- [x] A standalone roman-numeral module with round-trip parsing.
- [x] Progressions: roman-numeral and symbol parsing (including `N.C.` slots),
      a library of named progressions (12-bar blues, ii–V–I, …), per-step
      function labels, and next-chord suggestion.
- [x] Modulation detection in the analysis layer.

## Phase 4 — Voice leading and transforms

Connect chords the way arrangers do.

- [x] Voice leading: initial voicings, minimal-motion connection between
      chords with parallel-fifth/octave rejection and sensible doubling, and
      voicing a whole progression in one call.
- [x] Chord-scale matching ranked with avoid-note awareness.
- [x] Neo-Riemannian P/L/R operations, chromatic mediants, and negative
      harmony.

## Phase 5 — Rhythm and meter

Give time the same footing as pitch.

- [x] Time signatures, note-value durations, dots, and tuplets.
- [x] Beat/subdivision helpers and quantization for the analysis and MIDI
      layers.
- [x] Surface time-signature meta events when reading MIDI files (tempo
      already is).

## Phase 6 — Notation and audio depth

Get music in and out in more forms.

- [x] MusicXML and/or ABC export from notes, chords, and scales.
- [x] Pitch tracking over time: a monophonic melody transcriber built on the
      existing YIN + onset pieces, and a constant-Q option for chroma.
- [x] Tuning presets (common maqamat, ragas, gamelan slendro/pelog),
      tempered-versus-just comparison, and retuning a MIDI file.

## Phase 7 — Docs that play

- [x] Runnable examples in the guides — edit the code, hear or see the result —
      using the library directly in the browser.
- [x] A migration guide from 2.x, verified by execution.

## Phase 8 — Close the gaps

Nothing a musician can do in another theory library should be missing here,
and the paths everyone hits should be the fastest ones.

- [x] Interval arithmetic completed: inversion, simplification of compounds,
      subtraction, stacked fifths, and a list of the simple interval names.
- [x] Notes: transposition around the circle of fifths (keeping the circle's
      spelling, so six fifths up is F# and six down is Gb), plus sorting by
      sounding pitch with and without duplicates.
- [x] A `collection` module for the array work music code keeps redoing:
      numeric ranges, rotation, permutations, shuffling, compaction.
- [x] Pitch-class sets gained rotations (the modes of a set), snapping a MIDI
      note to the nearest set member, and walking a set as a scale by step or
      by degree.
- [x] Relating modes: the interval between two modes of one parent, and
      re-rooting a mode onto the tonic that shares its notes.
- [x] Subset and superset queries over the dictionaries, for scales and chord
      qualities alike — what a scale widens into, what it narrows to.
- [x] Rhythm patterns: Euclidean distribution, inter-onset construction, hex
      shorthand both ways, rotation, and weighted or plain randomness.
- [x] Named voicing dictionaries — rootless left-hand jazz shapes and triad
      inversions — realised on any root.
- [x] ABC import to match the export: single pitches, and whole tunes with
      their header fields, honouring ABC's measure-accidental rule.
- [x] **Open dictionaries.** Chord qualities and scale templates can be
      registered, removed, and reset at runtime, and everything derived from
      them — symbol parsing, detection, chord-scale matching, Roman numerals —
      picks the change up immediately rather than caching a stale table.
- [x] Tunings addressable by name: a registry with the same shape as the chord
      and scale dictionaries (`registerTuning`, `getTuning`, `tuningNames`,
      remove/reset, version counter), seeded with 34 built-ins, so an app can
      store a user's tuning choice as a string. Every tuning-taking function
      accepts a name wherever it accepts an object.
- [x] Speed: memoized note and interval parsing, mode relations computed on
      pitch-class offsets instead of constructed scales, and chord-scale
      ranking that scores from masks and builds only the scales it returns.

## Phase 9 — Sequencing and interchange

Everything upstream answers "what notes"; this phase answers "when", and
closes the one interchange gap left open.

- [x] A `sequence` module timed in quarter-note beats: melodies from pitches
      and durations (or a rhythm pattern), streams combined in time
      (concat, merge, shift, loop), arpeggios and strums, comped
      progressions (Roman numerals to voice-led hits in one call), bass
      lines (roots, root–fifth, deterministic walking with chromatic
      approaches), groove (swing as a piecewise time warp, meter-aware
      accents, reproducible humanize, gate), the motif transforms of
      counterpoint (retrograde, spelled chromatic and tonal inversion,
      augmentation/diminution, the classical diatonic sequence), and song
      form expanded over named parts.
- [x] Exact conversions out of beat time: to MIDI files (beats are ticks
      over PPQ — no tempo rounding), to notation `Score`s (chords grouped,
      gaps as rests, triplets preserved), and back in from MIDI.
- [x] MusicXML import to match the export: `score-partwise` and
      `score-timewise`, spelled pitches, chords, ties merged across
      barlines, multiple voices via backup/forward, multiple parts, and the
      front matter — title, key, time signature, tempo — with a
      dependency-free XML reader underneath.
- [x] ABC import finishes what the Phase 8 reader started: durations
      against the unit note length, broken rhythms, rests as gaps, tuplet
      groups, chords, the tempo field, and ties merged across barlines — so
      an ABC tune, like MusicXML and MIDI, lands as a beat-timed stream.
- [x] The trims arrangers reach for: slicing a beat window out of a stream
      (truncated at the edges, re-zeroed so it loops), and velocity ramps —
      the crescendo mark as a groove function.

## Phase 10 — Deep cuts

Time that bends, drums, and the analysis classroom's remaining chapters.

- [x] Tempo maps: a MIDI file keeps every tempo event, writes them all
      back, and integrates them to seconds; the sequence layer speaks the
      same map in beats — `sequenceSeconds` through a ritardando,
      `sequenceToMidi` stamping real tempo changes, `midiTempoMap` reading
      them back out.
- [x] Set theory completed: inversion, complement, normal form, prime form
      (Rahn's convention), interval-class vectors on masks, and the Forte
      catalog — all 224 set classes named, z-mates included.
- [x] Counterpoint checking: parallel and direct fifths and octaves, voice
      crossing, and voice overlap between two lines, each issue timed and
      pinned to its notes.
- [x] Drum tracks: the General MIDI percussion map by name, and
      drum-machine grids (`"x..X"` strings, or any rhythm pattern) laid
      onto channel-9-ready streams.
- [x] Twelve-tone rows: the forty-eight forms, the matrix, and naming
      which form a passage states.

## Phase 11 — Recognition, lead sheets, and audio (3.3.0)

Name any sound a chord chart or a recording throws at the library, and write
the result back out as something a musician can read and play. Ships as one
release. Three items fix wrong answers (marked **fix**); nothing else changes
existing behaviour.

**Chord symbols**

- [x] Slash chords: `C/E`, `Csus2/G`, `Cadd9/G` parse, and `Chord` gains a
      `bass`. Today every one of these throws.
- [x] Omissions on any quality: `Dmaj7no5`, `C9(no3)`, `C7omit3`.
- [x] Parenthesised alterations: `C7(b9,#11)`, `Cm(maj7)`, `C7(#5)`.
- [x] Building methods — `.omit(5)`, `.add(9)`, `.alter("#5")`, `.sus(4)`,
      `.withBass("E")` — each returning a new chord with the right symbol.
- [x] `simplifyChord`: `Cmaj9#11` → `Cmaj7` → `C`, for beginner charts.
- [x] The real-world chord corpus gains slash, omit, and parenthesised
      symbols, so this class of gap fails CI from now on.

**Chord recognition**

- [x] `detectChords`: ranked readings of any set of notes, each with root,
      quality, bass, omitted tones, added tones, and a confidence — `C E G A`
      gives both `C6` and `Am7/C`. Options for exact matches only and a
      preferred root; sets that are not chords are named by
      `detectSonority` (with their Forte name).
- [x] **fix:** `detectChord` returns the top reading, so `E G C` is `C/E`
      (not `Em#5`) and `C E B` is `Cmaj7(no5)` (not `null`).
- [x] MIDI numbers are spelled for the chord they form: 70 inside a C7 is
      B♭, not A♯.
- [x] Comparing notes to a chord: which tones are present, missing, added,
      or altered.
- [x] Named sonorities outside stacked thirds: the Italian, French, and
      German augmented sixths (labelled as such in a key), the split-third
      chord, quartal and quintal stacks, the So What chord, the Viennese
      trichord, the Petrushka chord, the mystic chord, the dream chord, and
      tone clusters. Sets with no established name get their Forte name.
- [x] Weighted input: the same scorer takes pitch-class weights as well as
      exact notes, so audio chroma and MIDI share one recogniser.

**Input handling**

- [x] MIDI numbers work anywhere a note does — `Note.from(60)`,
      `detectChord([60, 64, 67])`, `scalesContaining`, `detectKey` — and come
      back properly spelled. Pitch classes 0–11 work wherever only pitch
      classes matter.
- [x] **fix:** no silent garbage. Today `Note.from(60)` prints `undefined4`
      and `detectChord([60, 64, 67])` returns `null`. Every entry point
      checks its input at runtime and throws a message naming the problem,
      so JavaScript callers without types get the same protection.

**Keys and the circle of fifths**

- [x] `keyFromSignature(n)`: -3 → E♭ major / C minor.
- [x] Enharmonic keys (C♯ ↔ D♭), with the practical spelling suggested for
      theoretical keys (G♯ major → A♭ major).
- [x] `circleOfFifths()`, neighbouring keys, the distance between two keys,
      and closely related keys.
- [x] Nashville number charts, formatted and parsed.

**Harmony analysis**

- [x] Chromatic chords labelled: borrowed chords, applied dominants and
      leading-tone chords (V/V, vii°/ii), tritone substitutes, the
      Neapolitan, augmented sixths.
- [x] A short plain-language reason with each label ("♭VII borrowed from
      the parallel minor").

**Scales and dictionaries**

- [x] Chinese modes: the five pentatonic modes (gong, shang, jue, zhi, yu)
      and their heptatonic forms in the qingyue, yayue, and yanyue systems,
      with pinyin and Chinese-character aliases.
- [x] Tags on every chord and scale (pentatonic, bebop, symmetric, Chinese,
      Japanese, blues, altered, sus, …), filtering by tag, and tags on
      registered types.
- [x] Scale search by degree ("has a ♭3 and a ♯4"), and a note's degree in
      every scale that contains it.

**Notes and intervals**

- [x] Every spelling of a pitch, double sharps and flats included.
- [x] Interval candidates from a semitone count: 6 → A4 and d5.
- [x] Augment or diminish an interval (M3 → A3, P5 → d5), and test whether
      one is perfect.
- [x] `String(interval)` gives `M3`, not `[object Object]`.
- [x] **fix:** `scaleDegree("C major", "E")` returns 3 instead of crashing.
- [x] Seeded random notes, intervals, chords, and scales in a range, for ear
      trainers and exercises.

**Notation**

- [x] Chord symbols in scores: MusicXML `<harmony>` and ABC `"Cmaj7"`
      annotations, read and written — what makes a lead sheet possible.
- [x] Several parts and voices in the score model: melody with tab, melody
      with bass, piano left and right hand.
- [x] Key, time-signature, and tempo changes mid-score; rehearsal and
      section marks; lyrics.
- [x] A tab staff in MusicXML, and plain-text tab.

**MIDI**

- [x] Program changes read and written per track and channel, so a backing
      track plays bass on bass and drums on drums.
- [x] The sustain pedal (CC64) applied with `applySustain` or
      `sustain: true` on the MIDI-to-stream converters, so piano
      performances analyse with their real note lengths; every controller is
      kept and written back.
- [x] Key-signature, marker, and lyric events, and every time-signature
      change rather than only the first.

**Fretted instruments**

- [x] A fretboard model: guitar (standard, drop D, DADGAD, 7-string), bass,
      ukulele, any custom tuning, capo.
- [x] Tab fingering: a playable string and fret for every note, keeping hand
      movement small.
- [x] Chord shapes for any chord symbol on any fretted instrument, ready to
      draw as chord diagrams.
- [x] Capo and key suggestions that make a song easiest to play.

**Audio**

- [x] Tempo estimation, beat tracking, downbeats, and a meter estimate.
- [x] Quantizing to detected beats, for a grid whose tempo drifts.
- [x] A beat-aligned, smoothed chord timeline from audio.
- [x] Key and key changes from audio.
- [x] Harmonic/percussive separation, to analyse chords, key, and melody
      without the drums.
- [x] The predominant melody of a full mix.
- [x] Tuning detection: the reference pitch (A=432, 440, a detuned tape) and
      how far a recording sits from 12-tone equal temperament.
- [x] Song structure: the sections of a recording.
- [x] Polyphonic transcription from harmonic templates, with no trained
      model; marked experimental.
- [x] Mono downmix, resampling, WAV read and write, and a simple synth that
      renders a note stream to samples.

**Testing**

- [x] A question corpus: real questions ("what chord is E G C?", "what key
      has three flats?"), each answered with the call a newcomer would write
      first. It catches features that exist but are hard to reach, or that
      answer wrongly when called the obvious way.

## Phase 12 — Hardening (3.4.0)

Building the MCP server on 3.3.0 turned up wrong answers that the test suite
had let through. Phase 12 fixes them and adds the test layers that would
have caught them. TESTING.md describes the layers, and the rules they came
from.

**Fixes**
- [x] Audio: the beat tracker missed an attack at the very start of a
      recording, and dropped beats wherever a chord rang without a new
      attack. Chord detection then lost the first and last chords. Beats now
      cover the whole stretch that has sound, and so does the chord timeline.
- [x] Roman numerals:
      - `chordToRoman` ignored a slash chord's bass and every inversion.
      - Minor sixth chords printed as `iv6`, which reads as Fm/Ab.
      - The Italian sixth printed as `bVIIt+6`, which doesn't parse.
      - G♯dim in A minor read back as Gdim.
      - Three functions labelled some chords three different ways.

      Every label now round-trips, and the three agree.
- [x] Voice leading: no two voices on one pitch unless nothing else fits.
- [x] `chordFunction` no longer throws on chords with tones left out.

**Better answers**
- [x] `detectProgressionKey`: the key of a chord progression, read from what
      the chords do. It's right on all 144 test progressions, where a
      weighted note count gets about five in six. `analyzeHarmony` and
      `detectAudioKey` use it. Audio key accuracy went from 54% to 83% on the
      test recordings.
- [x] `chordToRoman(chord, key, { applied: false })` reads chromatically
      (`VI7`, not `V7/ii`).

**Speed**
- [x] `chordShapes` is 3.5× faster, and `suggestCapo` 4× faster. Results
      are byte-identical on 426 cases.
- [x] `segmentChords` and `analyzeHarmony` are linear in the number of
      notes instead of quadratic: 8,000 notes take under 20 ms, down from
      about 850 ms. A test fails if the growth turns quadratic again.

**Testing**
- [x] An exhaustive consistency suite (`src/consistency.test.ts`): every
      quality, root, inversion and key, cross-checked and round-tripped.
- [x] Accuracy floors for audio chords, audio key and progression key, on
      known music in every key.
- [x] Tests that used to pin wrong answers now assert the theory.

## Not planned

- Audio capture, and polyphonic transcription with a trained model. These
  need platform APIs or model weights and belong in the app that feeds notes
  into this library, which keeps the core dependency-free. (Template-based
  polyphonic transcription is in Phase 11.)
- A command-line tool. An MCP server, as its own package after 3.3.0, covers
  agents and non-JavaScript callers.
- Piano-key numbers as the core model. Spelled pitches stay the core because
  spelling and non-12-TET tunings depend on them; numbers are accepted as
  input instead.
- Invented names for unnamed pitch-class sets. Forte names are the standard.

Have a request or a correction? Open an issue:
https://github.com/Zachacious/MusicTheoryJS/issues
