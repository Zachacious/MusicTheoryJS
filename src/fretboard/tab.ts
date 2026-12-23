/**
 * Plain-text tablature from a fingered {@link Tablature}: one line per
 * string, highest string on top, string names on the left.
 */

import { type TimeSignatureLike, barWholeNotes } from "../rhythm/meter.js";
import type { Tablature } from "./fingering.js";
import type { FrettedInstrument } from "./instrument.js";

/** Options for {@link renderTab}. */
export interface RenderTabOptions {
  /** Draw bar lines for this meter. Event starts are read as quarter-note
   * beats (a plain note list counts one beat per slice). */
  readonly meter?: TimeSignatureLike;
  /** Dashes between events. Default 1. */
  readonly spacing?: number;
  /** When set, characters per quarter-note beat: events are spaced by
   * their timing instead of evenly. */
  readonly beatWidth?: number;
  /** Wrap into systems no wider than this many characters, breaking at a
   * bar line when there is one. Default 80; `0` never wraps. */
  readonly width?: number;
}

const EPS = 1e-9;

/**
 * Names for the left edge, highest string first: the note letter and
 * accidental, lowercased when a higher string repeats a lower one's name
 * (so standard guitar reads e B G D A E).
 */
function stringLabels(inst: FrettedInstrument): string[] {
  const names = inst.strings.map((s) => s.toString({ octave: false }));
  const seen = new Set<string>();
  const labels = names.map((n) => {
    const lower = seen.has(n) ? n.toLowerCase() : n;
    seen.add(n);
    return lower;
  });
  const width = Math.max(...labels.map((l) => l.length));
  return labels.map((l) => l.padEnd(width)).reverse();
}

/**
 * Render a {@link Tablature} as ASCII tab. Simultaneous notes share a
 * column; two-digit frets widen their column for every string.
 * @throws {RangeError} when `spacing` or `width` is not a non-negative
 *   integer, or `beatWidth` is not positive.
 *
 * @example
 * ```ts
 * import { renderTab, tabFingering } from "musictheoryjs/fretboard";
 * renderTab(tabFingering(["E4", "F4", "G4"])).split("\n")[0]; // => "e|-0-1-3-|"
 * renderTab(tabFingering(["C4", "D4", "E4", "F4", "G4"]), { meter: "4/4" }).split("\n")[0]; // => "e|-----0-1-|-3-|"
 * ```
 */
export function renderTab(
  tab: Tablature,
  options: RenderTabOptions = {}
): string {
  const spacing = options.spacing ?? 1;
  const width = options.width ?? 80;
  for (const [name, v] of [
    ["spacing", spacing],
    ["width", width],
  ] as const) {
    if (!Number.isInteger(v) || v < 0) {
      throw new RangeError(`${name} must be a non-negative integer, got ${v}`);
    }
  }
  const beatWidth = options.beatWidth;
  if (
    beatWidth !== undefined &&
    !(Number.isFinite(beatWidth) && beatWidth > 0)
  ) {
    throw new RangeError(
      `beatWidth must be a positive number, got ${beatWidth}`
    );
  }
  const inst = tab.instrument;
  const n = inst.strings.length;
  const labels = stringLabels(inst);
  const barBeats =
    options.meter !== undefined ? barWholeNotes(options.meter) * 4 : undefined;

  // Group event columns into bars; each piece is one column per row, top
  // row the highest string.
  const dashes = (k: number): string => "-".repeat(Math.max(0, k));
  const lead = (): string[][] => [labels.map(() => dashes(spacing))];
  const bars: string[][][] = [lead()];
  let nextBar = barBeats;
  tab.events.forEach((event, i) => {
    if (barBeats !== undefined && nextBar !== undefined) {
      // One bar line per boundary passed, so a whole-bar rest shows as an
      // empty bar.
      while (event.start >= nextBar - EPS) {
        bars.push(lead());
        nextBar += barBeats;
      }
    }
    const cells: string[] = new Array(n).fill("");
    for (const note of event.notes) cells[note.string] = String(note.fret);
    const w = Math.max(1, ...cells.map((c) => c.length));
    let gap = spacing;
    if (beatWidth !== undefined) {
      const next = tab.events[i + 1];
      const span =
        next !== undefined ? next.start - event.start : event.duration;
      gap = Math.max(spacing, Math.round(span * beatWidth) - w);
    }
    (bars[bars.length - 1] as string[][]).push(
      cells.map((c) => c.padEnd(w, "-") + dashes(gap)).reverse()
    );
  });

  // Lay bars into systems no wider than `width`, splitting a bar that is
  // too wide on its own between events.
  const systems: string[][] = [];
  const start = (): string[] => labels.map((l) => `${l}|`);
  const prefix = (start()[0] as string).length;
  let rows = start();
  const used = (): number => (rows[0] as string).length;
  const fits = (k: number): boolean => width === 0 || used() + k <= width;
  const flush = (): void => {
    systems.push(rows);
    rows = start();
  };
  const add = (piece: readonly string[]): void => {
    rows = rows.map((r, i) => r + (piece[i] as string));
  };
  for (const bar of bars) {
    const barWidth = bar.reduce((sum, p) => sum + (p[0] as string).length, 1);
    if (!fits(barWidth) && used() > prefix) flush();
    for (const piece of bar) {
      if (!fits((piece[0] as string).length + 1) && used() > prefix + spacing) {
        add(labels.map(() => "|"));
        flush();
        add(labels.map(() => dashes(spacing)));
      }
      add(piece);
    }
    add(labels.map(() => "|"));
  }
  if (used() > prefix) flush();
  return systems.map((r) => r.join("\n")).join("\n\n");
}
