import { describe, expect, test } from "bun:test";
import { melody } from "../sequence/stream.js";
import { justIntonation } from "../tuning/historical.js";
import { resample, toMono } from "./resample.js";
import { renderStream } from "./synth.js";
import { trackPitch, transcribeMelody } from "./transcribe.js";
import { type WavEncoding, parseWav, writeWav } from "./wav.js";

/** Every representable step of an integer encoding, plus the extremes. */
function intSamples(bits: number, n: number): Float64Array {
  const scale = 2 ** (bits - 1);
  const out = new Float64Array(n);
  let seed = 7;
  for (let i = 0; i < n; i++) {
    seed = (seed * 48271) % 2147483647;
    const v = Math.floor((seed / 2147483647) * 2 * scale) - scale;
    out[i] = v / scale;
  }
  out[0] = -1;
  out[1] = (scale - 1) / scale;
  out[2] = 0;
  return out;
}

describe("WAV", () => {
  const ints: [WavEncoding, number][] = [
    ["pcm8", 8],
    ["pcm16", 16],
    ["pcm24", 24],
    ["pcm32", 32],
  ];
  for (const [encoding, bits] of ints) {
    test(`${encoding} stereo round-trips bit for bit`, () => {
      const left = intSamples(bits, 500);
      const right = intSamples(bits, 500).reverse();
      const bytes = writeWav([left, right], 22050, { encoding });
      expect(bytes.length).toBe(44 + 500 * 2 * (bits / 8));
      const wav = parseWav(bytes, { float64: true });
      expect(wav.sampleRate).toBe(22050);
      expect(wav.encoding).toBe(encoding);
      expect(wav.channels.length).toBe(2);
      expect(Array.from(wav.channels[0] as Float64Array)).toEqual(
        Array.from(left)
      );
      expect(Array.from(wav.channels[1] as Float64Array)).toEqual(
        Array.from(right)
      );
      // And the re-encoded bytes are identical.
      expect(writeWav(wav.channels, 22050, { encoding })).toEqual(bytes);
    });
  }

  test("16-bit decodes exactly into Float32Array by default", () => {
    const x = intSamples(16, 200);
    const wav = parseWav(writeWav(x, 8000));
    expect(wav.channels[0]).toBeInstanceOf(Float32Array);
    expect(Array.from(wav.channels[0] as Float32Array)).toEqual(Array.from(x));
  });

  test("float32 and float64 store samples unchanged", () => {
    const x = Float32Array.from([0, 0.1, -0.7, 1.5, -2, 1e-9]);
    const f32 = parseWav(writeWav(x, 48000, { encoding: "float32" }));
    expect(f32.encoding).toBe("float32");
    expect(Array.from(f32.channels[0] as Float32Array)).toEqual(Array.from(x));
    const y = Float64Array.from([0, 0.1, -0.7, Math.PI]);
    const f64 = parseWav(writeWav(y, 48000, { encoding: "float64" }), {
      float64: true,
    });
    expect(Array.from(f64.channels[0] as Float64Array)).toEqual(Array.from(y));
  });

  test("integer encodings clamp out-of-range samples", () => {
    const wav = parseWav(writeWav(Float32Array.from([2, -3]), 8000));
    expect(Array.from(wav.channels[0] as Float32Array)).toEqual([
      32767 / 32768,
      -1,
    ]);
  });

  test("skips unknown chunks and reads WAVE_FORMAT_EXTENSIBLE", () => {
    const plain = writeWav(Float32Array.from([0.5, -0.25]), 16000);
    // Rebuild with a LIST chunk and an extensible fmt chunk.
    const list = new Uint8Array([
      ..."LIST".split("").map((c) => c.charCodeAt(0)),
      3,
      0,
      0,
      0,
      1,
      2,
      3,
      0, // pad byte
    ]);
    const fmt = new Uint8Array(8 + 40);
    const v = new DataView(fmt.buffer);
    fmt.set([..."fmt "].map((c) => c.charCodeAt(0)));
    v.setUint32(4, 40, true);
    v.setUint16(8, 0xfffe, true);
    v.setUint16(10, 1, true);
    v.setUint32(12, 16000, true);
    v.setUint32(16, 32000, true);
    v.setUint16(20, 2, true);
    v.setUint16(22, 16, true);
    v.setUint16(24, 22, true);
    v.setUint16(32, 1, true); // sub-format: PCM
    const data = plain.subarray(36);
    const body = new Uint8Array(4 + list.length + fmt.length + data.length);
    body.set([..."WAVE"].map((c) => c.charCodeAt(0)));
    body.set(list, 4);
    body.set(fmt, 4 + list.length);
    body.set(data, 4 + list.length + fmt.length);
    const file = new Uint8Array(8 + body.length);
    file.set([..."RIFF"].map((c) => c.charCodeAt(0)));
    new DataView(file.buffer).setUint32(4, body.length, true);
    file.set(body, 8);
    const wav = parseWav(file.buffer);
    expect(wav.sampleRate).toBe(16000);
    expect(Array.from(wav.channels[0] as Float32Array)).toEqual([0.5, -0.25]);
  });

  test("rejects bad input with a named problem", () => {
    expect(() => parseWav(new Uint8Array(40))).toThrow(RangeError);
    expect(() => parseWav(new Uint8Array(40))).toThrow("RIFF");
    expect(() => parseWav("RIFF" as never)).toThrow(TypeError);
    const bytes = writeWav(Float32Array.from([0]), 8000);
    const noData = bytes.slice(0, 36);
    expect(() => parseWav(noData)).toThrow("no data chunk");
    const odd = bytes.slice();
    new DataView(odd.buffer).setUint16(34, 12, true);
    expect(() => parseWav(odd)).toThrow("bit depth 12");
    const alaw = bytes.slice();
    new DataView(alaw.buffer).setUint16(20, 6, true);
    expect(() => parseWav(alaw)).toThrow("format tag 6");
    expect(() => writeWav([], 8000)).toThrow(RangeError);
    expect(() => writeWav(new Float32Array(1), 0)).toThrow("sample rate");
    expect(() =>
      writeWav(new Float32Array(1), 8000, { encoding: "mp3" as never })
    ).toThrow("unknown WAV encoding");
  });
});

describe("toMono", () => {
  test("averages channels and pads shorter ones with silence", () => {
    const mono = toMono([Float32Array.from([1, 1]), Float32Array.from([0])]);
    expect(Array.from(mono)).toEqual([0.5, 0.5]);
    expect(Array.from(toMono(Float64Array.from([0.25])))).toEqual([0.25]);
  });
});

function sine(freq: number, sr: number, n: number): Float32Array {
  return Float32Array.from({ length: n }, (_, i) =>
    Math.sin((2 * Math.PI * freq * i) / sr)
  );
}

function rms(x: Float32Array, from: number, to: number): number {
  let s = 0;
  for (let i = from; i < to; i++) s += (x[i] as number) ** 2;
  return Math.sqrt(s / (to - from));
}

describe("resample", () => {
  test("keeps a sine's frequency up and down", () => {
    const tone = sine(440, 22050, 8192);
    for (const to of [11025, 16000, 44100]) {
      const out = resample(tone, 22050, to);
      expect(out.length).toBe(Math.round((8192 * to) / 22050));
      const f = trackPitch(out.subarray(256, 2304), to)[0]?.frequency ?? 0;
      expect(Math.abs(1200 * Math.log2(f / 440))).toBeLessThan(2);
      // Amplitude survives the passband.
      expect(rms(out, 200, out.length - 200)).toBeCloseTo(Math.SQRT1_2, 2);
    }
  });

  test("matches the ideal sine sample for sample", () => {
    const out = resample(sine(1000, 22050, 4000), 22050, 32000);
    const ideal = sine(1000, 32000, out.length);
    let worst = 0;
    for (let i = 300; i < out.length - 300; i++) {
      worst = Math.max(
        worst,
        Math.abs((out[i] as number) - (ideal[i] as number))
      );
    }
    expect(worst).toBeLessThan(1e-3);
  });

  test("removes content above the new Nyquist instead of aliasing", () => {
    // 7 kHz at 22.05 kHz would alias to 4.025 kHz at 11.025 kHz.
    const out = resample(sine(7000, 22050, 11025), 22050, 11025);
    expect(rms(out, 300, out.length - 300)).toBeLessThan(1e-3);
    // A naive decimation would keep it at full level.
    const naive = Float32Array.from({ length: 5512 }, (_, i) =>
      Math.sin((2 * Math.PI * 7000 * 2 * i) / 22050)
    );
    expect(rms(naive, 0, naive.length)).toBeGreaterThan(0.5);
  });

  test("same rate copies; bad rates throw", () => {
    const x = Float32Array.from([1, 2, 3]);
    expect(Array.from(resample(x, 8000, 8000))).toEqual([1, 2, 3]);
    expect(() => resample(x, -1, 8000)).toThrow(RangeError);
    expect(() => resample(x, 8000, Number.NaN)).toThrow("sample rate");
    expect(() => resample(x, 8000, 4000, { zeroCrossings: 0 })).toThrow(
      "zeroCrossings"
    );
  });
});

describe("renderStream", () => {
  test("beat-timed streams land on exact sample positions", () => {
    const out = renderStream(melody(["A4", null, "A4"], "q"), {
      tempo: 90,
      sampleRate: 12000,
      release: 0,
    });
    // Three quarter notes at 90 BPM = 2 s exactly.
    expect(out.length).toBe(24000);
    expect(out[8000 - 1]).not.toBe(0);
    // The rest: nothing sounds between 2/3 s and 4/3 s.
    expect(rms(out, 8001, 16000)).toBe(0);
    expect(rms(out, 16000, 24000)).toBeGreaterThan(0.1);
  });

  test("tempo maps convert exactly", () => {
    const rit = [
      { beat: 0, bpm: 120 },
      { beat: 1, bpm: 60 },
    ];
    const out = renderStream(melody(["C4", "C4"], "q"), {
      tempo: rit,
      sampleRate: 10000,
      release: 0,
    });
    expect(out.length).toBe(15000); // 0.5 s + 1 s
  });

  test("velocity and gain set the level", () => {
    const loud = renderStream(
      [{ pitch: "A4", start: 0, duration: 0.5, velocity: 127 }],
      {
        sampleRate: 8000,
        gain: 0.5,
        attack: 0,
        decay: 0,
        sustain: 1,
      }
    );
    const soft = renderStream(
      [{ pitch: "A4", start: 0, duration: 0.5, velocity: 32 }],
      {
        sampleRate: 8000,
        gain: 0.5,
        attack: 0,
        decay: 0,
        sustain: 1,
      }
    );
    expect(rms(loud, 0, 4000)).toBeCloseTo(0.5 * Math.SQRT1_2, 2);
    expect(rms(soft, 0, 4000) / rms(loud, 0, 4000)).toBeCloseTo(32 / 127, 2);
  });

  test("every waveform sounds at the note's pitch", () => {
    for (const waveform of [
      "sine",
      "triangle",
      "sawtooth",
      "square",
    ] as const) {
      const out = renderStream([{ pitch: "A3", start: 0, duration: 0.5 }], {
        sampleRate: 22050,
        waveform,
      });
      const f = trackPitch(out.subarray(2000, 6096), 22050)[0]?.frequency ?? 0;
      expect(Math.abs(f - 220)).toBeLessThan(1);
      let peak = 0;
      for (const s of out) peak = Math.max(peak, Math.abs(s));
      expect(peak).toBeLessThan(0.4);
    }
  });

  test("a tuning and reference move the frequency", () => {
    const sr = 22050;
    const just = renderStream([{ pitch: "E4", start: 0, duration: 0.5 }], {
      sampleRate: sr,
      tuning: justIntonation(),
      referenceA4: 432,
    });
    const f = trackPitch(just.subarray(2000, 6096), sr)[0]?.frequency ?? 0;
    // A4 = 432 and JI from C: E = C · 5/4, C = A / (5/3).
    expect(f).toBeCloseTo((432 / (5 / 3)) * (5 / 4), 0);
  });

  test("render → transcribeMelody round-trips the notes", () => {
    const tune = melody(
      ["C4", "E4", "G4", "C5", "A4"],
      ["q", "q", "8", "8", "h"]
    );
    const audio = renderStream(tune, {
      tempo: 100,
      sampleRate: 11025,
      waveform: [1, 0.5, 0.3],
      release: 0.02,
    });
    const notes = transcribeMelody(audio, 11025, { frameSize: 1024, hop: 128 });
    expect(notes.map((n) => n.pitch.toString())).toEqual([
      "C4",
      "E4",
      "G4",
      "C5",
      "A4",
    ]);
    const beat = 60 / 100;
    const starts = [0, 1, 2, 2.5, 3].map((b) => b * beat);
    notes.forEach((n, i) => {
      expect(Math.abs(n.start - (starts[i] as number))).toBeLessThan(0.05);
    });
  });

  test("rejects bad options", () => {
    const s = [{ pitch: "C4", start: 0, duration: 1 }];
    expect(() => renderStream(s, { sampleRate: 0 })).toThrow(RangeError);
    expect(() => renderStream(s, { attack: -1 })).toThrow("attack");
    expect(() => renderStream(s, { sustain: 2 })).toThrow("sustain");
    expect(() => renderStream(s, { tempo: 0 })).toThrow("bpm");
    expect(() =>
      renderStream([{ pitch: "C4", start: -1, duration: 1 }])
    ).toThrow("before 0");
    expect(renderStream([]).length).toBe(0);
  });
});
