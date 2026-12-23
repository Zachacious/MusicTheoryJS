/**
 * Writing Standard MIDI Files. Pure byte assembly — no dependencies.
 *
 * Notes are expanded into note-on/note-off events, ordered by tick (note-offs
 * before note-ons at the same tick to avoid stuck notes), delta-timed, and
 * written as SMF format-1 (or format-0 for a single track). An optional tempo
 * (or a whole tempo map), time signature (or time-signature map), key
 * signatures, markers, per-track names, and lyrics are emitted as meta events;
 * program and control changes are written on their tracks before the
 * note-ons they share a tick with, and note `bend` fields become pitch-bend
 * events just before their note-ons.
 */

import { wholeNotes } from "../rhythm/duration.js";
import { type TimeSignature, beatUnit } from "../rhythm/meter.js";
import { encodeText, signatureFromKeyName } from "./meta.js";
import type {
  MidiFile,
  MidiNote,
  MidiTempoEvent,
  MidiTextEvent,
  MidiTimeSignatureEvent,
  MidiTrack,
} from "./types.js";

/** A growable byte buffer. */
class ByteWriter {
  private buf: number[] = [];
  u8(v: number): void {
    this.buf.push(v & 0xff);
  }
  u16(v: number): void {
    this.u8(v >> 8);
    this.u8(v);
  }
  u32(v: number): void {
    this.u8(Math.floor(v / 2 ** 24));
    this.u8(v >> 16);
    this.u8(v >> 8);
    this.u8(v);
  }
  bytes(b: readonly number[]): void {
    for (const x of b) this.u8(x);
  }
  ascii(s: string): void {
    for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i));
  }
  /** Write a MIDI variable-length quantity. */
  varlen(value: number): void {
    if (value < 0)
      throw new RangeError("varlen cannot encode a negative value");
    this.bytes(varlenBytes(value));
  }
  toUint8Array(): Uint8Array {
    return Uint8Array.from(this.buf);
  }
  get length(): number {
    return this.buf.length;
  }
}

interface TickEvent {
  tick: number;
  /** Sort key within a tick: -1 meta, 0 note-off, 0.2 program change, 0.3
   * control change, 0.5 pitch bend, 1 note-on — channel state lands after
   * the offs and just before the ons it affects. */
  order: number;
  bytes: number[];
}

/** The meta events only the first track carries. */
interface FileMeta {
  tempo?: number | undefined;
  timeSignature?: TimeSignature | undefined;
  tempoMap?: readonly MidiTempoEvent[] | undefined;
  timeSignatureMap?: readonly MidiTimeSignatureEvent[] | undefined;
  keySignatures?: MidiFile["keySignatures"];
  markers?: readonly MidiTextEvent[] | undefined;
}

/** Variable-length-quantity bytes. */
function varlenBytes(value: number): number[] {
  const bytes = [value & 0x7f];
  let v = Math.floor(value / 128);
  while (v > 0) {
    bytes.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  return bytes.reverse();
}

/** Throw unless `value` is an integer in `[0, max]`. */
function checkRange(value: number, max: number, what: string): void {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(`${what} must be an integer 0–${max}, got ${value}`);
  }
}

function checkTick(tick: number, what: string): void {
  if (!Number.isInteger(tick) || tick < 0) {
    throw new RangeError(
      `${what} tick must be a non-negative integer, got ${tick}`
    );
  }
}

function textEvent(type: number, e: MidiTextEvent, what: string): TickEvent {
  checkTick(e.tick, what);
  const text = encodeText(e.text);
  return {
    tick: e.tick,
    order: -1,
    bytes: [0xff, type, ...varlenBytes(text.length), ...text],
  };
}

function timeSignatureBytes(timeSignature: TimeSignature): number[] {
  const dd = Math.log2(timeSignature.denominator);
  if (!Number.isInteger(dd) || dd < 0) {
    throw new RangeError(
      `time signature denominator must be a power of two, got ${timeSignature.denominator}`
    );
  }
  // cc = MIDI clocks per metronome click (whole note = 96): 24 for a
  // quarter-note beat, 36 for the dotted-quarter beat of compound meters.
  const cc = Math.round(96 * wholeNotes(beatUnit(timeSignature)));
  return [0xff, 0x58, 0x04, timeSignature.numerator & 0xff, dd, cc, 8];
}

function trackEvents(track: MidiTrack, meta: FileMeta = {}): number[] {
  const { tempo, timeSignature, tempoMap } = meta;
  const events: TickEvent[] = [];

  if (track.name !== undefined) {
    const name = encodeText(track.name);
    events.push({
      tick: 0,
      order: -1,
      bytes: [0xff, 0x03, ...varlenBytes(name.length), ...name],
    });
  }
  // A tempo map replaces the single tempo event outright.
  const tempi: readonly MidiTempoEvent[] =
    tempoMap !== undefined && tempoMap.length > 0
      ? tempoMap
      : tempo !== undefined
        ? [{ tick: 0, tempo }]
        : [];
  for (const t of tempi) {
    events.push({
      tick: t.tick,
      order: -1,
      bytes: [
        0xff,
        0x51,
        0x03,
        (t.tempo >> 16) & 0xff,
        (t.tempo >> 8) & 0xff,
        t.tempo & 0xff,
      ],
    });
  }
  // A time-signature map replaces the single time signature outright.
  const meters: readonly MidiTimeSignatureEvent[] =
    meta.timeSignatureMap !== undefined && meta.timeSignatureMap.length > 0
      ? meta.timeSignatureMap
      : timeSignature !== undefined
        ? [{ tick: 0, timeSignature }]
        : [];
  for (const m of meters) {
    checkTick(m.tick, "time-signature");
    events.push({
      tick: m.tick,
      order: -1,
      bytes: timeSignatureBytes(m.timeSignature),
    });
  }
  for (const k of meta.keySignatures ?? []) {
    checkTick(k.tick, "key-signature");
    const [sf, mi] = signatureFromKeyName(k.key);
    events.push({
      tick: k.tick,
      order: -1,
      bytes: [0xff, 0x59, 0x02, sf & 0xff, mi],
    });
  }
  for (const m of meta.markers ?? []) {
    events.push(textEvent(0x06, m, "marker"));
  }
  for (const l of track.lyrics ?? []) {
    events.push(textEvent(0x05, l, "lyric"));
  }
  for (const p of track.programs ?? []) {
    checkTick(p.tick, "program change");
    checkRange(p.channel, 15, "program-change channel");
    checkRange(p.program, 127, "program");
    events.push({
      tick: p.tick,
      order: 0.2,
      bytes: [0xc0 | p.channel, p.program],
    });
  }
  for (const c of track.controllers ?? []) {
    checkTick(c.tick, "control change");
    checkRange(c.channel, 15, "control-change channel");
    checkRange(c.controller, 127, "controller number");
    checkRange(c.value, 127, "controller value");
    events.push({
      tick: c.tick,
      order: 0.3,
      bytes: [0xb0 | c.channel, c.controller, c.value],
    });
  }

  for (const n of track.notes) {
    const ch = n.channel & 0x0f;
    events.push({
      tick: n.start,
      order: 1,
      bytes: [0x90 | ch, n.note & 0x7f, clampVel(n.velocity)],
    });
    events.push({
      tick: n.start + n.duration,
      order: 0,
      bytes: [0x80 | ch, n.note & 0x7f, 0],
    });
  }

  // Pitch bends: one event per change, per channel, in note-start order
  // (GM ±2-semitone range; simultaneous same-channel notes share a bend).
  const byChannel = new Map<number, MidiNote[]>();
  for (const n of track.notes) {
    const ch = n.channel & 0x0f;
    const list = byChannel.get(ch);
    if (list) list.push(n);
    else byChannel.set(ch, [n]);
  }
  for (const [ch, notes] of byChannel) {
    let last = 0;
    for (const n of [...notes].sort((a, b) => a.start - b.start)) {
      const bend = n.bend ?? 0;
      if (bend === last) continue;
      last = bend;
      const value = Math.min(
        16383,
        Math.max(0, Math.round(8192 + (bend / 2) * 8192))
      );
      events.push({
        tick: n.start,
        order: 0.5,
        bytes: [0xe0 | ch, value & 0x7f, (value >> 7) & 0x7f],
      });
    }
  }

  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const w = new ByteWriter();
  let prev = 0;
  for (const e of events) {
    w.varlen(e.tick - prev);
    w.bytes(e.bytes);
    prev = e.tick;
  }
  // End-of-track meta.
  w.varlen(0);
  w.bytes([0xff, 0x2f, 0x00]);
  return [...w.toUint8Array()];
}

function clampVel(v: number): number {
  if (v < 1) return 1;
  if (v > 127) return 127;
  return Math.round(v);
}

/** Serialise a {@link MidiFile} to Standard MIDI File bytes. */
export function writeMidi(file: MidiFile): Uint8Array {
  const w = new ByteWriter();
  const format =
    file.tracks.length > 1 ? Math.max(file.format, 1) : file.format;

  w.ascii("MThd");
  w.u32(6);
  w.u16(format);
  w.u16(file.tracks.length);
  w.u16(file.ppq);

  file.tracks.forEach((track, i) => {
    // Tempo, meter, key, and markers go on the first track only.
    const body = trackEvents(
      track,
      i === 0
        ? {
            tempo: file.tempo,
            timeSignature: file.timeSignature,
            tempoMap: file.tempoMap,
            timeSignatureMap: file.timeSignatureMap,
            keySignatures: file.keySignatures,
            markers: file.markers,
          }
        : {}
    );
    w.ascii("MTrk");
    w.u32(body.length);
    w.bytes(body);
  });

  return w.toUint8Array();
}
