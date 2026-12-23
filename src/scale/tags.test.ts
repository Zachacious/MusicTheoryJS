import { afterEach, describe, expect, test } from "bun:test";
import { detectScales } from "./detection.js";
import { allScaleTags, scaleTags, scaleTypesByTag } from "./tags.js";
import {
  SCALE_DEFINITIONS,
  addScaleType,
  removeScaleType,
  resetScaleTypes,
  scaleDictionaryVersion,
} from "./templates.js";

afterEach(() => resetScaleTypes());

describe("scale tags", () => {
  test("every definition carries a size tag matching its note count", () => {
    const sizes: Record<number, string> = {
      5: "pentatonic",
      6: "hexatonic",
      7: "heptatonic",
      8: "octatonic",
      9: "nonatonic",
      10: "decatonic",
      12: "dodecatonic",
    };
    for (const def of SCALE_DEFINITIONS) {
      const tags = scaleTags(def.name);
      expect(tags).toContain(sizes[def.intervals.length] as string);
      expect(new Set(tags).size).toBe(tags.length);
      for (const tag of tags) expect(tag).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
  });

  test("third tags", () => {
    expect(scaleTags("major")).toContain("major");
    expect(scaleTags("dorian")).toContain("minor");
    expect(scaleTags("egyptian")).not.toContain("major");
    expect(scaleTags("egyptian")).not.toContain("minor");
    // An augmented second is not a minor third.
    expect(scaleTags("lydians2")).toContain("major");
    expect(scaleTags("majorBlues")).toContain("major");
    expect(scaleTags("bebopMinor")).toContain("minor");
    expect(scaleTags("chromatic")).not.toContain("minor");
  });

  test("symmetry is derived from the pitch-class set", () => {
    expect(scaleTypesByTag("symmetric")).toEqual([
      "wholeTone",
      "augmented",
      "sixToneSymmetric",
      "messiaen5",
      "diminished",
      "dominantDiminished",
      "messiaen3",
      "messiaen4",
      "messiaen6",
      "messiaen7",
      "chromatic",
    ]);
  });

  test("families", () => {
    expect(scaleTypesByTag("diatonic")).toEqual([
      "major",
      "dorian",
      "phrygian",
      "lydian",
      "mixolydian",
      "minor",
      "locrian",
    ]);
    expect(scaleTypesByTag("melodic-minor").length).toBe(7);
    expect(scaleTypesByTag("harmonic-minor").length).toBe(7);
    expect(scaleTypesByTag("blues")).toEqual([
      "minorBlues",
      "majorBlues",
      "compositeBlues",
    ]);
    expect(scaleTypesByTag("chinese")).toEqual([
      "majorPentatonic",
      "minorPentatonic",
      "chinese",
      "egyptian",
      "yo",
      "malkosRaga",
    ]);
    expect(scaleTypesByTag("japanese")).toContain("hirajoshi");
    expect(scaleTypesByTag("altered")).toContain("altered");
  });

  test("aliases look up their canonical tags", () => {
    expect(scaleTags("ionian")).toBe(scaleTags("major"));
    expect(scaleTags("宫调式")).toBe(scaleTags("majorPentatonic"));
    expect(() => scaleTags("nope")).toThrow(RangeError);
  });

  test("queries: list, all/any/none", () => {
    expect(scaleTypesByTag(["pentatonic", "japanese", "minor"])).toEqual([
      "hirajoshi",
      "kumoi",
    ]);
    expect(scaleTypesByTag({ any: ["indonesian", "vietnamese"] })).toEqual([
      "vietnamese",
      "pelog",
    ]);
    expect(
      scaleTypesByTag({ all: ["heptatonic", "jazz"], none: ["melodic-minor"] })
    ).toEqual(["phrygianDominant"]);
    expect(scaleTypesByTag("no-such-tag")).toEqual([]);
  });

  test("allScaleTags lists the vocabulary", () => {
    const tags = allScaleTags();
    expect(tags).toEqual([...tags].sort());
    for (const t of ["pentatonic", "bebop", "symmetric", "chinese", "jazz"]) {
      expect(tags).toContain(t);
    }
  });
});

describe("tags on registered scales", () => {
  test("derived plus given tags, queryable, removed with the scale", () => {
    const before = scaleDictionaryVersion();
    addScaleType("tagDemo", "P1 M2 M3 P5 M6 M7", {
      aliases: ["tag demo"],
      tags: ["film", "major"],
    });
    expect(scaleDictionaryVersion()).not.toBe(before);
    expect(scaleTags("tag demo")).toEqual(["hexatonic", "major", "film"]);
    expect(scaleTypesByTag("film")).toEqual(["tagDemo"]);
    expect(allScaleTags()).toContain("film");
    removeScaleType("tagDemo");
    expect(scaleTypesByTag("film")).toEqual([]);
  });

  test("a registered symmetric scale is tagged symmetric", () => {
    addScaleType("tritoneDyads", [0, 1, 6, 7]);
    expect(scaleTags("tritoneDyads")).toEqual(["tetratonic", "symmetric"]);
  });

  test("aliases do not add detection results", () => {
    const names = detectScales(["C4", "D4", "E4", "G4", "A4"]).map(
      (m) => `${m.tonic.letter}:${m.name}`
    );
    expect(names.filter((n) => n.endsWith("gong"))).toEqual([]);
    expect(names).toContain("C:majorPentatonic");
  });
});
