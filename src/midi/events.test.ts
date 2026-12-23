import { describe, expect, test } from "bun:test";
import { midiToSequence, sequenceToMidi } from "../sequence/convert.js";
import { melody } from "../sequence/stream.js";
import { justIntonation } from "../tuning/historical.js";
import { midiToNoteStream, noteStreamToMidi } from "./convert.js";
import { mergeMidi } from "./merge.js";
import {
  GM_PROGRAMS,
  GM_PROGRAM_NAMES,
  gmProgram,
  gmProgramName,
  programAt,
} from "./programs.js";
import { parseMidi } from "./reader.js";
import { retuneMidi } from "./retune.js";
import { applySustain } from "./sustain.js";
import type { MidiFile, MidiNote, MidiTrack } from "./types.js";
import { writeMidi } from "./writer.js";

/** A one-track SMF (format 0, PPQ 480) around raw track-event bytes. */
function smf(events: number[]): Uint8Array {
  const body = [...events, 0x00, 0xff, 0x2f, 0x00];
  return Uint8Array.from([
    ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0],
    ...[0x4d, 0x54, 0x72, 0x6b],
    (body.length >> 24) & 0xff,
    (body.length >> 16) & 0xff,
    (body.length >> 8) & 0xff,
    body.length & 0xff,
    ...body,
  ]);
}

const note = (
  n: number,
  start: number,
  duration: number,
  channel = 0
): MidiNote => ({ note: n, start, duration, velocity: 80, channel });

function oneTrack(track: MidiTrack): MidiFile {
  return { format: 0, ppq: 480, tracks: [track] };
}

describe("program changes", () => {
  test("are read with tick and channel, including running status", () => {
    const file = parseMidi(
      smf([0x00, 0xc0, 32, 0x00, 0xc1, 40, 0x83, 0x60, 0xc0, 0x00, 0x00, 33])
    );
    expect(file.tracks[0]?.programs).toEqual([
      { tick: 0, channel: 0, program: 32 },
      { tick: 0, channel: 1, program: 40 },
      { tick: 480, channel: 0, program: 0 },
      { tick: 480, channel: 0, program: 33 },
    ]);
  });

  test("round-trip through write and parse", () => {
    const file = oneTrack({
      notes: [note(40, 0, 480), note(64, 480, 480, 1)],
      programs: [
        { tick: 0, channel: 0, program: 33 },
        { tick: 0, channel: 1, program: 0 },
        { tick: 480, channel: 1, program: 48 },
      ],
    });
    const back = parseMidi(writeMidi(file));
    expect(back.tracks[0]?.programs).toEqual(file.tracks[0]?.programs);
  });

  test("are written before note-ons at the same tick", () => {
    const bytes = writeMidi(
      oneTrack({
        notes: [note(60, 0, 480)],
        programs: [{ tick: 0, channel: 0, program: 5 }],
      })
    );
    const c0 = bytes.indexOf(0xc0);
    const on = bytes.indexOf(0x90);
    expect(c0).toBeGreaterThan(0);
    expect(c0).toBeLessThan(on);
  });

  test("files without them parse with no programs field", () => {
    const back = parseMidi(writeMidi(oneTrack({ notes: [note(60, 0, 1)] })));
    expect(back.tracks[0]).toEqual({ notes: [note(60, 0, 1)] });
    expect(back.timeSignatureMap).toBeUndefined();
    expect(back.keySignatures).toBeUndefined();
    expect(back.markers).toBeUndefined();
  });

  test("bad values throw on write", () => {
    const bad = (program: number, channel = 0, tick = 0) =>
      writeMidi(
        oneTrack({ notes: [], programs: [{ tick, channel, program }] })
      );
    expect(() => bad(128)).toThrow(RangeError);
    expect(() => bad(1.5)).toThrow("program must be an integer 0–127");
    expect(() => bad(0, 16)).toThrow("channel");
    expect(() => bad(0, 0, -1)).toThrow("tick");
  });

  test("a data byte with the high bit set is malformed", () => {
    expect(() => parseMidi(smf([0x00, 0xc0, 0x90]))).toThrow("program change");
  });

  test("stream converters take a program by number or name", () => {
    const stream = [{ pitch: "C2", start: 0, duration: 0.5 }];
    expect(
      noteStreamToMidi(stream, { channel: 2, program: "Acoustic Bass" })
        .tracks[0]?.programs
    ).toEqual([{ tick: 0, channel: 2, program: 32 }]);
    expect(
      sequenceToMidi(melody(["C2"], "q"), { program: 24, name: "Gtr" })
        .tracks[0]
    ).toMatchObject({
      name: "Gtr",
      programs: [{ tick: 0, channel: 0, program: 24 }],
    });
    expect(noteStreamToMidi(stream).tracks[0]?.programs).toBeUndefined();
    expect(sequenceToMidi(melody(["C2"], "q")).tracks[0]).toEqual({
      notes: [note(36, 0, 480)],
    });
    expect(() => noteStreamToMidi(stream, { program: "kazoo" })).toThrow(
      RangeError
    );
    expect(() => sequenceToMidi(melody(["C2"], "q"), { program: -1 })).toThrow(
      RangeError
    );
  });
});

describe("General MIDI program table", () => {
  test("has 128 names with unique lookup keys", () => {
    expect(GM_PROGRAM_NAMES).toHaveLength(128);
    expect(Object.keys(GM_PROGRAMS)).toHaveLength(128);
    GM_PROGRAM_NAMES.forEach((name, i) => {
      expect(gmProgram(name)).toBe(i);
      expect(gmProgramName(i)).toBe(name);
    });
  });

  test("lookup ignores case, brackets, and separators", () => {
    expect(gmProgram("acoustic bass")).toBe(32);
    expect(gmProgram("ACOUSTIC_BASS")).toBe(32);
    expect(gmProgram("  acoustic   bass ")).toBe(32);
    expect(gmProgram("electric bass finger")).toBe(33);
    expect(gmProgram("honky tonk piano")).toBe(3);
    expect(gmProgram("Lead 8 (bass + lead)")).toBe(87);
    expect(gmProgram("gunshot")).toBe(127);
  });

  test("bad input throws", () => {
    expect(() => gmProgram("")).toThrow(RangeError);
    expect(() => gmProgram("piano")).toThrow("unknown General MIDI program");
    expect(() => gmProgram(Number.NaN)).toThrow(RangeError);
    expect(() => gmProgram(null as unknown as string)).toThrow(TypeError);
    expect(() => gmProgramName(128)).toThrow(RangeError);
    expect(() => gmProgramName(0.5)).toThrow(RangeError);
  });

  test("programAt finds the latest change at or before a tick", () => {
    const programs = [
      { tick: 480, channel: 0, program: 2 },
      { tick: 0, channel: 0, program: 1 },
      { tick: 480, channel: 0, program: 3 },
    ];
    expect(programAt(programs, 0, 0)).toBe(1);
    expect(programAt(programs, 0, 479)).toBe(1);
    expect(programAt(programs, 0, 480)).toBe(3);
    expect(programAt([], 0, 0)).toBeUndefined();
  });
});

describe("control changes", () => {
  test("are read, including running status, and round-trip", () => {
    const file = parseMidi(
      smf([0x00, 0xb0, 7, 100, 0x00, 64, 127, 0x83, 0x60, 0xb3, 64, 0])
    );
    const controllers = [
      { tick: 0, channel: 0, controller: 7, value: 100 },
      { tick: 0, channel: 0, controller: 64, value: 127 },
      { tick: 480, channel: 3, controller: 64, value: 0 },
    ];
    expect(file.tracks[0]?.controllers).toEqual(controllers);
    expect(parseMidi(writeMidi(file)).tracks[0]?.controllers).toEqual(
      controllers
    );
  });

  test("bad values throw on write", () => {
    const bad = (controller: number, value: number) =>
      writeMidi(
        oneTrack({
          notes: [],
          controllers: [{ tick: 0, channel: 0, controller, value }],
        })
      );
    expect(() => bad(128, 0)).toThrow("controller number");
    expect(() => bad(64, 128)).toThrow("controller value");
    expect(() => bad(64, -1)).toThrow(RangeError);
  });

  test("a data byte with the high bit set is malformed", () => {
    expect(() => parseMidi(smf([0x00, 0xb0, 64, 0x80]))).toThrow(
      "control change"
    );
  });
});

describe("applySustain", () => {
  const pedal = (tick: number, value: number, channel = 0) => ({
    tick,
    channel,
    controller: 64,
    value,
  });

  test("extends notes released under the pedal to the lift", () => {
    const file = oneTrack({
      notes: [note(60, 0, 100), note(64, 200, 100), note(67, 1000, 100)],
      controllers: [pedal(50, 127), pedal(500, 0)],
    });
    expect(applySustain(file).tracks[0]?.notes.map((n) => n.duration)).toEqual([
      500, 300, 100,
    ]);
  });

  test("a restruck key cuts its sustained note", () => {
    const file = oneTrack({
      notes: [note(60, 0, 100), note(60, 300, 100)],
      controllers: [pedal(0, 127), pedal(1000, 0)],
    });
    expect(applySustain(file).tracks[0]?.notes.map((n) => n.duration)).toEqual([
      300, 700,
    ]);
  });

  test("a restrike on another channel or pitch does not cut", () => {
    const file = oneTrack({
      notes: [note(60, 0, 100), note(60, 300, 100, 1), note(61, 300, 100)],
      controllers: [pedal(0, 127), pedal(1000, 0)],
    });
    expect(applySustain(file).tracks[0]?.notes.map((n) => n.duration)).toEqual([
      1000, 100, 700,
    ]);
  });

  test("never shortens a note that outlasts the next strike", () => {
    const file = oneTrack({
      notes: [note(60, 0, 500), note(60, 300, 100)],
      controllers: [pedal(0, 127), pedal(1000, 0)],
    });
    expect(applySustain(file).tracks[0]?.notes[0]?.duration).toBe(500);
  });

  test("a pedal that never lifts holds to the track's last event", () => {
    const file = oneTrack({
      notes: [note(60, 0, 100), note(62, 800, 400)],
      controllers: [pedal(0, 100)],
    });
    expect(applySustain(file).tracks[0]?.notes.map((n) => n.duration)).toEqual([
      1200, 400,
    ]);
  });

  test("values below 64 are pedal-up; the pedal is per channel", () => {
    const file = oneTrack({
      notes: [note(60, 0, 100), note(62, 0, 100, 1)],
      controllers: [pedal(0, 63), pedal(0, 127, 2), pedal(900, 0, 2)],
    });
    expect(applySustain(file)).toEqual(file);
  });

  test("pedal events at the release tick follow the release", () => {
    const down = oneTrack({
      notes: [note(60, 0, 100)],
      controllers: [pedal(100, 127), pedal(400, 0)],
    });
    expect(applySustain(down).tracks[0]?.notes[0]?.duration).toBe(100);
    const up = oneTrack({
      notes: [note(60, 0, 100)],
      controllers: [pedal(0, 127), pedal(100, 0)],
    });
    expect(applySustain(up).tracks[0]?.notes[0]?.duration).toBe(100);
  });

  test("re-pressing after a lift sustains only from there", () => {
    const file = oneTrack({
      notes: [note(60, 0, 100), note(62, 300, 100)],
      controllers: [
        pedal(0, 127),
        pedal(200, 0),
        pedal(350, 127),
        pedal(600, 0),
      ],
    });
    expect(applySustain(file).tracks[0]?.notes.map((n) => n.duration)).toEqual([
      200, 300,
    ]);
  });

  test("is pure, keeps controllers, and is idempotent", () => {
    const file = oneTrack({
      notes: [note(60, 0, 100), note(64, 0, 100)],
      controllers: [pedal(0, 127), pedal(480, 0)],
    });
    const snapshot = structuredClone(file);
    const once = applySustain(file);
    expect(file).toEqual(snapshot);
    expect(once.tracks[0]?.controllers).toEqual(file.tracks[0]?.controllers);
    expect(applySustain(once)).toEqual(once);
    // Unsorted controller input is handled the same way.
    const reversed = oneTrack({
      notes: file.tracks[0]?.notes ?? [],
      controllers: [pedal(480, 0), pedal(0, 127)],
    });
    expect(applySustain(reversed).tracks[0]?.notes).toEqual(
      once.tracks[0]?.notes ?? []
    );
  });

  test("tracks without pedal events are returned as they are", () => {
    const track: MidiTrack = { notes: [note(60, 0, 100)] };
    const file: MidiFile = { format: 0, ppq: 480, tracks: [track] };
    expect(applySustain(file).tracks[0]).toBe(track);
  });

  test("the stream conversions apply it only when asked", () => {
    const file: MidiFile = {
      ...oneTrack({
        notes: [note(60, 0, 240)],
        controllers: [pedal(0, 127), pedal(960, 0)],
      }),
      tempo: 500000,
    };
    expect(midiToNoteStream(file)[0]?.duration).toBe(0.25);
    expect(midiToNoteStream(file, { sustain: true })[0]?.duration).toBe(1);
    expect(midiToSequence(file)[0]?.duration).toBe(0.5);
    expect(midiToSequence(file, { sustain: true })[0]?.duration).toBe(2);
    expect(midiToSequence(file, { sustain: true, track: 0 })[0]?.duration).toBe(
      2
    );
  });
});

describe("meta events", () => {
  test("key signatures read as key names", () => {
    const file = parseMidi(
      smf([
        ...[0x00, 0xff, 0x59, 0x02, 0xfd, 0x00], // 3 flats, major
        ...[0x00, 0xff, 0x59, 0x02, 0x00, 0x01], // no accidentals, minor
        ...[0x10, 0xff, 0x59, 0x02, 0x07, 0x00], // 7 sharps, major
        ...[0x00, 0xff, 0x59, 0x02, 0xf9, 0x01], // 7 flats, minor
      ])
    );
    expect(file.keySignatures).toEqual([
      { tick: 0, key: "Eb major" },
      { tick: 0, key: "A minor" },
      { tick: 16, key: "C# major" },
      { tick: 16, key: "Ab minor" },
    ]);
  });

  test("every representable key round-trips", () => {
    const keys = [
      ..."Cb Gb Db Ab Eb Bb F C G D A E B F# C#"
        .split(" ")
        .map((t) => `${t} major`),
      ..."Ab Eb Bb F C G D A E B F# C# G# D# A#"
        .split(" ")
        .map((t) => `${t} minor`),
    ];
    const file: MidiFile = {
      ...oneTrack({ notes: [] }),
      keySignatures: keys.map((key, i) => ({ tick: i * 10, key })),
    };
    expect(parseMidi(writeMidi(file)).keySignatures).toEqual(
      file.keySignatures ?? []
    );
  });

  test("key names are read loosely on write", () => {
    const write = (key: string) =>
      parseMidi(
        writeMidi({
          ...oneTrack({ notes: [] }),
          keySignatures: [{ tick: 0, key }],
        })
      ).keySignatures?.[0]?.key;
    expect(write("eb")).toBe("Eb major");
    expect(write("f# minor")).toBe("F# minor");
    expect(write("C MAJOR")).toBe("C major");
  });

  test("unwritable keys throw", () => {
    const write = (key: string) =>
      writeMidi({
        ...oneTrack({ notes: [] }),
        keySignatures: [{ tick: 0, key }],
      });
    expect(() => write("G# major")).toThrow(RangeError);
    expect(() => write("Db minor")).toThrow("more than seven");
    expect(() => write("H major")).toThrow(SyntaxError);
    expect(() => write("C dorian")).toThrow("invalid key");
  });

  test("malformed key-signature events throw", () => {
    expect(() => parseMidi(smf([0x00, 0xff, 0x59, 0x01, 0x00]))).toThrow(
      "expected 2 data bytes"
    );
    expect(() => parseMidi(smf([0x00, 0xff, 0x59, 0x02, 0x08, 0x00]))).toThrow(
      "malformed key-signature"
    );
    expect(() => parseMidi(smf([0x00, 0xff, 0x59, 0x02, 0x00, 0x02]))).toThrow(
      "mode byte 2"
    );
  });

  test("markers and lyrics round-trip, including UTF-8 text", () => {
    const file: MidiFile = {
      format: 1,
      ppq: 480,
      tracks: [
        { notes: [] },
        {
          notes: [note(60, 0, 480)],
          lyrics: [
            { tick: 0, text: "Hel-" },
            { tick: 240, text: "lo" },
            { tick: 480, text: "café ♪ 🎵" },
          ],
        },
      ],
      markers: [
        { tick: 0, text: "Verse" },
        { tick: 1920, text: "Chorus" },
        { tick: 3840, text: "x".repeat(200) },
      ],
    };
    const back = parseMidi(writeMidi(file));
    expect(back.markers).toEqual(file.markers ?? []);
    expect(back.tracks[1]?.lyrics).toEqual(file.tracks[1]?.lyrics ?? []);
    expect(back.tracks[0]?.lyrics).toBeUndefined();
  });

  test("markers from any track collect on the file in tick order", () => {
    const track = (events: number[]) => {
      const body = [...events, 0x00, 0xff, 0x2f, 0x00];
      return [0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body];
    };
    const bytes = Uint8Array.from([
      ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, 0x01, 0xe0],
      ...track([0x20, 0xff, 0x06, 0x01, 0x42]),
      ...track([0x10, 0xff, 0x06, 0x01, 0x41]),
    ]);
    expect(parseMidi(bytes).markers).toEqual([
      { tick: 16, text: "A" },
      { tick: 32, text: "B" },
    ]);
  });

  test("text that is not valid UTF-8 reads as Latin-1", () => {
    const file = parseMidi(
      smf([0x00, 0xff, 0x05, 0x04, 0x63, 0x61, 0x66, 0xe9])
    );
    expect(file.tracks[0]?.lyrics).toEqual([{ tick: 0, text: "café" }]);
    // A truncated multi-byte sequence and an overlong form also fall back.
    expect(
      parseMidi(smf([0x00, 0xff, 0x06, 0x01, 0xc3])).markers?.[0]?.text
    ).toBe("Ã");
    expect(
      parseMidi(smf([0x00, 0xff, 0x06, 0x02, 0xc0, 0x80])).markers?.[0]?.text
    ).toBe("À\u0080");
  });

  test("text events with a bad tick throw on write", () => {
    expect(() =>
      writeMidi({
        ...oneTrack({ notes: [] }),
        markers: [{ tick: -5, text: "x" }],
      })
    ).toThrow("marker tick");
    expect(() =>
      writeMidi(oneTrack({ notes: [], lyrics: [{ tick: 0.5, text: "x" }] }))
    ).toThrow("lyric tick");
  });
});

describe("time-signature changes", () => {
  test("every change lands in timeSignatureMap; the first stays on timeSignature", () => {
    const file = parseMidi(
      smf([
        ...[0x00, 0xff, 0x58, 0x04, 4, 2, 24, 8],
        ...[0x8f, 0x00, 0xff, 0x58, 0x04, 6, 3, 36, 8], // tick 1920
        ...[0x8f, 0x00, 0xff, 0x58, 0x04, 3, 2, 24, 8], // tick 3840
      ])
    );
    expect(file.timeSignature).toEqual({ numerator: 4, denominator: 4 });
    expect(file.timeSignatureMap).toEqual([
      { tick: 0, timeSignature: { numerator: 4, denominator: 4 } },
      { tick: 1920, timeSignature: { numerator: 6, denominator: 8 } },
      { tick: 3840, timeSignature: { numerator: 3, denominator: 4 } },
    ]);
    const back = parseMidi(writeMidi(file));
    expect(back.timeSignatureMap).toEqual(file.timeSignatureMap ?? []);
    expect(back.timeSignature).toEqual(file.timeSignature as never);
  });

  test("a map replaces the single time signature on write", () => {
    const back = parseMidi(
      writeMidi({
        ...oneTrack({ notes: [] }),
        timeSignature: { numerator: 2, denominator: 4 },
        timeSignatureMap: [
          { tick: 0, timeSignature: { numerator: 3, denominator: 4 } },
          { tick: 1440, timeSignature: { numerator: 5, denominator: 8 } },
        ],
      })
    );
    expect(back.timeSignatureMap?.map((e) => e.timeSignature)).toEqual([
      { numerator: 3, denominator: 4 },
      { numerator: 5, denominator: 8 },
    ]);
  });

  test("a single time signature still writes and reads as before", () => {
    const back = parseMidi(
      writeMidi({
        ...oneTrack({ notes: [] }),
        timeSignature: { numerator: 6, denominator: 8 },
      })
    );
    expect(back.timeSignature).toEqual({ numerator: 6, denominator: 8 });
    expect(back.timeSignatureMap).toEqual([
      { tick: 0, timeSignature: { numerator: 6, denominator: 8 } },
    ]);
  });

  test("bad map entries throw on write", () => {
    const write = (tick: number, denominator: number) =>
      writeMidi({
        ...oneTrack({ notes: [] }),
        timeSignatureMap: [
          { tick, timeSignature: { numerator: 3, denominator } },
        ],
      });
    expect(() => write(0, 3)).toThrow("power of two");
    expect(() => write(-1, 4)).toThrow("time-signature tick");
  });
});

describe("full round-trip", () => {
  test("parse(write(x)) keeps every event kind", () => {
    const file: MidiFile = {
      format: 1,
      ppq: 480,
      tempo: 500000,
      tempoMap: [
        { tick: 0, tempo: 500000 },
        { tick: 1920, tempo: 600000 },
      ],
      timeSignature: { numerator: 4, denominator: 4 },
      timeSignatureMap: [
        { tick: 0, timeSignature: { numerator: 4, denominator: 4 } },
        { tick: 1920, timeSignature: { numerator: 3, denominator: 4 } },
      ],
      keySignatures: [
        { tick: 0, key: "Bb major" },
        { tick: 1920, key: "G minor" },
      ],
      markers: [{ tick: 0, text: "Intro" }],
      tracks: [
        {
          name: "Piano",
          notes: [note(60, 0, 480), note(64, 480, 480)],
          programs: [{ tick: 0, channel: 0, program: 0 }],
          controllers: [
            { tick: 0, channel: 0, controller: 64, value: 127 },
            { tick: 960, channel: 0, controller: 64, value: 0 },
          ],
          lyrics: [{ tick: 0, text: "la" }],
        },
        {
          name: "Bass",
          notes: [note(36, 0, 960, 1)],
          programs: [{ tick: 0, channel: 1, program: 33 }],
        },
      ],
    };
    expect(parseMidi(writeMidi(file))).toEqual(file);
  });
});

describe("mergeMidi", () => {
  test("joins tracks and keeps the first file's file-wide data", () => {
    const a = sequenceToMidi(melody(["C4"], "q"), {
      bpm: 90,
      timeSignature: "3/4",
    });
    const b = sequenceToMidi(melody(["C2"], "q"), { channel: 1, bpm: 200 });
    const merged = mergeMidi(a, b);
    expect(merged.tracks).toEqual([...a.tracks, ...b.tracks]);
    expect(merged.tempo).toBe(a.tempo as number);
    expect(merged.timeSignature).toEqual({ numerator: 3, denominator: 4 });
    expect(merged.format).toBe(1);
    expect(parseMidi(writeMidi(merged)).tracks).toHaveLength(2);
  });

  test("rejects mismatched PPQ and empty input", () => {
    const a = sequenceToMidi(melody(["C4"], "q"));
    const b = sequenceToMidi(melody(["C4"], "q"), { ppq: 96 });
    expect(() => mergeMidi(a, b)).toThrow("different PPQ");
    expect(() => mergeMidi()).toThrow(RangeError);
  });
});

describe("retuneMidi with channel events", () => {
  test("programs and controllers follow notes onto spread channels", () => {
    const file = oneTrack({
      notes: [note(60, 0, 480), note(64, 0, 480), note(36, 0, 480, 9)],
      programs: [
        { tick: 0, channel: 0, program: 4 },
        { tick: 0, channel: 9, program: 0 },
      ],
      controllers: [{ tick: 0, channel: 0, controller: 64, value: 127 }],
    });
    const out = retuneMidi(file, justIntonation()).tracks[0];
    expect(out?.notes.map((n) => n.channel)).toEqual([0, 1, 9]);
    expect(out?.programs).toEqual([
      { tick: 0, channel: 0, program: 4 },
      { tick: 0, channel: 1, program: 4 },
      { tick: 0, channel: 9, program: 0 },
    ]);
    expect(out?.controllers?.map((c) => c.channel)).toEqual([0, 1]);
  });

  test("without spreading, channel events are untouched", () => {
    const programs = [{ tick: 0, channel: 0, program: 4 }];
    const file = oneTrack({ notes: [note(60, 0, 480)], programs });
    const out = retuneMidi(file, justIntonation(), { spreadChannels: false });
    expect(out.tracks[0]?.programs).toBe(programs);
  });
});

describe("track names", () => {
  test("long and non-ASCII names round-trip", async () => {
    const { parseMidi, writeMidi } = await import("./index.js");
    const long = "Bass — ".repeat(30);
    for (const name of [long, "ベース", "Gitarre (Bühne)"]) {
      const file = { format: 1, ppq: 480, tracks: [{ name, notes: [] }] };
      expect(parseMidi(writeMidi(file)).tracks[0]?.name).toBe(name);
    }
  });
});
