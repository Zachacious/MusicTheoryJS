import { describe, expect, test } from "bun:test";
import { hpss, hpssSpectrogram } from "./hpss.js";
import { istft, spectrogramMagnitude, stft } from "./stft.js";

const SR = 11025;

function tone(freq: number, length: number, gain = 0.5): Float64Array {
  return Float64Array.from(
    { length },
    (_, i) => gain * Math.sin((2 * Math.PI * freq * i) / SR)
  );
}

/** Broadband clicks (short noise bursts) every `period` seconds. */
function clicks(length: number, period: number): Float64Array {
  const out = new Float64Array(length);
  let seed = 7;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 1073741824 - 1;
  };
  const step = Math.round(period * SR);
  for (let at = step / 2; at < length; at += step) {
    for (let i = 0; i < 60 && at + i < length; i++) {
      out[at + i] = rand() * Math.exp(-i / 15);
    }
  }
  return out;
}

const energy = (a: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] as number) ** 2;
  return s;
};
const residual = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++)
    s += ((a[i] as number) - (b[i] as number)) ** 2;
  return s;
};

describe("stft / istft", () => {
  test("round trip reproduces the signal for several hops", () => {
    const x = Float64Array.from(
      { length: 3000 },
      (_, i) => Math.sin(i / 5) + 0.3 * Math.cos(i / 17)
    );
    for (const hop of [64, 128, 256]) {
      const y = istft(stft(x, SR, { frameSize: 512, hop }));
      expect(residual(x, y) / energy(x)).toBeLessThan(1e-20);
    }
  });

  test("Float32 input, frame times, and an explicit output length", () => {
    const x = Float32Array.from(tone(1000, 2048));
    const spec = stft(x, SR, { frameSize: 256 });
    expect(spec.hop).toBe(64);
    expect(spec.frames).toBe(1 + Math.floor(2048 / 64));
    expect(spec.bins).toBe(129);
    expect(istft(spec, 100).length).toBe(100);
    const mag = spectrogramMagnitude(spec);
    const row = Array.from(mag.subarray(10 * spec.bins, 11 * spec.bins));
    const peak = row.indexOf(Math.max(...row));
    expect(Math.abs((peak * SR) / 256 - 1000)).toBeLessThan(SR / 256);
  });

  test("rejects bad parameters", () => {
    const x = new Float64Array(100);
    expect(() => stft(x, SR, { frameSize: 300 })).toThrow(RangeError);
    expect(() => stft(x, SR, { hop: 0 })).toThrow(RangeError);
    expect(() => stft(x, -1)).toThrow(RangeError);
    expect(() => istft(stft(x, SR, { frameSize: 64 }), -2)).toThrow(RangeError);
  });
});

describe("hpss", () => {
  const n = SR * 2;
  const sustained = tone(440, n);
  const percussive = clicks(n, 0.25);
  const mix = sustained.map((v, i) => v + (percussive[i] as number));

  test("a sustained tone goes to the harmonic part", () => {
    const parts = hpss(sustained, SR, { frameSize: 1024 });
    expect(energy(parts.harmonic) / energy(sustained)).toBeGreaterThan(0.95);
    expect(energy(parts.percussive) / energy(sustained)).toBeLessThan(0.02);
  });

  test("clicks go to the percussive part", () => {
    const parts = hpss(percussive, SR, { frameSize: 1024 });
    expect(energy(parts.percussive) / energy(percussive)).toBeGreaterThan(0.7);
    expect(energy(parts.harmonic) / energy(percussive)).toBeLessThan(0.1);
  });

  test("separates a click track from a tone in a mix", () => {
    const parts = hpss(mix, SR, { frameSize: 1024 });
    // Each part is close to its source, and the parts sum to the mix.
    expect(
      residual(parts.harmonic, sustained) / energy(sustained)
    ).toBeLessThan(0.1);
    expect(
      residual(parts.percussive, percussive) / energy(percussive)
    ).toBeLessThan(0.35);
    const sum = parts.harmonic.map(
      (v, i) => v + (parts.percussive[i] as number)
    );
    expect(residual(sum, mix) / energy(mix)).toBeLessThan(1e-20);
  });

  test("higher mask power separates harder", () => {
    const soft = hpss(mix, SR, { frameSize: 1024, power: 1 });
    const hard = hpss(mix, SR, { frameSize: 1024, power: 4 });
    expect(residual(hard.harmonic, sustained)).toBeLessThan(
      residual(soft.harmonic, sustained)
    );
  });

  test("spectrogram masks keep the input shape and sum to it", () => {
    const spec = stft(mix, SR, { frameSize: 512 });
    const { harmonic, percussive: p } = hpssSpectrogram(spec, {
      harmonicKernel: 9,
      percussiveKernel: 9,
    });
    expect(harmonic.frames).toBe(spec.frames);
    expect(p.bins).toBe(spec.bins);
    for (let i = 0; i < spec.re.length; i += 97) {
      expect((harmonic.re[i] as number) + (p.re[i] as number)).toBeCloseTo(
        spec.re[i] as number,
        9
      );
    }
  });

  test("rejects bad options", () => {
    const spec = stft(new Float64Array(256), SR, { frameSize: 64 });
    expect(() => hpssSpectrogram(spec, { harmonicKernel: 0 })).toThrow(
      RangeError
    );
    expect(() => hpssSpectrogram(spec, { percussiveKernel: 2.5 })).toThrow(
      RangeError
    );
    expect(() => hpssSpectrogram(spec, { power: 0 })).toThrow(RangeError);
  });
});
