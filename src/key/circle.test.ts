import { describe, expect, test } from "bun:test";
import {
  circleOfFifths,
  closelyRelatedKeys,
  enharmonicKey,
  isTheoreticalKey,
  keyDistance,
  keyFromSignature,
  keySignatureCount,
  neighborKeys,
  practicalKey,
  randomKey,
} from "./circle.js";
import { Key } from "./key.js";

const tonic = (k: Key) => k.tonic.toString({ octave: false });

describe("keyFromSignature", () => {
  test("every practical signature", () => {
    const majors = [];
    const minors = [];
    for (let n = -7; n <= 7; n++) {
      const pair = keyFromSignature(n);
      majors.push(tonic(pair.major));
      minors.push(tonic(pair.minor));
      expect(pair.count).toBe(n);
      expect(pair.major.mode).toBe("major");
      expect(pair.minor.mode).toBe("minor");
      // Agrees with the signature the scale itself produces.
      expect(pair.major.signature.count).toBe(n);
      expect(pair.minor.signature.count).toBe(n);
    }
    expect(majors).toEqual("Cb Gb Db Ab Eb Bb F C G D A E B F# C#".split(" "));
    expect(minors).toEqual("Ab Eb Bb F C G D A E B F# C# G# D# A#".split(" "));
  });

  test("theoretical signatures", () => {
    expect(String(keyFromSignature(8).major)).toBe("G# major");
    expect(String(keyFromSignature(8).minor)).toBe("E# minor");
    expect(String(keyFromSignature(-8).major)).toBe("Fb major");
    expect(String(keyFromSignature(-8).minor)).toBe("Db minor");
    expect(String(keyFromSignature(12).major)).toBe("B# major");
    expect(keyFromSignature(8).major.signature.count).toBe(8);
    expect(keyFromSignature(-10).major.signature.count).toBe(-10);
  });

  test("rejects non-integers", () => {
    expect(() => keyFromSignature(1.5)).toThrow(RangeError);
    expect(() => keyFromSignature(Number.NaN)).toThrow(RangeError);
  });
});

describe("keySignatureCount and theoretical keys", () => {
  test("matches Key.signature for many keys", () => {
    for (const t of ["C", "G", "F#", "Cb", "C#", "Bb", "G#", "Fb", "D#"]) {
      for (const mode of ["major", "minor"] as const) {
        const k = new Key(t, mode);
        expect(keySignatureCount(k)).toBe(k.signature.count);
      }
    }
  });

  test("isTheoreticalKey", () => {
    expect(isTheoreticalKey("C# major")).toBe(false);
    expect(isTheoreticalKey("Cb major")).toBe(false);
    expect(isTheoreticalKey("G# major")).toBe(true);
    expect(isTheoreticalKey("D# major")).toBe(true);
    expect(isTheoreticalKey("a# minor")).toBe(false);
    expect(isTheoreticalKey("e# minor")).toBe(true);
    expect(isTheoreticalKey("db minor")).toBe(true);
  });
});

describe("enharmonic and practical keys", () => {
  test("the three enharmonic pairs on the circle", () => {
    expect(String(enharmonicKey("B major"))).toBe("Cb major");
    expect(String(enharmonicKey("Cb major"))).toBe("B major");
    expect(String(enharmonicKey("F# major"))).toBe("Gb major");
    expect(String(enharmonicKey("Gb major"))).toBe("F# major");
    expect(String(enharmonicKey("C# major"))).toBe("Db major");
    expect(String(enharmonicKey("Db major"))).toBe("C# major");
    expect(String(enharmonicKey("g# minor"))).toBe("Ab minor");
    expect(String(enharmonicKey("d# minor"))).toBe("Eb minor");
    expect(String(enharmonicKey("a# minor"))).toBe("Bb minor");
  });

  test("keys with only theoretical alternatives give null", () => {
    for (const k of ["C major", "G major", "E major", "Ab major", "a minor"]) {
      expect(enharmonicKey(k)).toBeNull();
    }
  });

  test("theoretical keys respell to practical ones", () => {
    expect(String(enharmonicKey("G# major"))).toBe("Ab major");
    expect(String(practicalKey("G# major"))).toBe("Ab major");
    expect(String(practicalKey("D# major"))).toBe("Eb major");
    expect(String(practicalKey("Fb major"))).toBe("E major");
    expect(String(practicalKey("e# minor"))).toBe("F minor");
    expect(String(practicalKey("db minor"))).toBe("C# minor");
    expect(String(practicalKey("B# major"))).toBe("C major");
    expect(String(practicalKey("F# major"))).toBe("F# major");
    expect(String(practicalKey("C major"))).toBe("C major");
  });

  test("enharmonic keys sound the same", () => {
    for (let n = -14; n <= 14; n++) {
      for (const k of [keyFromSignature(n).major, keyFromSignature(n).minor]) {
        const e = enharmonicKey(k);
        if (e === null) continue;
        expect(e.tonic.pitchClass).toBe(k.tonic.pitchClass);
        expect(e.mode).toBe(k.mode);
        expect(Math.abs(keySignatureCount(e))).toBeLessThanOrEqual(7);
      }
    }
  });
});

describe("circleOfFifths", () => {
  test("clockwise order, signatures, relatives", () => {
    const circle = circleOfFifths();
    expect(circle.map((p) => tonic(p.major))).toEqual(
      "C G D A E B F# Db Ab Eb Bb F".split(" ")
    );
    expect(circle.map((p) => tonic(p.minor))).toEqual(
      "A E B F# C# G# D# Bb F C G D".split(" ")
    );
    expect(circle.map((p) => p.position)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    for (const p of circle) {
      expect(p.major.signature.count).toBe(p.count);
      expect(p.minor.toString()).toBe(p.major.relative().toString());
    }
  });

  test("enharmonic spellings at the bottom of the circle", () => {
    const circle = circleOfFifths();
    const withAlt = circle
      .filter((p) => p.enharmonic !== null)
      .map(
        (p) =>
          `${tonic(p.major)}/${tonic((p.enharmonic as { major: Key }).major)}`
      );
    expect(withAlt).toEqual(["B/Cb", "F#/Gb", "Db/C#"]);
    expect(circle[5]?.enharmonic?.count).toBe(-7);
    expect(circle[6]?.enharmonic?.minor.toString()).toBe("Eb minor");
  });

  test("counterclockwise is the circle of fourths", () => {
    const fourths = circleOfFifths({ direction: "counterclockwise" });
    expect(fourths.map((p) => tonic(p.major))).toEqual(
      "C F Bb Eb Ab Db F# B E A D G".split(" ")
    );
    expect(fourths.map((p) => p.position)).toEqual([
      0, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
    ]);
  });
});

describe("neighbours, distance, closely related keys", () => {
  test("neighborKeys", () => {
    const n = neighborKeys("D major");
    expect(String(n.dominant)).toBe("A major");
    expect(String(n.subdominant)).toBe("G major");
    expect(String(n.relative)).toBe("B minor");
    expect(String(n.parallel)).toBe("D minor");
    const m = neighborKeys("c minor");
    expect(String(m.dominant)).toBe("G minor");
    expect(String(m.subdominant)).toBe("F minor");
    expect(String(m.relative)).toBe("Eb major");
    // At the edge of the circle the neighbour may be theoretical.
    expect(String(neighborKeys("C# major").dominant)).toBe("G# major");
  });

  test("keyDistance", () => {
    expect(keyDistance("C major", "D major")).toBe(2);
    expect(keyDistance("D major", "C major")).toBe(-2);
    expect(keyDistance("C major", "Eb major")).toBe(-3);
    expect(keyDistance("C major", "E major")).toBe(4);
    expect(keyDistance("C major", "Ab major")).toBe(-4);
    expect(keyDistance("C major", "Db major")).toBe(-5);
    expect(keyDistance("C major", "F# major")).toBe(6);
    expect(keyDistance("C major", "Gb major")).toBe(6);
    expect(keyDistance("C# major", "Db major")).toBe(0);
    expect(keyDistance("a minor", "e minor")).toBe(1);
    expect(keyDistance("C major", "e minor")).toBe(1);
    for (const a of circleOfFifths()) {
      for (const b of circleOfFifths()) {
        const d = keyDistance(a.major, b.major);
        expect(d).toBeGreaterThan(-6);
        expect(d).toBeLessThanOrEqual(6);
      }
    }
  });

  test("closelyRelatedKeys differ by at most one accidental", () => {
    expect(closelyRelatedKeys("G major").map(String)).toEqual([
      "E minor",
      "D major",
      "B minor",
      "C major",
      "A minor",
    ]);
    expect(closelyRelatedKeys("d minor").map(String)).toEqual([
      "F major",
      "A minor",
      "C major",
      "G minor",
      "Bb major",
    ]);
    for (const k of closelyRelatedKeys("Eb major")) {
      expect(Math.abs(keyDistance("Eb major", k))).toBeLessThanOrEqual(1);
    }
  });
});

describe("randomKey", () => {
  test("reproducible and bounded", () => {
    const a = Array.from({ length: 20 }, (_, i) =>
      String(randomKey({ seed: i }))
    );
    const b = Array.from({ length: 20 }, (_, i) =>
      String(randomKey({ seed: i }))
    );
    expect(a).toEqual(b);
    for (let i = 0; i < 50; i++) {
      const k = randomKey({ seed: i, maxAccidentals: 3, modes: ["major"] });
      expect(Math.abs(keySignatureCount(k))).toBeLessThanOrEqual(3);
      expect(k.mode).toBe("major");
    }
  });

  test("bad options", () => {
    expect(() => randomKey({ maxAccidentals: 8 })).toThrow(RangeError);
    expect(() => randomKey({ modes: [] })).toThrow(RangeError);
  });
});
