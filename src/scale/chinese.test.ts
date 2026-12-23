import { describe, expect, test } from "bun:test";
import { Scale } from "./scale.js";
import { CHINESE_MODES, isScaleName, scaleTemplate } from "./templates.js";

const names = (tonic: string, name: string) =>
  Scale.from(tonic, name)
    .notes.map((n) => n.toString({ octave: false }))
    .join(" ");

/** The pitch-class set of a scale, for comparing to a parent collection. */
const pcs = (tonic: string, name: string) =>
  Scale.from(tonic, name)
    .notes.map((n) => n.pitchClass)
    .sort((a, b) => a - b);

describe("pentatonic Chinese modes", () => {
  test("are the five rotations of the major pentatonic, on C", () => {
    // Each mode on its own degree of the C gong collection C D E G A.
    expect(names("C", "gong")).toBe("C D E G A");
    expect(names("D", "shang")).toBe("D E G A C");
    expect(names("E", "jue")).toBe("E G A C D");
    expect(names("G", "zhi")).toBe("G A C D E");
    expect(names("A", "yu")).toBe("A C D E G");
  });

  test("on other tonics", () => {
    expect(names("F#", "gong")).toBe("F# G# A# C# D#");
    expect(names("Bb", "yu")).toBe("Bb Db Eb F Ab");
    expect(names("Eb", "shang")).toBe("Eb F Ab Bb Db");
    expect(names("D", "zhi")).toBe("D E G A B");
    expect(names("C#", "jue")).toBe("C# E F# A B");
  });

  test("answer to pinyin, tone marks, and characters", () => {
    for (const alias of [
      "gong",
      "chineseGong",
      "chinese gong",
      "gōng",
      "宫",
      "宮",
      "宫调式",
      "宮調式",
    ]) {
      expect(scaleTemplate(alias)).toBe(scaleTemplate("majorPentatonic"));
    }
    expect(scaleTemplate("zhǐ")).toBe(scaleTemplate("yo"));
    expect(scaleTemplate("羽调式")).toBe(scaleTemplate("minorPentatonic"));
    expect(scaleTemplate("角調式")).toBe(scaleTemplate("malkosRaga"));
    expect(scaleTemplate("shāng")).toBe(scaleTemplate("egyptian"));
  });

  test("the existing chinese scale is unchanged", () => {
    expect(names("C", "chinese")).toBe("C E F# G B");
  });
});

describe("heptatonic Chinese modes", () => {
  test("qingyue adds 清角 (4) and 变宫 (7)", () => {
    expect(names("C", "qingyueGong")).toBe("C D E F G A B");
    expect(names("D", "qingyueShang")).toBe("D E F G A B C");
    expect(names("E", "qingyueJue")).toBe("E F G A B C D");
    expect(names("G", "qingyueZhi")).toBe("G A B C D E F");
    expect(names("A", "qingyueYu")).toBe("A B C D E F G");
  });

  test("yayue adds 变徵 (♯4) and 变宫 (7)", () => {
    expect(names("C", "yayueGong")).toBe("C D E F# G A B");
    expect(names("D", "yayueShang")).toBe("D E F# G A B C");
    expect(names("E", "yayueJue")).toBe("E F# G A B C D");
    expect(names("G", "yayueZhi")).toBe("G A B C D E F#");
    expect(names("A", "yayueYu")).toBe("A B C D E F# G");
  });

  test("yanyue adds 清角 (4) and 闰 (♭7)", () => {
    expect(names("C", "yanyueGong")).toBe("C D E F G A Bb");
    expect(names("D", "yanyueShang")).toBe("D E F G A Bb C");
    expect(names("E", "yanyueJue")).toBe("E F G A Bb C D");
    expect(names("G", "yanyueZhi")).toBe("G A Bb C D E F");
    expect(names("A", "yanyueYu")).toBe("A Bb C D E F G");
  });

  test("each system's five modes share one collection containing the gong pentatonic", () => {
    const degrees = { gong: "C", shang: "D", jue: "E", zhi: "G", yu: "A" };
    const pentatonic = pcs("C", "gong");
    for (const system of ["qingyue", "yayue", "yanyue"]) {
      const sets = Object.entries(degrees).map(([mode, tonic]) =>
        pcs(tonic, `${system}${mode[0]?.toUpperCase()}${mode.slice(1)}`)
      );
      for (const set of sets) {
        expect(set).toEqual(sets[0] as number[]);
        for (const pc of pentatonic) expect(set).toContain(pc);
      }
    }
  });

  test("on other tonics, spelled by letter", () => {
    expect(names("Eb", "yayueGong")).toBe("Eb F G A Bb C D");
    expect(names("F#", "yanyueYu")).toBe("F# G A B C# D E");
    expect(names("Bb", "qingyueJue")).toBe("Bb Cb Db Eb F Gb Ab");
  });

  test("aliases in pinyin and characters", () => {
    expect(scaleTemplate("yayue gong")).toBe(scaleTemplate("lydian"));
    expect(scaleTemplate("yǎyuè gōng")).toBe(scaleTemplate("lydian"));
    expect(scaleTemplate("雅乐宫")).toBe(scaleTemplate("lydian"));
    expect(scaleTemplate("雅乐宫调式")).toBe(scaleTemplate("lydian"));
    expect(scaleTemplate("雅樂宮調式")).toBe(scaleTemplate("lydian"));
    expect(scaleTemplate("燕乐角")).toBe(scaleTemplate("locrian"));
    expect(scaleTemplate("清樂徵")).toBe(scaleTemplate("mixolydian"));
    expect(scaleTemplate("qīngyuè yǔ")).toBe(scaleTemplate("minor"));
    expect(Scale.from("C4 yanyue gong").name).toBe("yanyue gong");
  });
});

describe("CHINESE_MODES", () => {
  test("lists 20 modes, each resolving to its template", () => {
    expect(CHINESE_MODES.length).toBe(20);
    expect(new Set(CHINESE_MODES.map((m) => m.name)).size).toBe(20);
    for (const m of CHINESE_MODES) {
      expect(isScaleName(m.name)).toBe(true);
      expect(isScaleName(m.hanzi)).toBe(true);
      expect(scaleTemplate(m.name)).toBe(scaleTemplate(m.scale));
      expect(scaleTemplate(m.hanzi)).toBe(scaleTemplate(m.scale));
    }
    expect(CHINESE_MODES.filter((m) => m.system === "pentatonic").length).toBe(
      5
    );
  });
});
