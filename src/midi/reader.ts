/**
 * Reading Standard MIDI Files. Pure byte parsing — no dependencies.
 *
 * Supports SMF formats 0–2 with metrical (PPQ) division. Note-on/note-off pairs
 * are matched into {@link MidiNote}s; a note-on with velocity 0 counts as a
 * note-off (as the spec allows). The first tempo and time-signature meta events
 * are surfaced on the file — every tempo event lands in `tempoMap` and every
 * time-signature event in `timeSignatureMap`, in tick order — and pitch bends
 * are folded into the notes they affect (the `bend` field). Key signatures and
 * markers are collected on the file; program changes, control changes, and
 * lyrics stay on their track. Running status and interleaved meta/sysex events
 * are handled.
 */

import type { TimeSignature } from "../rhythm/meter.js";
import { decodeText, keyNameFromSignature } from "./meta.js";
import type {
  MidiControlChange,
  MidiFile,
  MidiKeySignatureEvent,
  MidiNote,
  MidiProgramChange,
  MidiTempoEvent,
  MidiTextEvent,
  MidiTimeSignatureEvent,
  MidiTrack,
} from "./types.js";

/** A bounds-checked forward cursor over the file bytes. */
class ByteReader {
  pos = 0;
  constructor(private readonly data: Uint8Array) {}

  private need(n: number): void {
    if (this.pos + n > this.data.length) {
      throw new SyntaxError("unexpected end of MIDI data");
    }
  }

  u8(): number {
    this.need(1);
    return this.data[this.pos++] as number;
  }
  u16(): number {
    return (this.u8() << 8) | this.u8();
  }
  u32(): number {
    return (
      this.u8() * 2 ** 24 + (this.u8() << 16) + (this.u8() << 8) + this.u8()
    );
  }
  bytes(n: number): Uint8Array {
    this.need(n);
    const b = this.data.subarray(this.pos, this.pos + n);
    this.pos += n;
    return b;
  }
  /** MIDI variable-length quantity (7 bits per byte, high bit = continue). */
  varlen(): number {
    let value = 0;
    let byte: number;
    do {
      byte = this.u8();
      value = (value << 7) | (byte & 0x7f);
    } while (byte & 0x80);
    return value;
  }
  ascii(n: number): string {
    return String.fromCharCode(...this.bytes(n));
  }
  get done(): boolean {
    return this.pos >= this.data.length;
  }
}

/** Normalise input to a `Uint8Array`. */
function toBytes(data: Uint8Array | ArrayBuffer | number[]): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return Uint8Array.from(data);
}

interface OpenNote {
  start: number;
  velocity: number;
  bend: number;
}

/** File-level events gathered from every track. */
interface FileEvents {
  tempoMap: MidiTempoEvent[];
  timeSignatureMap: MidiTimeSignatureEvent[];
  keySignatures: MidiKeySignatureEvent[];
  markers: MidiTextEvent[];
}

/** A data byte, which must have its high bit clear. */
function dataByte(r: ByteReader, what: string): number {
  const b = r.u8();
  if (b & 0x80) {
    throw new SyntaxError(
      `malformed ${what} event: data byte 0x${b.toString(16)} has its high bit set`
    );
  }
  return b;
}

function parseTrack(
  r: ByteReader,
  length: number,
  file: FileEvents
): MidiTrack {
  const end = r.pos + length;
  const notes: MidiNote[] = [];
  const programs: MidiProgramChange[] = [];
  const controllers: MidiControlChange[] = [];
  const lyrics: MidiTextEvent[] = [];
  // Open note-ons keyed by channel*128 + note.
  const open = new Map<number, OpenNote>();
  // Current pitch-bend per channel, in semitones (GM ±2 range).
  const bends = new Map<number, number>();
  let tick = 0;
  let status = 0;
  let name: string | undefined;

  while (r.pos < end) {
    tick += r.varlen();
    let byte = r.u8();
    if (byte & 0x80) {
      status = byte; // new status
    } else {
      // Running status: `byte` is actually the first data byte.
      r.pos -= 1;
      byte = status;
    }

    const type = byte & 0xf0;
    const channel = byte & 0x0f;

    if (byte === 0xff) {
      // Meta event
      const metaType = r.u8();
      const len = r.varlen();
      const data = r.bytes(len);
      if (metaType === 0x51 && len === 3) {
        file.tempoMap.push({
          tick,
          tempo:
            (data[0] as number) * 65536 +
            (data[1] as number) * 256 +
            (data[2] as number),
        });
      } else if (metaType === 0x58 && len >= 2) {
        // FF 58: nn dd cc bb — numerator, denominator as a power of two,
        // MIDI clocks per metronome click, 32nds per quarter (last two ignored).
        file.timeSignatureMap.push({
          tick,
          timeSignature: {
            numerator: data[0] as number,
            denominator: 2 ** (data[1] as number),
          },
        });
      } else if (metaType === 0x59) {
        // FF 59 02 sf mi — sharps as a signed byte, mode 0 major / 1 minor.
        if (len !== 2) {
          throw new SyntaxError(
            `malformed key-signature event: expected 2 data bytes, got ${len}`
          );
        }
        const sf = data[0] as number;
        file.keySignatures.push({
          tick,
          key: keyNameFromSignature(
            sf > 127 ? sf - 256 : sf,
            data[1] as number
          ),
        });
      } else if (metaType === 0x06) {
        file.markers.push({ tick, text: decodeText(data) });
      } else if (metaType === 0x05) {
        lyrics.push({ tick, text: decodeText(data) });
      } else if (metaType === 0x03) {
        name = decodeText(data);
      }
      continue;
    }
    if (byte === 0xf0 || byte === 0xf7) {
      // Sysex — skip
      const len = r.varlen();
      r.bytes(len);
      continue;
    }

    switch (type) {
      case 0x90: {
        // Note on (velocity 0 = note off)
        const note = r.u8();
        const velocity = r.u8();
        const key = channel * 128 + note;
        if (velocity === 0) {
          closeNote(open, notes, key, note, channel, tick);
        } else {
          open.set(key, {
            start: tick,
            velocity,
            bend: bends.get(channel) ?? 0,
          });
        }
        break;
      }
      case 0x80: {
        // Note off
        const note = r.u8();
        r.u8(); // release velocity, ignored
        closeNote(open, notes, channel * 128 + note, note, channel, tick);
        break;
      }
      case 0xe0: {
        // Pitch bend: 14-bit value, 8192 = centred, GM range ±2 semitones.
        const lsb = r.u8();
        const msb = r.u8();
        bends.set(channel, ((((msb << 7) | lsb) - 8192) / 8192) * 2);
        break;
      }
      case 0xb0: {
        // Control change: controller number, value.
        const controller = dataByte(r, "control change");
        const value = dataByte(r, "control change");
        controllers.push({ tick, channel, controller, value });
        break;
      }
      case 0xc0: {
        // Program change: one data byte.
        const program = dataByte(r, "program change");
        programs.push({ tick, channel, program });
        break;
      }
      case 0xa0: // poly aftertouch (2 data)
        r.u8();
        r.u8();
        break;
      case 0xd0: // channel aftertouch (1 data)
        r.u8();
        break;
      default:
        throw new SyntaxError(
          `unexpected MIDI status byte 0x${byte.toString(16)}`
        );
    }
  }

  r.pos = end; // tolerate trailing bytes
  return {
    ...(name === undefined ? {} : { name }),
    notes,
    ...(programs.length === 0 ? {} : { programs }),
    ...(controllers.length === 0 ? {} : { controllers }),
    ...(lyrics.length === 0 ? {} : { lyrics }),
  };
}

function closeNote(
  open: Map<number, OpenNote>,
  notes: MidiNote[],
  key: number,
  note: number,
  channel: number,
  tick: number
): void {
  const on = open.get(key);
  if (!on) return;
  open.delete(key);
  notes.push({
    note,
    start: on.start,
    duration: tick - on.start,
    velocity: on.velocity,
    channel,
    ...(on.bend === 0 ? {} : { bend: on.bend }),
  });
}

/** Parse a Standard MIDI File into a {@link MidiFile}. */
export function parseMidi(data: Uint8Array | ArrayBuffer | number[]): MidiFile {
  const r = new ByteReader(toBytes(data));

  if (r.ascii(4) !== "MThd") {
    throw new SyntaxError("not a MIDI file (missing MThd header)");
  }
  const headerLen = r.u32();
  const format = r.u16();
  const ntracks = r.u16();
  const division = r.u16();
  // Skip any extra header bytes beyond the standard 6.
  if (headerLen > 6) r.bytes(headerLen - 6);
  if (division & 0x8000) {
    throw new SyntaxError("SMPTE time division is not supported");
  }
  const ppq = division;

  const events: FileEvents = {
    tempoMap: [],
    timeSignatureMap: [],
    keySignatures: [],
    markers: [],
  };
  const tracks: MidiTrack[] = [];
  for (let i = 0; i < ntracks && !r.done; i++) {
    if (r.ascii(4) !== "MTrk") {
      throw new SyntaxError("malformed MIDI track (missing MTrk)");
    }
    const len = r.u32();
    tracks.push(parseTrack(r, len, events));
  }
  const { tempoMap, timeSignatureMap, keySignatures, markers } = events;
  // `tempo` and `timeSignature` are the first events met in file order.
  const tempo = tempoMap[0]?.tempo;
  const timeSignature: TimeSignature | undefined =
    timeSignatureMap[0]?.timeSignature;
  // Stable sorts: events at the same tick keep their file order.
  for (const list of [tempoMap, timeSignatureMap, keySignatures, markers]) {
    list.sort((a, b) => a.tick - b.tick);
  }

  return {
    format,
    ppq,
    tracks,
    ...(tempo === undefined ? {} : { tempo }),
    ...(tempoMap.length === 0 ? {} : { tempoMap }),
    ...(timeSignature === undefined ? {} : { timeSignature }),
    ...(timeSignatureMap.length === 0 ? {} : { timeSignatureMap }),
    ...(keySignatures.length === 0 ? {} : { keySignatures }),
    ...(markers.length === 0 ? {} : { markers }),
  };
}
