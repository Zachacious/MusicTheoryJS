import { describe, expect, it } from "bun:test";
import { Chord } from "../chord/chord.js";
import { Note } from "../note/note.js";
import { melody } from "../sequence/stream.js";
import {
  FRETTED_TUNINGS,
  type FrettedPreset,
  chordShapes,
  formatChordShape,
  fretNote,
  fretPositions,
  fretted,
  openStrings,
  renderTab,
  suggestCapo,
  tabFingering,
} from "./index.js";

const shapesOf = (
  chord: Parameters<typeof chordShapes>[0],
  options: Parameters<typeof chordShapes>[1] = {}
): string[] => chordShapes(chord, options).map(formatChordShape);

const pitches = (notes: readonly Note[]): string[] => notes.map(String);

describe("fretted instruments", () => {
  it("builds every preset with ascending or documented re-entrant strings", () => {
    for (const name of Object.keys(FRETTED_TUNINGS) as FrettedPreset[]) {
      const inst = fretted(name);
      expect(inst.name).toBe(name);
      expect(inst.strings.length).toBe(FRETTED_TUNINGS[name].strings.length);
      expect(inst.startFrets.length).toBe(inst.strings.length);
      expect(inst.capo).toBe(0);
    }
    expect(pitches(fretted("guitar-dadgad").strings)).toEqual([
      "D2",
      "A2",
      "D3",
      "G3",
      "A3",
      "D4",
    ]);
    expect(pitches(fretted("guitar-open-g").strings)).toEqual([
      "D2",
      "G2",
      "D3",
      "G3",
      "B3",
      "D4",
    ]);
    expect(pitches(fretted("guitar-open-d").strings)).toEqual([
      "D2",
      "A2",
      "D3",
      "F#3",
      "A3",
      "D4",
    ]);
    expect(fretted("guitar-7-string").strings[0]?.toString()).toBe("B1");
    expect(pitches(fretted("bass").strings)).toEqual(["E1", "A1", "D2", "G2"]);
    expect(fretted("bass-5-string").strings[0]?.toString()).toBe("B0");
    expect(pitches(fretted("mandolin").strings)).toEqual([
      "G3",
      "D4",
      "A4",
      "E5",
    ]);
    expect(fretted("banjo").startFrets).toEqual([5, 0, 0, 0, 0]);
  });

  it("accepts custom tunings in several forms", () => {
    expect(pitches(fretted(["C2", "G2", "D3", "A3"]).strings)).toEqual([
      "C2",
      "G2",
      "D3",
      "A3",
    ]);
    const spec = fretted({ strings: "D2 A2 D3 G3 A3 D4", frets: 19 });
    expect(spec.frets).toBe(19);
    expect(spec.name).toBe("custom");
    expect(fretted(spec, { capo: 2, name: "mine" })).toMatchObject({
      capo: 2,
      name: "mine",
    });
    expect(
      fretted([new Note("E2"), { step: 5, octave: 2 }]).strings.map(String)
    ).toEqual(["E2", "A2"]);
  });

  it("rejects bad instruments", () => {
    expect(() => fretted("lute" as FrettedPreset)).toThrow(RangeError);
    expect(() => fretted([])).toThrow("at least one string");
    expect(() => fretted(["E", "A"])).toThrow("needs an octave");
    expect(() => fretted("guitar", { frets: 0 })).toThrow("fret count");
    expect(() => fretted("guitar", { capo: 22 })).toThrow("capo");
    expect(() => fretted("guitar", { capo: 1.5 })).toThrow("capo");
    expect(() => fretted({ strings: ["E2", "A2"], startFrets: [0] })).toThrow(
      "startFrets"
    );
    expect(() =>
      fretted({ strings: ["E2", "A2"], startFrets: [0, 30] })
    ).toThrow("start fret");
  });

  it("finds the note at a string and fret", () => {
    expect(fretNote("guitar", 0, 0).toString()).toBe("E2");
    expect(fretNote("guitar", 0, 5).toString()).toBe("A2");
    expect(fretNote("guitar", 4, 1).toString()).toBe("C4");
    expect(fretNote("guitar", 3, 1, "flat").toString()).toBe("Ab3");
    expect(fretNote("guitar", 5, 12).toString()).toBe("E5");
    expect(fretNote("ukulele", 0, 0).toString()).toBe("G4");
    expect(fretNote("bass", 0, 3).toString()).toBe("G1");
  });

  it("applies a capo to every string", () => {
    const capo3 = fretted("guitar", { capo: 3 });
    expect(pitches(openStrings(capo3))).toEqual([
      "G2",
      "C3",
      "F3",
      "A#3",
      "D4",
      "G4",
    ]);
    expect(fretNote(capo3, 0, 0).toString()).toBe("G2");
    expect(fretNote(capo3, 1, 2).toString()).toBe("D3");
    expect(() => fretNote(capo3, 0, 20)).toThrow("fret must be");
    expect(pitches(openStrings("guitar"))).toEqual([
      "E2",
      "A2",
      "D3",
      "G3",
      "B3",
      "E4",
    ]);
  });

  it("handles the banjo's short fifth string", () => {
    expect(fretNote("banjo", 0, 0).toString()).toBe("G4");
    expect(fretNote("banjo", 0, 6).toString()).toBe("G#4");
    expect(() => fretNote("banjo", 0, 5)).toThrow("below the start");
    expect(fretNote("banjo", 1, 5).toString()).toBe("G3");
    const capo2 = fretted("banjo", { capo: 2 });
    expect(fretNote(capo2, 0, 0).toString()).toBe("A4");
    expect(fretNote(capo2, 0, 4).toString()).toBe("A#4");
    expect(() => fretNote(capo2, 0, 3)).toThrow("below the start");
  });

  it("rejects bad places", () => {
    expect(() => fretNote("guitar", -1, 0)).toThrow("string index");
    expect(() => fretNote("guitar", 1.5, 0)).toThrow("string index");
    expect(() => fretNote("guitar", 0, -1)).toThrow("fret must be");
    expect(() => fretNote("guitar", 0, 23)).toThrow("fret must be");
  });

  it("lists every position of a note or pitch class", () => {
    expect(
      fretPositions("guitar", "A2").map((p) => [p.string, p.fret])
    ).toEqual([
      [0, 5],
      [1, 0],
    ]);
    expect(
      fretPositions("guitar", "Bb3", { maxFret: 12 }).map((p) => [
        p.string,
        p.fret,
        p.note.toString(),
      ])
    ).toEqual([
      [2, 8, "Bb3"],
      [3, 3, "Bb3"],
    ]);
    const gs = fretPositions("guitar", "G", { maxFret: 5 });
    expect(gs.map((p) => p.note.toString())).toEqual(["G2", "G3", "G3", "G4"]);
    expect(
      fretPositions("guitar", "G3", { pitchClass: true, maxFret: 5 }).length
    ).toBe(4);
    expect(fretPositions("guitar", { step: 4 }, { maxFret: 5 }).length).toBe(4);
    expect(
      fretPositions("guitar", "E4", { minFret: 1 }).some((p) => p.fret === 0)
    ).toBe(false);
    expect(fretPositions("guitar", "C1")).toEqual([]);
    expect(() => fretPositions("guitar", "C4", { maxFret: -1 })).toThrow(
      "maxFret"
    );
  });
});

describe("tab fingering", () => {
  const places = (tab: ReturnType<typeof tabFingering>): string[] =>
    tab.events.map((e) =>
      e.notes.map((n) => `${n.string}:${n.fret}`).join(" ")
    );

  it("fingers an open-position scale on low frets and open strings", () => {
    const tab = tabFingering(["C3", "D3", "E3", "F3", "G3", "A3", "B3", "C4"]);
    expect(places(tab)).toEqual([
      "1:3",
      "2:0",
      "2:2",
      "2:3",
      "3:0",
      "3:2",
      "4:0",
      "4:1",
    ]);
    expect(tab.timed).toBe(false);
    expect(tab.events.map((e) => e.start)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("stays in one position up the neck", () => {
    const tab = tabFingering([
      "A4",
      "C5",
      "D5",
      "E5",
      "G5",
      "A5",
      "G5",
      "E5",
      "D5",
      "C5",
      "A4",
    ]);
    const frets = tab.events.flatMap((e) => e.notes.map((n) => n.fret));
    expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(3);
    expect(places(tab)[0]).toBe("3:14");
  });

  it("plays the opening of Für Elise around the open position", () => {
    const tab = tabFingering([
      "E4",
      "D#4",
      "E4",
      "D#4",
      "E4",
      "B3",
      "D4",
      "C4",
      "A3",
    ]);
    expect(places(tab)).toEqual([
      "5:0",
      "4:4",
      "5:0",
      "4:4",
      "5:0",
      "4:0",
      "4:3",
      "4:1",
      "3:2",
    ]);
  });

  it("keeps the input spelling", () => {
    const tab = tabFingering(["Eb4", "D#4"]);
    expect(tab.events.map((e) => e.notes[0]?.note.toString())).toEqual([
      "Eb4",
      "D#4",
    ]);
  });

  it("puts chord notes on distinct strings within the span", () => {
    const tab = tabFingering([["C3", "E3", "G3", "C4", "E4"]]);
    expect(places(tab)).toEqual(["1:3 2:2 3:0 4:1 5:0"]);
    const unison = tabFingering([["E4", "E4"]]);
    const strings = unison.events[0]?.notes.map((n) => n.string) ?? [];
    expect(new Set(strings).size).toBe(2);
    const shape = tabFingering([["G2", "D3", "G3"]], { maxSpan: 3 });
    const frets =
      shape.events[0]?.notes.map((n) => n.fret).filter((f) => f > 0) ?? [];
    if (frets.length > 0) {
      expect(Math.max(...frets) - Math.min(...frets) + 1).toBeLessThanOrEqual(
        3
      );
    }
  });

  it("groups simultaneous stream events into chords", () => {
    const stream = [
      ...melody(["E4", "F4", "G4"], "q", { start: 1 }),
      { pitch: "E2", start: 0, duration: 1 },
      { pitch: "B2", start: 0, duration: 2 },
    ];
    const tab = tabFingering(stream);
    expect(tab.timed).toBe(true);
    expect(tab.events.map((e) => e.start)).toEqual([0, 1, 2, 3]);
    expect(tab.events[0]?.duration).toBe(2);
    expect(places(tab)).toEqual(["0:0 1:2", "5:0", "5:1", "5:3"]);
  });

  it("respects maxFret and the instrument", () => {
    const tab = tabFingering(["E5"], { maxFret: 12 });
    expect(tab.events[0]?.notes[0]?.fret).toBeLessThanOrEqual(12);
    expect(() => tabFingering(["E5"], { maxFret: 5 })).toThrow(
      "cannot be played"
    );
    const bass = tabFingering(["E1", "A1", "D2"], { instrument: "bass" });
    expect(places(bass)).toEqual(["0:0", "1:0", "2:0"]);
    const uke = tabFingering(["G4", "C4", "E4", "A4"], {
      instrument: "ukulele",
    });
    expect(places(uke)).toEqual(["0:0", "1:0", "2:0", "3:0"]);
    const capo = tabFingering(["G2"], {
      instrument: fretted("guitar", { capo: 3 }),
    });
    expect(places(capo)).toEqual(["0:0"]);
  });

  it("handles empty input", () => {
    const tab = tabFingering([]);
    expect(tab.events).toEqual([]);
    expect(renderTab(tab).split("\n")[0]).toBe("e|-|");
  });

  it("rejects unplayable input", () => {
    expect(() => tabFingering(["C1"])).toThrow(RangeError);
    expect(() =>
      tabFingering([["E2", "A2", "D3", "G3", "B3", "E4", "E5"]])
    ).toThrow("strings");
    expect(() => tabFingering([["E2", "F2"]], { maxSpan: 1 })).toThrow(
      "cannot be fingered"
    );
    expect(() => tabFingering(["E2"], { maxSpan: 0 })).toThrow("maxSpan");
    expect(() => tabFingering(["E2"], { maxFret: -2 })).toThrow("maxFret");
  });

  it("fingers a long melody quickly", () => {
    const line = Array.from({ length: 500 }, (_, i) =>
      Note.fromMidi(52 + ((i * 7) % 24))
    );
    const t0 = performance.now();
    const tab = tabFingering(line);
    expect(tab.events.length).toBe(500);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe("chord shapes", () => {
  it("finds the standard open chords first", () => {
    expect(shapesOf("C")[0]).toBe("x32010");
    expect(shapesOf("G")[0]).toBe("320003");
    expect(shapesOf("A")[0]).toBe("x02220");
    expect(shapesOf("Am")[0]).toBe("x02210");
    expect(shapesOf("E")[0]).toBe("022100");
    expect(shapesOf("D")[0]).toBe("xx0232");
    expect(shapesOf("Cmaj7")[0]).toBe("x32000");
    expect(shapesOf("G7")[0]).toBe("320001");
    expect(shapesOf("C7")[0]).toBe("x32310");
    expect(shapesOf("Dm7")[0]).toBe("xx0211");
  });

  it("suggests standard fingers", () => {
    const [c] = chordShapes("C");
    expect(c?.fingers).toEqual([null, 3, 2, null, 1, null]);
    expect(c?.fingerCount).toBe(3);
    expect(c?.baseFret).toBe(1);
    expect(c?.barres).toEqual([]);
    expect(c?.bass.toString()).toBe("C3");
    expect(pitches(c?.notes ?? [])).toEqual(["C3", "E3", "G3", "C4", "E4"]);
    const [d] = chordShapes("D");
    expect(d?.fingers).toEqual([null, null, null, 1, 3, 2]);
    const [e] = chordShapes("E");
    expect(e?.fingers).toEqual([null, 2, 3, 1, null, null]);
  });

  it("finds the F barre chord with its barre", () => {
    const f = chordShapes("F").find((s) => formatChordShape(s) === "133211");
    expect(f).toBeDefined();
    expect(f?.barres).toEqual([
      { fret: 1, fromString: 0, toString: 5, finger: 1 },
    ]);
    expect(f?.fingers).toEqual([1, 3, 4, 2, 1, 1]);
    expect(f?.fingerCount).toBe(4);
    expect(shapesOf("F")[0]).toBe("133211");
  });

  it("detects E-shape and A-shape barres up the neck", () => {
    const a = chordShapes("A").find((s) => formatChordShape(s) === "577655");
    expect(a?.barres).toEqual([
      { fret: 5, fromString: 0, toString: 5, finger: 1 },
    ]);
    expect(a?.baseFret).toBe(5);
    const bm = chordShapes("Bm").find((s) => formatChordShape(s) === "x24432");
    expect(bm?.barres).toEqual([
      { fret: 2, fromString: 1, toString: 5, finger: 1 },
    ]);
    expect(bm?.fingers).toEqual([null, 1, 3, 4, 2, 1]);
    const c = chordShapes("C").find((s) => formatChordShape(s) === "x35553");
    expect(c?.barres[0]).toMatchObject({ fret: 3, fromString: 1, toString: 5 });
  });

  it("plays drop-D power chords with one finger", () => {
    const dropD = fretted("guitar-drop-d");
    expect(shapesOf("D5", { instrument: dropD })).toContain("000xxx");
    const [f5] = chordShapes("F5", { instrument: dropD });
    expect(formatChordShape(f5 ?? { frets: [] })).toBe("333xxx");
    expect(f5?.barres).toEqual([
      { fret: 3, fromString: 0, toString: 2, finger: 1 },
    ]);
    expect(f5?.fingerCount).toBe(1);
  });

  it("plays ukulele chords, ignoring the re-entrant bass", () => {
    expect(shapesOf("C", { instrument: "ukulele" })[0]).toBe("0003");
    expect(shapesOf("G", { instrument: "ukulele" })[0]).toBe("0232");
    expect(shapesOf("F", { instrument: "ukulele" })[0]).toBe("2010");
    expect(shapesOf("Am", { instrument: "ukulele" })[0]).toBe("2000");
    // Asking for the root in the bass excludes 0232 (its lowest pitch is D4).
    expect(
      shapesOf("G", { instrument: "ukulele", inversions: false })
    ).not.toContain("0232");
  });

  it("plays on other instruments", () => {
    expect(shapesOf("G", { instrument: "mandolin" })[0]).toBe("0023");
    expect(shapesOf("G", { instrument: "banjo" })[0]).toBe("00000");
  });

  it("puts a slash bass lowest", () => {
    const shapes = chordShapes("C", { bass: "E" });
    expect(shapes.length).toBeGreaterThan(0);
    for (const s of shapes) expect(s.bass.letter).toBe("E");
    expect(formatChordShape(shapes[0] ?? { frets: [] })).toBe("032010");
    // A bass outside the chord is added as an extra tone.
    const [cd] = chordShapes("C", { bass: "D" });
    expect(cd?.bass.letter).toBe("D");
    expect(cd?.notes.map((n) => n.letter)).toContain("E");
  });

  it("honours a bass carried on the chord", () => {
    const base = Chord.from("C");
    const slash = Object.assign(Object.create(Chord.prototype), base, {
      bass: new Note("G3"),
    }) as Chord;
    const shapes = chordShapes(slash);
    for (const s of shapes) expect(s.bass.letter).toBe("G");
    expect(formatChordShape(shapes[0] ?? { frets: [] })).toBe("332010");
  });

  it("allows inversions on request", () => {
    const shapes = chordShapes("C", { inversions: true });
    const basses = new Set(shapes.map((s) => s.bass.letter));
    expect([...basses].sort()).toEqual(["C", "E", "G"]);
  });

  it("may omit the fifth of four-note chords", () => {
    const g7 = chordShapes("G7");
    expect(g7.some((s) => !s.notes.some((n) => n.letter === "D"))).toBe(true);
    const strict = chordShapes("G7", { omitFifth: false });
    for (const s of strict) {
      expect(s.notes.some((n) => n.letter === "D")).toBe(true);
    }
    // Triads always keep the fifth.
    for (const s of chordShapes("C")) {
      expect(s.notes.some((n) => n.letter === "G")).toBe(true);
    }
    // A diminished fifth is never dropped.
    for (const s of chordShapes("Cm7b5")) {
      expect(s.notes.some((n) => n.toString().startsWith("Gb"))).toBe(true);
    }
  });

  it("keeps every shape within the limits", () => {
    for (const symbol of ["C", "F#m", "Bb7", "Ebmaj7", "Abm7"]) {
      const shapes = chordShapes(symbol);
      expect(shapes.length).toBeGreaterThan(0);
      for (const s of shapes) {
        const fretted = s.frets.filter((f): f is number => f !== null && f > 0);
        if (fretted.length > 0) {
          expect(
            Math.max(...fretted) - Math.min(...fretted) + 1
          ).toBeLessThanOrEqual(4);
          expect(Math.max(...fretted)).toBeLessThanOrEqual(15);
        }
        expect(s.fingerCount).toBeLessThanOrEqual(4);
        expect(s.frets.filter((f) => f !== null).length).toBeGreaterThanOrEqual(
          3
        );
      }
      const scores = shapes.map((s) => s.score);
      expect([...scores].sort((a, b) => a - b)).toEqual(scores);
    }
    expect(chordShapes("C", { limit: 3 }).length).toBe(3);
    expect(
      chordShapes("C", { maxFret: 5 }).every((s) =>
        s.frets.every((f) => f === null || f <= 5)
      )
    ).toBe(true);
    expect(
      chordShapes("C", { maxFingers: 3 }).every((s) => s.fingerCount <= 3)
    ).toBe(true);
  });

  it("ranks interior mutes below full shapes", () => {
    const shapes = chordShapes("C");
    const i = shapes.findIndex((s) => formatChordShape(s) === "x3x010");
    expect(i).toBeGreaterThan(0);
  });

  it("counts frets from the capo", () => {
    const capo2 = fretted("guitar", { capo: 2 });
    // D sounds as a C shape behind capo 2.
    expect(shapesOf("D", { instrument: capo2 })[0]).toBe("x32010");
  });

  it("returns no shapes for chords too big for the instrument", () => {
    expect(chordShapes("C13", { instrument: "ukulele" })).toEqual([]);
  });

  it("rejects bad options", () => {
    expect(() => chordShapes("C", { maxSpan: 0 })).toThrow("maxSpan");
    expect(() => chordShapes("C", { maxFret: -1 })).toThrow("maxFret");
    expect(() => chordShapes("C", { maxFingers: 0 })).toThrow("maxFingers");
    expect(() => chordShapes("Q")).toThrow();
  });

  it("formats shapes", () => {
    expect(formatChordShape({ frets: [null, 3, 2, 0, 1, 0] })).toBe("x32010");
    expect(formatChordShape({ frets: [8, 10, 10, 9, 8, 8] })).toBe(
      "8-10-10-9-8-8"
    );
  });
});

describe("capo suggestions", () => {
  it("suggests capo 1 or 3 for a song in Eb", () => {
    const ranked = suggestCapo(["Eb", "Ab", "Bb", "Cm"], { key: "Eb major" });
    // Both are standard answers with one barre each (F or Bm): one leads,
    // and both are in the top three.
    expect([1, 3]).toContain(ranked[0]?.capo as number);
    const top3 = ranked.slice(0, 3).map((s) => s.capo);
    expect(top3).toContain(1);
    expect(top3).toContain(3);
    const capo1 = ranked.find((s) => s.capo === 1);
    expect(capo1?.shapeKey).toBe("D major");
    expect(capo1?.chords.map((c) => c.shape)).toEqual(["D", "G", "A", "Bm"]);
    expect(ranked[0]?.chords.map((c) => c.chord)).toEqual([
      "Eb",
      "Ab",
      "Bb",
      "Cm",
    ]);
    const capo3 = ranked.find((s) => s.capo === 3);
    expect(capo3?.shapeKey).toBe("C major");
    expect(capo3?.chords.map((c) => c.shape)).toEqual(["C", "F", "G", "Am"]);
    expect(formatChordShape(capo3?.chords[0]?.voicing ?? { frets: [] })).toBe(
      "x32010"
    );
    const none = ranked.find((s) => s.capo === 0);
    expect(none?.score).toBeGreaterThan(ranked[0]?.score ?? 0);
  });

  it("prefers no capo for open-position songs", () => {
    const ranked = suggestCapo(["G", "C", "D", "Em"]);
    expect(ranked[0]?.capo).toBe(0);
    expect(ranked[0]?.shapeKey).toBeUndefined();
  });

  it("merges repeated chords and names minor keys and qualities", () => {
    const ranked = suggestCapo(["F#m", "F#m", "Bm7", "C#7"], {
      key: "F# minor",
    });
    expect(ranked[0]?.chords.length).toBe(3);
    const capo2 = ranked.find((s) => s.capo === 2);
    expect(capo2?.shapeKey).toBe("E minor");
    expect(capo2?.chords.map((c) => c.shape)).toEqual(["Em", "Am7", "B7"]);
  });

  it("works on other instruments and limits", () => {
    const uke = suggestCapo(["Bb", "Eb", "F"], {
      instrument: "ukulele",
      maxCapo: 3,
    });
    expect(uke.every((s) => s.capo <= 3)).toBe(true);
    expect(uke.length).toBeGreaterThan(0);
    const objects = suggestCapo([
      Chord.from("A"),
      { root: "D", quality: "maj" },
    ]);
    expect(objects[0]?.chords.map((c) => c.chord)).toEqual(["A", "D"]);
  });

  it("skips capo positions where a chord has no shape", () => {
    expect(suggestCapo(["C13"], { instrument: "ukulele" })).toEqual([]);
  });

  it("rejects bad input", () => {
    expect(() => suggestCapo([])).toThrow("at least one chord");
    expect(() => suggestCapo(["C"], { maxCapo: -1 })).toThrow("maxCapo");
    expect(() => suggestCapo(["C"], { maxCapo: 30 })).toThrow("maxCapo");
  });
});

describe("renderTab", () => {
  it("renders six lines with string names, highest string on top", () => {
    const text = renderTab(tabFingering(["E4", "F4", "G4"]));
    expect(text.split("\n")).toEqual([
      "e|-0-1-3-|",
      "B|-------|",
      "G|-------|",
      "D|-------|",
      "A|-------|",
      "E|-------|",
    ]);
  });

  it("stacks chords in one column and widens for two-digit frets", () => {
    const text = renderTab(tabFingering([["E2", "B2", "E3"], "E5"]));
    expect(text.split("\n")).toEqual([
      "e|---12-|",
      "B|------|",
      "G|------|",
      "D|-2----|",
      "A|-2----|",
      "E|-0----|",
    ]);
  });

  it("draws bar lines for a meter", () => {
    const tab = tabFingering(melody(["E4", "E4", "E4", "E4"], "q"));
    expect(renderTab(tab, { meter: "3/4" }).split("\n")[0]).toBe(
      "e|-0-0-0-|-0-|"
    );
    // A whole bar of rest shows as an empty bar.
    const gap = tabFingering([
      { pitch: "E4", start: 0, duration: 1 },
      { pitch: "F4", start: 8, duration: 1 },
    ]);
    expect(renderTab(gap, { meter: "4/4" }).split("\n")[0]).toBe(
      "e|-0-|-|-1-|"
    );
  });

  it("spaces by timing when beatWidth is set", () => {
    const tab = tabFingering(melody(["E4", "F4"], ["h", "q"]));
    expect(renderTab(tab, { beatWidth: 2 }).split("\n")[0]).toBe("e|-0---1-|");
  });

  it("labels other instruments and repeated string names", () => {
    const uke = renderTab(tabFingering(["C4"], { instrument: "ukulele" }));
    expect(uke.split("\n").map((l) => l[0])).toEqual(["A", "E", "C", "G"]);
    const dropD = renderTab(
      tabFingering(["D2"], { instrument: "guitar-drop-d" })
    );
    expect(dropD.split("\n").map((l) => l[0])).toEqual([
      "E",
      "B",
      "G",
      "d",
      "A",
      "D",
    ]);
    const open = renderTab(
      tabFingering(["F#3"], { instrument: "guitar-open-d" })
    );
    expect(open.split("\n").map((l) => l.slice(0, 3))).toEqual([
      "d |",
      "a |",
      "F#|",
      "d |",
      "A |",
      "D |",
    ]);
  });

  it("wraps long tabs into systems", () => {
    const tab = tabFingering(Array.from({ length: 30 }, () => "E5"));
    const systems = renderTab(tab, { width: 40 }).split("\n\n");
    expect(systems.length).toBeGreaterThan(1);
    for (const sys of systems) {
      const lines = sys.split("\n");
      expect(lines.length).toBe(6);
      for (const l of lines) expect(l.length).toBeLessThanOrEqual(40);
      expect(lines[0]?.startsWith("e|-")).toBe(true);
    }
    const barred = renderTab(tab, { width: 40, meter: "4/4" }).split("\n\n");
    for (const sys of barred) {
      expect(sys.split("\n")[0]?.endsWith("-|")).toBe(true);
    }
    expect(renderTab(tab, { width: 0 }).includes("\n\n")).toBe(false);
  });

  it("rejects bad options", () => {
    const tab = tabFingering(["E4"]);
    expect(() => renderTab(tab, { spacing: -1 })).toThrow("spacing");
    expect(() => renderTab(tab, { width: 1.5 })).toThrow("width");
    expect(() => renderTab(tab, { beatWidth: 0 })).toThrow("beatWidth");
  });
});

describe("standard forms rank first", () => {
  const first = (c: string) =>
    formatChordShape(chordShapes(c)[0] ?? { frets: [] });
  it("open chords", () => {
    expect(["C", "G", "D", "A", "E", "Am", "Em", "Dm"].map(first)).toEqual([
      "x32010",
      "320003",
      "xx0232",
      "x02220",
      "022100",
      "x02210",
      "022000",
      "xx0231",
    ]);
    expect(first("C7")).toBe("x32310");
    expect(first("G7")).toBe("320001");
    expect(first("B7")).toBe("x21202");
    expect(first("Cmaj7")).toBe("x32000");
    expect(first("Dm7")).toBe("xx0211");
    expect(first("Esus4")).toBe("022200");
    expect(first("Asus2")).toBe("x02200");
  });
  it("barre chords", () => {
    expect(first("F")).toBe("133211");
    expect(first("Bm")).toBe("x24432");
    expect(first("Bb")).toBe("x13331");
    expect(first("F#m")).toBe("244222");
    expect(first("C#m")).toBe("x46654");
    expect(first("Gm")).toBe("355333");
    expect(first("Eb")).toBe("xx1343");
  });
  it("slash chords", () => {
    expect(first("C/E")).toBe("032010");
    expect(first("G/B")).toBe("x20003");
    expect(first("D/F#")).toBe("200232");
  });
  it("other tunings get no standard-form bonus", () => {
    const dropD = chordShapes("D", { instrument: "guitar-drop-d" })[0];
    expect(dropD?.frets[0]).toBe(0);
  });
});
