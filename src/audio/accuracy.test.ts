/**
 * Audio analysis measured against ground truth.
 *
 * Audio analysis is statistical, so these tests do not ask for perfect
 * answers. They render known progressions with the built-in synth (chords
 * plus a bass line, in every key) and require the analysis to get at least a
 * measured share of them right. A change that makes the analysis worse fails
 * CI even when every example test still passes. The floors sit a little
 * under the accuracy measured when they were set; raise them as the analysis
 * improves, never lower them to make a change pass.
 */
import { describe, expect, test } from "bun:test";
import {
  type Chord,
  Key,
  type KeyEstimate,
  bassline,
  compChords,
  detectAudioChords,
  detectAudioKey,
  mergeStreams,
  renderStream,
  romanToChord,
  sequenceSeconds,
  trackBeats,
} from "../index.js";

const SR = 11025;
const TONICS = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "F#",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];
const PROGRESSIONS: [mode: "major" | "minor", numerals: string[]][] = [
  ["major", ["I", "vi", "ii", "V"]],
  ["minor", ["i", "iv", "V", "i"]],
];

/** Four bars at 120 BPM: two seconds per chord. */
function render(chords: readonly Chord[]): Float32Array {
  const comp = compChords(chords, { beatsPerChord: 4 });
  const bass = bassline(chords, { style: "roots", beatsPerChord: 4 });
  return renderStream(sequenceSeconds(mergeStreams(comp, bass), 120), {
    sampleRate: SR,
  });
}

const cases = TONICS.flatMap((tonic) =>
  PROGRESSIONS.map(([mode, numerals]) => {
    const key = Key.from(`${tonic} ${mode}`);
    const chords = numerals.map((n) => romanToChord(n, key));
    return { key, chords, audio: render(chords) };
  })
);

const sameKey = (e: KeyEstimate | undefined, key: Key) =>
  e !== undefined &&
  e.key.tonic.pitchClass === key.tonic.pitchClass &&
  e.key.mode === key.mode;

describe("beats and chords cover the whole recording", () => {
  // C | C | F | G, each chord held 1.8 of its 2 seconds: the attacks land on
  // every fourth beat, and the last chord rings to the end.
  const chords = ["C", "C", "F", "G"].map((c) =>
    romanToChord("I", `${c} major`)
  );
  const audio = render(chords);
  const seconds = audio.length / SR;

  test("trackBeats places beats from the first attack to the end of the sound", () => {
    const { beats } = trackBeats(audio, SR);
    expect(beats[0]).toBeLessThan(0.1);
    expect(beats[beats.length - 1]).toBeGreaterThan(seconds - 1.25);
  });

  test("detectAudioChords labels the first and last chords", () => {
    const segments = detectAudioChords(audio, SR).filter(
      (s) => s.chord !== null
    );
    expect(segments.map((s) => s.symbol)).toEqual(["C", "F", "G"]);
    expect(segments[0]?.start).toBeLessThan(0.1);
    expect(segments[segments.length - 1]?.end).toBeGreaterThan(seconds - 0.25);
  });

  test("beats supplied by the caller are used as given", () => {
    const beats = [2, 2.5, 3, 3.5, 4];
    const segments = detectAudioChords(audio, SR, { beats });
    expect(segments[0]?.start).toBe(2);
    expect(segments[segments.length - 1]?.end).toBe(4);
  });
});

describe("accuracy on rendered progressions in all 24 keys", () => {
  test("chords: root and major/minor right for at least 90% of chords", () => {
    let right = 0;
    let total = 0;
    for (const { chords, audio } of cases) {
      const segments = detectAudioChords(audio, SR);
      chords.forEach((written, i) => {
        const heard = segments.find(
          (s) => s.start <= i * 2 + 1 && s.end > i * 2 + 1
        )?.chord;
        total++;
        if (
          heard &&
          heard.root.pitchClass === written.root.pitchClass &&
          heard.isMinor() === written.isMinor()
        ) {
          right++;
        }
      });
    }
    expect(right / total).toBeGreaterThanOrEqual(0.9);
  }, 120000);

  test("key: right for at least 80% of recordings, and better than the pitch profile alone", () => {
    let withChords = 0;
    let profileOnly = 0;
    for (const { key, audio } of cases) {
      if (sameKey(detectAudioKey(audio, SR)[0], key)) withChords++;
      if (sameKey(detectAudioKey(audio, SR, { harmony: false })[0], key))
        profileOnly++;
    }
    expect(withChords / cases.length).toBeGreaterThanOrEqual(0.8);
    expect(withChords).toBeGreaterThan(profileOnly);
  }, 120000);
});
