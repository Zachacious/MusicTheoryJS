/**
 * Tablature parts for the notation exporters: finger a melody or riff and
 * hand back a score part carrying the instrument and every string and fret,
 * so `toMusicXML` can write a tab staff. The fingering lives here, in the
 * fretboard module, so scores without tab never load it.
 */

import type { NoteStreamInput } from "../analysis/types.js";
import type { ScoreEvent, ScorePart, TabPosition } from "../notation/score.js";
import type { Note } from "../note/note.js";
import type { DurationLike } from "../rhythm/duration.js";
import { sequenceToScore } from "../sequence/convert.js";
import {
  type TabFingeringOptions,
  type TabNoteInput,
  type Tablature,
  tabFingering,
} from "./fingering.js";

/** Options for {@link tabPart}. */
export interface TabPartOptions extends TabFingeringOptions {
  /** Part name. Default the instrument's name. */
  readonly name?: string;
  /** Length of each note when the input has no timing of its own (a plain
   * note list). Default a quarter. */
  readonly duration?: DurationLike;
}

/** Positions for an event's notes, in the event's own note order. */
function positionsFor(
  notes: readonly Note[],
  placed: Tablature["events"][number]
): TabPosition[] {
  return notes.map((note) => {
    const at = placed.notes.find((p) => p.note.midi === note.midi);
    if (at === undefined) {
      throw new RangeError(`${note.toString()} has no place in the fingering`);
    }
    return { string: at.string, fret: at.fret };
  });
}

/**
 * A tablature part for a score: the notes fingered on a fretted instrument
 * (see {@link tabFingering}), ready to go in a `MultiPartScore`'s `parts`.
 * `toMusicXML` writes it as a tab staff with the instrument's tuning and a
 * string and fret on every note.
 *
 * A timed stream keeps its rhythm (rests included); a plain list of notes —
 * chords as inner arrays — gets `duration` per event.
 *
 * @example
 * ```ts
 * import { tabPart, toMusicXML, fromMusicXML, melody } from "musictheoryjs";
 * const part = tabPart(["E2", "G2", "A2"], { instrument: "guitar" });
 * part.events?.map((e) => e.positions?.[0]?.fret); // => [0, 3, 0]
 * const xml = toMusicXML({ parts: [tabPart(melody(["E3", "G3"], "8"))] });
 * xml.includes("<sign>TAB</sign>"); // => true
 * fromMusicXML(xml).parts[0].tab.map((t) => t.fret); // => [2, 0]
 * ```
 */
export function tabPart(
  input: readonly TabNoteInput[] | NoteStreamInput,
  options: TabPartOptions = {}
): ScorePart {
  const tab = tabFingering(input, options);
  const name = options.name ?? tab.instrument.name;
  let events: ScoreEvent[];
  if (tab.timed) {
    const score = sequenceToScore(input as NoteStreamInput);
    const placed = [...tab.events];
    events = score.events.map((event) => {
      const notes = (event.notes ?? []) as readonly Note[];
      if (notes.length === 0) return event;
      const next = placed.shift();
      if (next === undefined) {
        throw new RangeError(
          "the fingering and the score disagree on the notes"
        );
      }
      return { ...event, positions: positionsFor(notes, next) };
    });
  } else {
    events = tab.events.map((e) => {
      const notes = e.notes.map((n) => n.note);
      return {
        notes,
        duration: options.duration ?? "q",
        positions: positionsFor(notes, e),
      };
    });
  }
  return { name, tab: tab.instrument, events };
}
