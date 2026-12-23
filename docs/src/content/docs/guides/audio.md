---
title: Audio (DSP)
description: "Dependency-free audio analysis: tempo and beats, chords and key from a recording, song structure, harmonic/percussive separation, tuning detection, melody from a full mix, transcription, WAV files, and a synth."
---

MusicTheoryJS includes a **dependency-free DSP toolkit** for turning audio
into music: a radix-2 FFT and STFT, pitch detection and melody
transcription, FFT and constant-Q chroma, onset detection — and, for whole
recordings, tempo and beat tracking, harmonic/percussive separation, a
chord timeline, key and key changes, song sections, tuning detection, the
melody of a full mix, and an experimental polyphonic transcriber. WAV files
read and write, and a small synth renders streams back to samples.

::: info The library never captures audio
It operates on **sample buffers you pass in** — typically a `Float32Array` you
obtained from the Web Audio API (`AnalyserNode`/`AudioBuffer`), a decoded file,
or a recording (`parseWav` reads WAV files). Audio capture is the client
app's job, and so is running a trained transcription model if you need one;
feed its notes in as [`NoteEvent`s](/guides/analysis/).
:::

## Pitch detection (monophonic, YIN)

`detectPitch` estimates the fundamental frequency of a single-voice frame;
`detectNote` spells it as the nearest `Note`.

```ts
import { detectPitch, detectNote } from "musictheoryjs";

// samples: Float32Array from the Web Audio API; sampleRate e.g. 44100
detectPitch(samples, 44100);              // frequency in Hz, or null if unpitched
detectNote(samples, 44100)?.toString();   // "A4"

// Tune the search range and strictness
detectPitch(samples, 44100, {
  minFrequency: 80,
  maxFrequency: 1200,
  threshold: 0.15,
});
```

## Melody transcription

`transcribeMelody` turns a monophonic recording into a
[`NoteStream`](/guides/analysis/): YIN pitch-tracks frame by frame, an RMS gate
drops silence, spectral-flux onsets separate repeated notes, and blips shorter
than `minNoteDuration` are discarded. `trackPitch` exposes the raw
frame-by-frame track (vibrato, glides, tuning drift) when you want the curve
rather than notes.

```ts
import { transcribeMelody, trackPitch, analyzeHarmony } from "musictheoryjs";

const notes = transcribeMelody(samples, 44100);
notes.map((e) => e.pitch.toString());   // ["A4", "C5", …] with starts/durations
analyzeHarmony(notes);                   // straight into the analysis layer

trackPitch(samples, 44100);              // [{ time, frequency, rms }, …]
transcribeMelody(samples, 44100, {
  minNoteDuration: 0.1,                  // ignore anything shorter
  silenceThreshold: 0.02,                // RMS gate
  prefer: "flat",                        // spell detected notes with flats
});
```

Strictly monophonic — one voice at a time. For the melody of a full mix use
[`extractMelody`](#the-melody-of-a-full-mix), and for several notes at once
the experimental [`transcribePolyphonic`](#polyphonic-transcription-experimental).

## Chroma (pitch-class profile)

A chromagram folds the spectrum onto the 12 pitch classes — a tuning-robust
summary of "how much of each pitch class" is present. It feeds naturally into
key detection.

```ts
import { chromagram, detectKey } from "musictheoryjs";

const chroma = chromagram(samples, 44100); // Float64Array(12), normalised
chroma.indexOf(Math.max(...chroma));        // dominant pitch class (0 = C)

// Use it as weights for key detection
detectKey([...chroma]);
```

### Constant-Q chroma

The FFT spaces bins linearly in Hz, which blurs neighbouring semitones in the
bass. The constant-Q variant keeps one bin per semitone at every octave, so
low notes resolve cleanly:

```ts
import { cqt, cqtChroma } from "musictheoryjs";

cqtChroma(samples, 44100);              // Float64Array(12), sharper in the bass
cqt(samples, 44100);                    // the raw 84 log-spaced bins (C1 up)
cqt(samples, 44100, { binsPerOctave: 24, octaves: 5 }); // quarter-tone bins
```

## Onset detection

`detectOnsets` finds note/percussive onsets via spectral flux and returns their
times in seconds:

```ts
import { detectOnsets, spectralFlux } from "musictheoryjs";

detectOnsets(samples, 44100);                       // [0.51, 1.02, 1.48, …]
detectOnsets(samples, 44100, { frameSize: 2048, hop: 512, sensitivity: 2 });

spectralFlux(samples, { frameSize: 1024, hop: 512 }); // the raw novelty curve
```

## The FFT directly

```ts
import { fft, magnitudeSpectrum, nextPow2, hann } from "musictheoryjs";

magnitudeSpectrum(samples); // Float64Array — bin i ↔ i·sampleRate/fftSize
nextPow2(1000);             // 1024

// Or the in-place complex transform
const re = Float64Array.from(samples);
const im = new Float64Array(re.length);
fft(re, im);
```

## WAV files, mono, and sample rates

```ts
import { parseWav, writeWav, toMono, resample } from "musictheoryjs";

const { sampleRate, channels } = parseWav(bytes); // 8/16/24/32-bit PCM or float
const mono = toMono(channels);
const at22k = resample(mono, sampleRate, 22050);  // band-limited (windowed sinc)
writeWav([mono], sampleRate, { encoding: "pcm24" }); // a Uint8Array
```

## Tempo and beats

`trackBeats` estimates the tempo, places beats with a dynamic-programming
tracker (it follows tempo drift), and guesses downbeats and the meter.

```ts
import { trackBeats, detectTempo, quantizeToBeats, transcribeMelody } from "musictheoryjs";

const track = trackBeats(samples, sampleRate);
track.bpm;              // for example 120.1
track.beats;            // beat times in seconds
track.downbeats;        // the beats that start bars
track.meter;            // a guess: 4/4, 3/4, or 6/8
detectTempo(samples, sampleRate).candidates; // with half- and double-time readings

// A seconds-timed transcription, snapped to the detected beats:
quantizeToBeats(transcribeMelody(samples, sampleRate), track.beats, { subdivisions: 4 });
```

The beats cover the whole stretch that has sound, from the first attack to
where the last note dies away. A chord that rings for a bar without a new
attack still has its beats, placed at the tracked tempo. Fast tempi can come
back at half time (the double-time reading is in `candidates`), and 6/8
below about 85 dotted-quarter beats per minute reads as 3/4.

## Drums apart from pitched sound

`hpss` splits a signal into harmonic and percussive parts with median
filtering (Fitzgerald 2010). Chords, key, and pitch work best on the
harmonic part; most analysis functions take `harmonic: true` to do it for
you.

```ts
import { hpss } from "musictheoryjs";

const { harmonic, percussive } = hpss(samples, sampleRate);
```

## Chords from a recording

`detectAudioChords` scores beat-aligned chroma against chord templates and
smooths the result over time, so a passing tone doesn't flip the chord for
one beat. A strong low register gives a slash bass.

```ts
import { detectAudioChords } from "musictheoryjs";

detectAudioChords(samples, sampleRate, { harmonic: true }).map((s) => [s.start, s.symbol]);
// for example [[0, "G"], [2.01, "D/F#"], [4.02, "Em"], [6.02, "C"], …]
```

The timeline runs from the first sound to the last, including a chord that
starts before the first beat or rings after the last one. Options: your own
`beats` (used exactly as given, so only the spans between them are
labelled), the `qualities` to choose from (by default the vocabulary chroma
can tell apart: triads, sevenths, sus), `changePenalty` (higher gives
fewer, longer chords), and `noChordScore`. Silence and drums
come back as `"N.C."`. The same scorer works on any twelve pitch-class
weights through `detectChordsFromWeights`.

## Key, key changes, and song sections

```ts
import { detectAudioKey, detectAudioModulations, analyzeStructure } from "musictheoryjs";

detectAudioKey(samples, sampleRate)[0].key.toString();  // for example "G major"
detectAudioModulations(samples, sampleRate);            // key segments in seconds
analyzeStructure(samples, sampleRate).sections.map((s) => s.label); // for example ["A", "B", "A", "C"]
```

`detectAudioKey` combines two readings. One is the chroma profile: how much
of each pitch class sounds. The other is the chord timeline put through
`detectProgressionKey`, which reads the key from what the chords do. The
chords count three times as much, because note counts alone misread many
progressions. Pass `harmony: false` for the profile only; it is faster, and
the right choice for a single melodic line.

Structure comes from a self-similarity matrix of beat chroma and a novelty
curve (Foote 2000); repeated sections share a label. It assumes the harmony
changes between sections.

## Tuning: reference pitch and temperament

`estimateTuning` finds the reference pitch a recording was tuned to and how
far each pitch class sits from equal temperament; `fitTunings` ranks tuning
systems by how well they explain the pitches.

```ts
import { estimateTuning, fitTunings } from "musictheoryjs";

estimateTuning(samples, sampleRate).referenceA4; // 432.0 for an A=432 recording
fitTunings(samples, sampleRate, ["12-TET", "Just", "24-EDO"], { tonic: 0 })[0].tuning.name; // tonic: pitch class (0 = C)
```

The reference is reported within half a semitone of 440, so a recording a
semitone flat (A=415) reads as being in tune a semitone lower.

## The melody of a full mix

`extractMelody` follows the predominant line through accompaniment with a
salience-based pitch tracker (in the spirit of Salamon and Gómez's
Melodia), then segments it into notes — the same stream shape
`transcribeMelody` returns for a solo line.

```ts
import { extractMelody, trackMelody } from "musictheoryjs";

extractMelody(samples, sampleRate);  // [{ pitch, start, duration }, …] in seconds
trackMelody(samples, sampleRate);    // frame by frame: { time, frequency | null, salience }
```

## Polyphonic transcription (experimental)

`transcribePolyphonic` finds several notes at once by estimating
fundamentals jointly and subtracting their harmonics (after Klapuri 2006),
with no trained model. It does well on clean, sustained tones and makes
octave and missed-note errors on dense real-world mixes.

## Rendering streams to audio

```ts
import { renderStream, writeWav, melody } from "musictheoryjs";

const samples = renderStream(melody(["C4", "E4", "G4"], "q"), { sampleRate: 44100, tempo: 100, waveform: "triangle" });
writeWav([samples], 44100); // a playable .wav
```

Pass a `tuning` to render microtonal streams at their tuned frequencies.

## How accurate is it?

Audio analysis is statistical, so the test suite measures it rather than
checking examples. It renders I–vi–ii–V and i–iv–V–i in all 24 keys with the
built-in synth and a bass line, and requires at least:

| | Measured | CI floor |
|---|---|---|
| Chords (root and major/minor) | 93.8% | 90% |
| Key, chords and profile combined | 83.3% | 80% |
| Key, profile only (`harmony: false`) | 54.2% | — |

These are clean synthetic recordings. Real recordings with drums, vocals and
reverb score lower; `harmonic: true` helps by separating out the drums
first. The floors stop a change that makes the analysis worse from passing
CI.

## From audio to the rest of the library

`transcribeMelody` is the assembled pipeline — its output plugs straight into
[`analyzeHarmony`](/guides/analysis/), [`quantizeStream`](/guides/rhythm/),
[`noteStreamToMidi`](/guides/midi/), or the
[notation exporters](/guides/notation/), and `extractMelody` and
`transcribePolyphonic` return the same stream shape. For dense polyphonic
recordings, a trained model in your app does better than the experimental
transcriber — pass its notes in and the theory side stays the same.

## Try it live

Synthesize a two-note melody in code, transcribe it back, and hear the result:

```ts live
const sr = 44100;
const tone = (f, n) =>
  Float64Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * f * i) / sr));
const audio = new Float64Array([...tone(440, 11025), ...tone(523.25, 11025)]);
const notes = transcribeMelody(audio, sr);
log(notes.map((e) => e.pitch.toString()));
play(notes);
```
