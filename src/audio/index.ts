/**
 * The audio module: dependency-free DSP over caller-provided sample buffers —
 * a radix-2 FFT and STFT, monophonic (YIN) pitch detection, FFT and
 * constant-Q chroma, spectral-flux onset detection, and transcribers that
 * turn audio into symbolic note streams.
 *
 * The library never captures audio; a client app obtains samples (e.g. from the
 * Web Audio API, or `parseWav`) and passes them in. Analysis covers tempo and
 * beats, harmonic/percussive separation, chords, key, song structure,
 * tuning, the main melody of a mix, and an experimental template-based
 * polyphonic transcriber; `renderStream` and `writeWav` go the other way.
 */

export * from "./fft.js";
export * from "./pitch.js";
export * from "./chroma.js";
export * from "./cqt.js";
export * from "./onset.js";
export * from "./transcribe.js";
export * from "./stft.js";
export * from "./hpss.js";
export * from "./beat.js";
export {
  type BeatChromaOptions,
  type BeatChromaSpan,
  type ChromaFrames,
  type ChromaFramesOptions,
  beatChroma,
  chromaFrames,
} from "./beat-chroma.js";
export * from "./audio-key.js";
export * from "./structure.js";
export * from "./audio-chords.js";
export * from "./wav.js";
export * from "./resample.js";
export * from "./peaks.js";
export * from "./melody.js";
export * from "./synth.js";
export * from "./tuning-detect.js";
export * from "./polyphonic.js";
