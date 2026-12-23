/**
 * The sustain pedal (controller 64). A file records when keys were released;
 * while the pedal is down those notes keep sounding. {@link applySustain}
 * rewrites note durations to the time they actually sound, so analysis sees
 * the real overlaps of a pedalled piano performance.
 */

import type {
  MidiControlChange,
  MidiFile,
  MidiNote,
  MidiTrack,
} from "./types.js";

/**
 * The sustain (damper) pedal controller number. Values of 64 and above
 * mean the pedal is down.
 *
 * @example
 * ```ts
 * import { SUSTAIN_CONTROLLER } from "musictheoryjs";
 * SUSTAIN_CONTROLLER; // => 64
 * ```
 */
export const SUSTAIN_CONTROLLER = 64;

/** Pedal-down / pedal-up transitions on one channel, in tick order. */
interface PedalChange {
  tick: number;
  down: boolean;
}

function pedalChanges(
  controllers: readonly MidiControlChange[]
): Map<number, PedalChange[]> {
  const byChannel = new Map<number, PedalChange[]>();
  const sorted = controllers
    .filter((c) => c.controller === SUSTAIN_CONTROLLER)
    .sort((a, b) => a.tick - b.tick);
  for (const c of sorted) {
    const list = byChannel.get(c.channel) ?? [];
    list.push({ tick: c.tick, down: c.value >= 64 });
    byChannel.set(c.channel, list);
  }
  return byChannel;
}

/** Index of the first element of a sorted list for which `before` is false. */
function firstNotBefore<T>(
  list: readonly T[],
  before: (x: T) => boolean
): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (before(list[mid] as T)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** For each pedal change, the tick of the first pedal-up at or after it
 * (`Infinity` when the pedal never lifts again). */
function liftTicks(changes: readonly PedalChange[]): number[] {
  const lifts = new Array<number>(changes.length);
  let next = Number.POSITIVE_INFINITY;
  for (let i = changes.length - 1; i >= 0; i--) {
    const c = changes[i] as PedalChange;
    if (!c.down) next = c.tick;
    lifts[i] = next;
  }
  return lifts;
}

/** The tick the pedal next lifts at or after `release`, if it is down just
 * before `release`; `undefined` when the pedal is up then. Changes at the
 * same tick as a key release count as following it (the writer orders them
 * that way). */
function pedalLift(
  changes: readonly PedalChange[],
  lifts: readonly number[],
  release: number
): number | undefined {
  const i = firstNotBefore(changes, (c) => c.tick < release);
  if (i === 0 || !(changes[i - 1] as PedalChange).down) return undefined;
  return lifts[i] ?? Number.POSITIVE_INFINITY;
}

function sustainTrack(track: MidiTrack): MidiTrack {
  const controllers = track.controllers ?? [];
  const pedals = pedalChanges(controllers);
  if (pedals.size === 0) return track;
  const lifts = new Map<number, number[]>();
  for (const [ch, changes] of pedals) lifts.set(ch, liftTicks(changes));

  // Where a pedal never lifts, notes sound to the track's last event.
  let trackEnd = 0;
  for (const n of track.notes)
    trackEnd = Math.max(trackEnd, n.start + n.duration);
  for (const c of controllers) trackEnd = Math.max(trackEnd, c.tick);

  // Later starts of the same key on the same channel, for cutting a
  // sustained note when its key is struck again.
  const starts = new Map<number, number[]>();
  for (const n of track.notes) {
    const key = n.channel * 128 + n.note;
    const list = starts.get(key) ?? [];
    list.push(n.start);
    starts.set(key, list);
  }
  for (const list of starts.values()) list.sort((a, b) => a - b);

  const notes = track.notes.map((n): MidiNote => {
    const changes = pedals.get(n.channel);
    if (changes === undefined) return n;
    const release = n.start + n.duration;
    const lift = pedalLift(changes, lifts.get(n.channel) ?? [], release);
    if (lift === undefined) return n;
    let end = Math.min(lift, trackEnd);
    const same = starts.get(n.channel * 128 + n.note) ?? [];
    const restrike = same[firstNotBefore(same, (s) => s <= n.start)];
    if (restrike !== undefined) end = Math.min(end, restrike);
    end = Math.max(end, release);
    return end === release ? n : { ...n, duration: end - n.start };
  });
  return { ...track, notes };
}

/**
 * Apply the sustain pedal to a MIDI file: a note whose key is released while
 * controller 64 is at 64 or above keeps sounding until the pedal lifts on its
 * channel. Striking the same key again on the same channel ends the
 * sustained note there; a pedal that never lifts holds notes to the track's
 * last event. Notes released with the pedal up, and tracks without pedal
 * events, are unchanged. The pedal events themselves are kept, so applying
 * it twice gives the same file.
 *
 * @example
 * ```ts
 * import { applySustain } from "musictheoryjs";
 * const file = {
 *   format: 0,
 *   ppq: 480,
 *   tracks: [{
 *     notes: [
 *       { note: 48, start: 0, duration: 240, velocity: 80, channel: 0 },
 *       { note: 52, start: 480, duration: 240, velocity: 80, channel: 0 },
 *       { note: 48, start: 960, duration: 480, velocity: 80, channel: 0 },
 *     ],
 *     controllers: [
 *       { tick: 0, channel: 0, controller: 64, value: 127 },
 *       { tick: 1920, channel: 0, controller: 64, value: 0 },
 *     ],
 *   }],
 * };
 * const held = applySustain(file).tracks[0]?.notes;
 * held?.map((n) => n.duration); // => [960, 1440, 960]
 * ```
 */
export function applySustain(file: MidiFile): MidiFile {
  return { ...file, tracks: file.tracks.map(sustainTrack) };
}
