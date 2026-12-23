import { describe, expect, test } from "bun:test";
import { fretted } from "../fretboard/instrument.js";
import { tabPart } from "../fretboard/part.js";
import { melody } from "../sequence/stream.js";
import { fromABC } from "./abc-parse.js";
import { toABC } from "./abc.js";
import { fromMusicXML } from "./musicxml-parse.js";
import { toMusicXML } from "./musicxml.js";
import type { MultiPartScore, Score } from "./score.js";

const leadSheet: Score = {
  title: "Lead sheet",
  key: "G major",
  tempo: 100,
  events: [
    { notes: ["B4"], duration: "2", symbol: "G", lyric: "Hel", mark: "A" },
    { notes: ["A4"], duration: "2", symbol: "D/F#", lyric: "lo" },
    { notes: ["G4"], duration: "1", symbol: "Em7(add11)", lyric: "world" },
    { notes: ["D5"], duration: "1", symbol: "C7(b9,#11)", tempo: 80 },
    {
      notes: ["E5"],
      duration: "1",
      key: "D major",
      timeSignature: "3/4",
      symbol: "Gm(maj7)",
      mark: "B",
    },
  ],
};

describe("MusicXML lead sheets", () => {
  const xml = toMusicXML(leadSheet);

  test("harmony elements", () => {
    expect(xml).toContain("<root-step>G</root-step>");
    expect(xml).toContain('<kind text="">major</kind>');
    expect(xml).toContain("<bass-step>F</bass-step>");
    expect(xml).toContain("<bass-alter>1</bass-alter>");
    expect(xml).toContain('<kind text="7b9#11">dominant</kind>');
    expect(xml).toContain('<kind text="mMaj7">major-minor</kind>');
  });

  test("lyrics, marks, and changes", () => {
    expect(xml).toContain("<text>Hel</text>");
    expect(xml).toContain("<rehearsal>A</rehearsal>");
    expect(xml).toContain("<rehearsal>B</rehearsal>");
    expect(xml).toContain('<sound tempo="80"/>');
    expect(xml.match(/<fifths>/g)?.length).toBe(2);
    expect(xml).toContain("<fifths>2</fifths>");
    expect(xml).toContain("<beats>3</beats>");
  });

  test("everything reads back", () => {
    const doc = fromMusicXML(xml);
    const part = doc.parts[0];
    expect(part?.harmony.map((h) => h.chord.toString())).toEqual([
      "G",
      "D/F#",
      "Em7add11",
      "C7b9#11",
      "GmMaj7",
    ]);
    expect(part?.harmony.map((h) => h.start)).toEqual([0, 2, 4, 8, 12]);
    expect(part?.lyrics).toEqual([
      { start: 0, text: "Hel" },
      { start: 2, text: "lo" },
      { start: 4, text: "world" },
    ]);
    expect(doc.marks).toEqual([
      { start: 0, text: "A" },
      { start: 12, text: "B" },
    ]);
    expect(doc.tempoChanges).toEqual([
      { start: 0, tempo: 100 },
      { start: 8, tempo: 80 },
    ]);
    expect(doc.keyChanges.map((k) => [k.start, k.key.toString()])).toEqual([
      [0, "G major"],
      [12, "D major"],
    ]);
    expect(
      doc.timeSignatureChanges.map((t) => [t.start, t.timeSignature.numerator])
    ).toEqual([
      [0, 4],
      [12, 3],
    ]);
    expect(doc.key?.toString()).toBe("G major");
    expect(doc.stream.map((e) => e.pitch.toString())).toEqual([
      "B4",
      "A4",
      "G4",
      "D5",
      "E5",
    ]);
  });

  test("a symbol over a rest", () => {
    const doc = fromMusicXML(toMusicXML([{ duration: "1", symbol: "Am" }]));
    expect(doc.parts[0]?.harmony[0]?.chord.toString()).toBe("Am");
    expect(doc.stream).toEqual([]);
  });

  test("key or time changes inside a measure are rejected", () => {
    expect(() =>
      toMusicXML([{ notes: ["C4"] }, { notes: ["D4"], key: "G major" }])
    ).toThrow("must start a measure");
  });
});

describe("MusicXML parts, voices, and tablature", () => {
  const band: MultiPartScore = {
    title: "Band",
    parts: [
      {
        name: "Piano",
        voices: [
          [
            { notes: ["E5"], duration: "1" },
            { notes: ["D5"], duration: "1" },
          ],
          [{ notes: ["C4", "G4"], duration: "1" }],
        ],
      },
      {
        name: "Bass",
        clef: "bass",
        events: [{ notes: ["C2"], duration: "1" }],
      },
      {
        ...tabPart([["E2", "B2", "E3"]], {
          instrument: "guitar",
          duration: "2",
        }),
        name: "Guitar",
      },
      {
        name: "Guitar 2",
        tab: fretted("guitar"),
        events: [
          { notes: ["C4"], duration: "1", positions: [{ string: 3, fret: 5 }] },
        ],
      },
    ],
  };
  const xml = toMusicXML(band);

  test("one part per instrument, with clefs", () => {
    expect(xml.match(/<score-part id=/g)?.length).toBe(4);
    expect(xml).toContain("<part-name>Bass</part-name>");
    expect(xml).toContain("<sign>F</sign>");
    expect(xml).toContain("<sign>TAB</sign>");
    expect(xml).toContain("<staff-lines>6</staff-lines>");
    expect(xml).toContain("<backup>");
    expect(xml).toContain("<voice>2</voice>");
  });

  test("tab technicals: fingered by tabPart, or given", () => {
    expect(xml).toContain("<string>6</string>\n<fret>0</fret>");
    expect(xml).toContain("<string>3</string>\n<fret>5</fret>");
    const doc = fromMusicXML(xml);
    expect(
      doc.parts[2]?.tab.map((t) => [t.pitch.toString(), t.string, t.fret])
    ).toEqual([
      ["E2", 0, 0],
      ["B2", 1, 2],
      ["E3", 2, 2],
    ]);
    expect(doc.parts[3]?.tab.map((t) => [t.string, t.fret])).toEqual([[3, 5]]);
  });

  test("parts read back in step", () => {
    const doc = fromMusicXML(xml);
    expect(doc.parts.map((p) => p.name)).toEqual([
      "Piano",
      "Bass",
      "Guitar",
      "Guitar 2",
    ]);
    const piano = doc.parts[0]?.stream.map((e) => [
      e.pitch.toString(),
      e.start,
    ]);
    expect(piano).toEqual([
      ["E5", 0],
      ["C4", 0],
      ["G4", 0],
      ["D5", 4],
    ]);
    expect(doc.parts[1]?.stream[0]?.start).toBe(0);
  });

  test("a capo is written in the staff details", () => {
    const capo = toMusicXML({
      parts: [tabPart(["F#2"], { instrument: fretted("guitar", { capo: 2 }) })],
    });
    expect(capo).toContain("<capo>2</capo>");
    expect(capo).toContain("<fret>0</fret>");
  });

  test("tab errors", () => {
    expect(() => tabPart(["C1"], { instrument: "guitar" })).toThrow();
    const guitar = fretted("guitar");
    expect(() =>
      toMusicXML({ parts: [{ tab: guitar, events: [{ notes: ["E2"] }] }] })
    ).toThrow("build it with tabPart()");
    expect(() =>
      toMusicXML({
        parts: [
          {
            tab: guitar,
            events: [
              { notes: ["C4", "E4"], positions: [{ string: 3, fret: 5 }] },
            ],
          },
        ],
      })
    ).toThrow("2 notes but 1 tab positions");
    expect(() =>
      toMusicXML({
        parts: [
          {
            tab: guitar,
            events: [{ notes: ["C4"], positions: [{ string: 6, fret: 1 }] }],
          },
        ],
      })
    ).toThrow("is not on the guitar");
  });

  test("tabPart keeps a stream's rhythm and rests", () => {
    const part = tabPart(melody(["E3", null, "G3"], ["8", "8", "q"]));
    expect(part.events?.map((e) => e.notes?.length ?? 0)).toEqual([1, 0, 1]);
    expect(part.events?.map((e) => e.positions?.[0]?.fret)).toEqual([
      2,
      undefined,
      0,
    ]);
    expect(part.name).toBe("guitar");
  });
});

describe("ABC lead sheets", () => {
  const abc = toABC(leadSheet);

  test("symbols, lyrics, and inline fields", () => {
    expect(abc).toContain('"G"B4');
    expect(abc).toContain('"D/F#"A4');
    expect(abc).toContain("[P:A]");
    expect(abc).toContain("[Q:1/4=80]");
    expect(abc).toContain("[K:D]");
    expect(abc).toContain("[M:3/4]");
    expect(abc).toContain("w:Hel lo world * *");
  });

  test("reads back", () => {
    const tune = fromABC(abc);
    expect(tune.harmony.map((h) => h.chord.toString())).toEqual([
      "G",
      "D/F#",
      "Em7add11",
      "C7b9#11",
      "GmMaj7",
    ]);
    expect(tune.harmony.map((h) => h.start)).toEqual([0, 2, 4, 8, 12]);
    expect(tune.lyrics).toEqual([
      { start: 0, text: "Hel" },
      { start: 2, text: "lo" },
      { start: 4, text: "world" },
    ]);
    expect(tune.marks).toEqual([
      { start: 0, text: "A" },
      { start: 12, text: "B" },
    ]);
    expect(tune.tempoChanges).toEqual([{ start: 8, tempo: 80 }]);
    expect(tune.keyChanges).toEqual([{ start: 12, key: "D" }]);
    // the key change sharpens what follows
    expect(
      fromABC("X:1\nK:C\nF2 [K:G] F2 |]").stream.map((e) => e.pitch.toString())
    ).toEqual(["F4", "F#4"]);
  });

  test("text annotations are not chords", () => {
    const tune = fromABC('X:1\nK:C\n"^rit." C2 "Am" A2 |]');
    expect(tune.harmony.map((h) => h.chord.toString())).toEqual(["Am"]);
  });

  test("lyric alignment: skips, holds, hyphens, and ties", () => {
    const tune = fromABC("X:1\nK:C\nC2 D2- D2 E2 F2 |]\nw:a-men * so");
    expect(tune.lyrics).toEqual([
      { start: 0, text: "a" },
      { start: 1, text: "men" },
      { start: 4, text: "so" },
    ]);
  });
});

describe("ABC voices", () => {
  const abc = toABC({
    parts: [
      { name: "Melody", events: [{ notes: ["E5"], duration: "1" }] },
      {
        name: "Bass",
        clef: "bass",
        events: [{ notes: ["C3"], duration: "1" }],
      },
    ],
  });

  test("written as V: voices", () => {
    expect(abc).toContain('V:1 name="Melody" clef=treble');
    expect(abc).toContain('V:2 name="Bass" clef=bass');
    expect(abc).toContain("[V:2]");
  });

  test("voices sound together when read back", () => {
    const tune = fromABC(abc);
    expect(tune.voices.map((v) => v.name)).toEqual(["Melody", "Bass"]);
    expect(tune.stream.map((e) => [e.pitch.toString(), e.start])).toEqual([
      ["E5", 0],
      ["C3", 0],
    ]);
  });

  test("V: lines and inline [V:] switch voices", () => {
    const tune = fromABC(
      "X:1\nL:1/4\nK:C\nV:1\nC D |]\nV:2\nE, F, |]\n[V:1] E F |]"
    );
    expect(
      tune.voices.map((v) => v.stream.map((e) => e.pitch.toString()))
    ).toEqual([
      ["C4", "D4", "E4", "F4"],
      ["E3", "F3"],
    ]);
    expect(tune.voices[1]?.stream[0]?.start).toBe(0);
  });
});

describe("MusicXML reader edge cases", () => {
  const wrap = (measure: string) =>
    `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>X</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>${measure}</measure></part></score-partwise>`;

  test("a <kind> without text, and text that is not a symbol", () => {
    const doc = fromMusicXML(
      wrap(
        "<harmony><root><root-step>D</root-step></root><kind>dominant-ninth</kind></harmony>" +
          '<harmony><root><root-step>B</root-step><root-alter>-1</root-alter></root><kind text="weird">major-seventh</kind><bass><bass-step>D</bass-step></bass></harmony>' +
          "<harmony><root><root-step>C</root-step></root><kind>other</kind></harmony>" +
          "<harmony><kind>major</kind></harmony>" +
          "<note><rest/><duration>4</duration></note>"
      )
    );
    expect(doc.parts[0]?.harmony.map((h) => h.chord.toString())).toEqual([
      "D9",
      "Bbmaj7/D",
    ]);
  });

  test("a bare <sound tempo> sets and changes the tempo", () => {
    const doc = fromMusicXML(
      wrap(
        '<sound tempo="72"/><note><rest/><duration>2</duration></note><sound tempo="90"/><note><rest/><duration>2</duration></note>'
      )
    );
    expect(doc.tempo).toBe(72);
    expect(doc.tempoChanges).toEqual([
      { start: 0, tempo: 72 },
      { start: 2, tempo: 90 },
    ]);
  });
});

describe("ABC writer edge cases", () => {
  test("a shorter voice is padded with whole-measure rests", () => {
    const abc = toABC({
      parts: [
        {
          events: [
            { notes: ["C4"], duration: "1" },
            { notes: ["D4"], duration: "1" },
          ],
        },
        { events: [{ notes: ["C3"], duration: "1" }] },
      ],
    });
    expect(abc).toContain("C,8 | z8 |]");
  });

  test("key changes in later voices change their accidentals silently", () => {
    const abc = toABC({
      parts: [
        {
          events: [
            { notes: ["C4"], duration: "1" },
            { notes: ["F#4"], duration: "1", key: "G major" },
          ],
        },
        {
          voices: [
            [
              { notes: ["C3"], duration: "1" },
              { notes: ["F#3"], duration: "1", key: "G major" },
            ],
          ],
        },
      ],
    });
    expect(abc).toContain("[K:G]");
    const second = abc.split("[V:2]")[1] ?? "";
    expect(second).not.toContain("[K:");
    expect(second).toContain("F,8");
  });
});
