# Testing

`bun test` runs everything below, and CI runs it on every push alongside
lint, typecheck, the build, and the ESM, CommonJS and type end-to-end
checks. Each layer catches a kind of bug the others miss.

## The layers

| Layer | Where | What it catches |
|---|---|---|
| Unit tests | `src/**/*.test.ts` | A function's behaviour on chosen cases and its error paths |
| Doc examples | every `@example`, README, Agent Skill, `ts live` guide fences (`src/doctest.test.ts`) | Docs that drift from the code: each `// =>` is asserted |
| Exhaustive consistency | `src/consistency.test.ts` | Bugs at the seams between modules, on every combination |
| Accuracy floors | `src/audio/accuracy.test.ts`, `src/analysis/progression-key.test.ts` | Analysis that gets worse, measured on known ground truth |
| Regression corpus | `src/regression.test.ts`, `src/questions.test.ts` | Bugs that were fixed once, and questions a newcomer would ask |
| Golden comparisons | run during optimisation (see below) | Speed work that quietly changes results |
| Benchmarks | `bun run bench`, `bun run bench:vs` | Speed regressions (run by hand, not in CI) |

### Exhaustive consistency

Example tests check the cases someone thought of. The consistency suite
checks every combination: every chord quality on every root (both spellings
of each black key), in every inversion, in six keys. It then requires the
library's functions to agree with each other and to round-trip:

- `romanToChord(chordToRoman(c))` is `c` (about 40,000 cases).
- `parseRomanNumeral(symbol).symbol` is `symbol`.
- `figuredRoman` and `chordToRoman` agree wherever both apply.
- No label for a root-position chord parses as an inversion.
- `Chord.from(String(c))` is `c`, and transposing up then down returns `c`.
- Every chord that recognition returns, including ones with tones left out,
  analyzes in every key without throwing.
- Voice leading never puts two voices on one pitch when anything else fits.

Add to it when two functions should agree, or an operation should undo
another.

### Accuracy floors

Audio analysis and key estimation are statistical, so these tests do not
ask for perfect answers. They render or build known music in every key and
require a measured share of right answers:

| Measure | Measured | Floor |
|---|---|---|
| `detectProgressionKey` on 144 progressions | 100% | 100% |
| `detectAudioChords`: root and major/minor | 93.8% | 90% |
| `detectAudioKey` | 83.3% | 80% |

Raise a floor when the analysis improves. Never lower one to make a change
pass; fix the change.

## Rules that keep bugs out

These came from real bugs. Each was found only once a test checked the
general property instead of a hand-picked case.

1. **Assert the right answer, not "no error".** A test that only checks a
   result is non-empty, or that every item is one of a few values, passes
   when half the answer is missing. One such test let audio chord detection
   drop the first and last chords of a recording.
2. **Never pin a wrong answer.** A test written by copying current output
   locks a bug in: one test asserted that an inverted C chord reads as `I`
   instead of `I6`. Work the expected value out from theory, not from the
   code.
3. **When a feature lands, run it through every function that consumes it.**
   Slash chords arrived in 3.3.0, but the Roman numeral functions still read
   inversions the old way and dropped the bass. The consistency suite now
   feeds slash chords, omissions and inversions to every analysis.
4. **Cover both spellings.** A test using only flat roots missed that G♯dim
   in A minor read back as Gdim.
5. **Test the edges of a signal or a sequence.** Click tracks have an attack
   on every beat, so the beat tracker's edge trimming never showed; held
   chords exposed it.
6. **Optimise against a golden file.** Before speeding up a function, save
   its output on a broad input set, and require byte-identical output
   after. `chordShapes` and `segmentChords` were sped up 3–4× this way with
   no change in results.
