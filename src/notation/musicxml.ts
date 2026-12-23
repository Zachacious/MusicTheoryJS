/**
 * MusicXML export.
 *
 * Renders a {@link ScoreInput} as a `score-partwise` document (MusicXML 4.0):
 * measures with key/time/clef attributes, chords via `<chord/>`, rests,
 * dots, `<time-modification>` for tuplets, and events that cross a barline
 * split into tied notes; chord symbols as `<harmony>`, lyrics, rehearsal
 * marks, key/time/tempo changes, several parts and voices, and tablature
 * staves. Short measures are padded with rests so every measure is full.
 */

import type { Chord } from "../chord/chord.js";
import type { FrettedInstrument } from "../fretboard/instrument.js";
import { type Key, keySignatureOf } from "../key/key.js";
import type { Note } from "../note/note.js";
import { type Duration, wholeNotes } from "../rhythm/duration.js";
import type { TimeSignature } from "../rhythm/meter.js";
import {
  type Clef,
  type EventPiece,
  type LaidOutVoice,
  type NormalPart,
  type NotationOptions,
  type ScoreInput,
  type TabPosition,
  asScore,
  decomposeWholeNotes,
  layoutVoice,
} from "./score.js";

/** Divisions per quarter note — exact for dots and common tuplets. */
const DIVISIONS = 480;

const TYPE_NAMES: Record<number, string> = {
  0.5: "breve",
  1: "whole",
  2: "half",
  4: "quarter",
  8: "eighth",
  16: "16th",
  32: "32nd",
  64: "64th",
  128: "128th",
};

const STEP_ALTER_OCTAVE = (note: Note): string => {
  const alter =
    note.alteration === 0 ? "" : `<alter>${note.alteration}</alter>`;
  return `<step>${note.letter}</step>${alter}<octave>${note.octave}</octave>`;
};

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** `<duration>` in divisions, tuplet scaling included. */
function divisionsOf(d: Duration): number {
  return Math.round(wholeNotes(d) * 4 * DIVISIONS);
}

/** MusicXML `<kind>` values for the qualities that have one. Everything
 * else is written by its family with the exact suffix in `text`. */
const HARMONY_KINDS: Readonly<Record<string, string>> = {
  maj: "major",
  min: "minor",
  aug: "augmented",
  dim: "diminished",
  dom7: "dominant",
  maj7: "major-seventh",
  min7: "minor-seventh",
  dim7: "diminished-seventh",
  aug7: "augmented-seventh",
  min7b5: "half-diminished",
  minMaj7: "major-minor",
  maj6: "major-sixth",
  min6: "minor-sixth",
  dom9: "dominant-ninth",
  maj9: "major-ninth",
  min9: "minor-ninth",
  dom11: "dominant-11th",
  maj11: "major-11th",
  min11: "minor-11th",
  dom13: "dominant-13th",
  maj13: "major-13th",
  min13: "minor-13th",
  sus2: "suspended-second",
  sus4: "suspended-fourth",
  power: "power",
  it6: "Italian",
  fr6: "French",
  ger6: "German",
};

/** The closest `<kind>` for a chord with no exact one, from its tones. */
function harmonyKind(chord: Chord): string {
  const q = chord.quality;
  if (q !== undefined && HARMONY_KINDS[q] !== undefined) {
    return HARMONY_KINDS[q] as string;
  }
  const pcs = new Set(
    chord.intervals.map((iv) => ((iv.semitones % 12) + 12) % 12)
  );
  const third = pcs.has(4) ? "M" : pcs.has(3) ? "m" : "";
  if (pcs.has(10)) {
    if (third === "M") return "dominant";
    if (third === "m") return pcs.has(6) ? "half-diminished" : "minor-seventh";
    return "dominant";
  }
  if (pcs.has(11)) return third === "m" ? "major-minor" : "major-seventh";
  if (third === "M") return pcs.has(8) && !pcs.has(7) ? "augmented" : "major";
  if (third === "m") return pcs.has(6) && !pcs.has(7) ? "diminished" : "minor";
  if (pcs.has(5)) return "suspended-fourth";
  if (pcs.has(2)) return "suspended-second";
  return "other";
}

function stepAlter(note: Note, prefix: string): string[] {
  const lines = [`<${prefix}-step>${note.letter}</${prefix}-step>`];
  if (note.alteration !== 0) {
    lines.push(`<${prefix}-alter>${note.alteration}</${prefix}-alter>`);
  }
  return lines;
}

/** A `<harmony>` element for a chord symbol. */
function harmonyElement(chord: Chord): string[] {
  const symbol = chord.withBass(null).toString();
  const root = chord.root.toString({ octave: false });
  const suffix = symbol.startsWith(root) ? symbol.slice(root.length) : symbol;
  const lines = [
    "<harmony>",
    "<root>",
    ...stepAlter(chord.root, "root"),
    "</root>",
    `<kind text="${escapeXml(suffix)}">${harmonyKind(chord)}</kind>`,
  ];
  if (chord.bass !== undefined) {
    lines.push("<bass>", ...stepAlter(chord.bass, "bass"), "</bass>");
  }
  lines.push("</harmony>");
  return lines;
}

function rehearsalDirection(text: string): string[] {
  return [
    '<direction placement="above">',
    "<direction-type>",
    `<rehearsal>${escapeXml(text)}</rehearsal>`,
    "</direction-type>",
    "</direction>",
  ];
}

/** What a part needs to know while rendering its notes. */
interface PartContext {
  readonly tab?: FrettedInstrument;
}

/** Note children after `<pitch>`, in the order the MusicXML content model
 * requires: duration, tie (stop before start), voice, type, dots,
 * time-modification, notations (ties, then tab technicals), lyric. */
function noteBody(
  d: Duration,
  voice: number,
  tieStop: boolean,
  tieStart: boolean,
  position: TabPosition | undefined,
  context: PartContext,
  lyric: string | undefined
): string[] {
  const lines = [`<duration>${divisionsOf(d)}</duration>`];
  if (tieStop) lines.push('<tie type="stop"/>');
  if (tieStart) lines.push('<tie type="start"/>');
  lines.push(`<voice>${voice}</voice>`, `<type>${TYPE_NAMES[d.value]}</type>`);
  for (let i = 0; i < d.dots; i++) lines.push("<dot/>");
  const t = d.tuplet;
  if (t !== undefined) {
    lines.push(
      "<time-modification>",
      `<actual-notes>${t.actual}</actual-notes>`,
      `<normal-notes>${t.normal}</normal-notes>`,
      "</time-modification>"
    );
  }
  const technical =
    position !== undefined && context.tab !== undefined
      ? [
          "<technical>",
          `<string>${context.tab.strings.length - position.string}</string>`,
          `<fret>${position.fret}</fret>`,
          "</technical>",
        ]
      : [];
  if (tieStop || tieStart || technical.length > 0) {
    lines.push("<notations>");
    if (tieStop) lines.push('<tied type="stop"/>');
    if (tieStart) lines.push('<tied type="start"/>');
    lines.push(...technical);
    lines.push("</notations>");
  }
  if (lyric !== undefined) {
    lines.push(
      '<lyric number="1">',
      "<syllabic>single</syllabic>",
      `<text>${escapeXml(lyric)}</text>`,
      "</lyric>"
    );
  }
  return lines;
}

function restNote(d: Duration, voice: number): string[] {
  const lines = [
    "<note>",
    "<rest/>",
    `<duration>${divisionsOf(d)}</duration>`,
    `<voice>${voice}</voice>`,
    `<type>${TYPE_NAMES[d.value]}</type>`,
  ];
  for (let i = 0; i < d.dots; i++) lines.push("<dot/>");
  lines.push("</note>");
  return lines;
}

function renderPiece(
  piece: EventPiece,
  tieStop: boolean,
  voice: number,
  context: PartContext,
  withDirections: boolean
): string[] {
  const lines: string[] = [];
  const { event } = piece;
  if (piece.first && withDirections) {
    if (event.mark !== undefined) lines.push(...rehearsalDirection(event.mark));
    if (event.tempo !== undefined) lines.push(...tempoDirection(event.tempo));
  }
  if (piece.first && event.symbol !== undefined) {
    lines.push(...harmonyElement(event.symbol));
  }
  const { pitches } = event;
  if (pitches.length === 0)
    return [...lines, ...restNote(piece.duration, voice)];
  const lyric = piece.first ? event.lyric : undefined;
  pitches.forEach((note, i) => {
    lines.push("<note>");
    if (i > 0) lines.push("<chord/>");
    lines.push(`<pitch>${STEP_ALTER_OCTAVE(note)}</pitch>`);
    lines.push(
      ...noteBody(
        piece.duration,
        voice,
        tieStop,
        piece.tie,
        event.positions?.[i],
        context,
        i === 0 ? lyric : undefined
      )
    );
    lines.push("</note>");
  });
  return lines;
}

const CLEFS: Readonly<Record<Clef, readonly string[]>> = {
  treble: ["<sign>G</sign>", "<line>2</line>"],
  "treble-8vb": [
    "<sign>G</sign>",
    "<line>2</line>",
    "<clef-octave-change>-1</clef-octave-change>",
  ],
  bass: ["<sign>F</sign>", "<line>4</line>"],
  alto: ["<sign>C</sign>", "<line>3</line>"],
  tenor: ["<sign>C</sign>", "<line>4</line>"],
  tab: ["<sign>TAB</sign>", "<line>5</line>"],
};

function keyElement(key: Key): string[] {
  return [
    "<key>",
    `<fifths>${keySignatureOf(key).count}</fifths>`,
    `<mode>${key.mode}</mode>`,
    "</key>",
  ];
}

function timeElement(ts: TimeSignature): string[] {
  return [
    "<time>",
    `<beats>${ts.numerator}</beats>`,
    `<beat-type>${ts.denominator}</beat-type>`,
    "</time>",
  ];
}

/** `<staff-details>` for a tab staff: one line per string, lowest first. */
function staffDetails(inst: FrettedInstrument): string[] {
  const lines = [
    "<staff-details>",
    `<staff-lines>${inst.strings.length}</staff-lines>`,
  ];
  inst.strings.forEach((open, i) => {
    lines.push(
      `<staff-tuning line="${i + 1}">`,
      `<tuning-step>${open.letter}</tuning-step>`
    );
    if (open.alteration !== 0) {
      lines.push(`<tuning-alter>${open.alteration}</tuning-alter>`);
    }
    lines.push(
      `<tuning-octave>${open.octave}</tuning-octave>`,
      "</staff-tuning>"
    );
  });
  if (inst.capo > 0) lines.push(`<capo>${inst.capo}</capo>`);
  lines.push("</staff-details>");
  return lines;
}

function firstAttributes(
  part: NormalPart,
  key: Key,
  meter: TimeSignature
): string[] {
  return [
    "<attributes>",
    `<divisions>${DIVISIONS}</divisions>`,
    ...keyElement(key),
    ...timeElement(meter),
    "<clef>",
    ...CLEFS[part.clef],
    "</clef>",
    ...(part.tab !== undefined ? staffDetails(part.tab) : []),
    "</attributes>",
  ];
}

function tempoDirection(bpm: number): string[] {
  return [
    '<direction placement="above">',
    "<direction-type>",
    "<metronome>",
    "<beat-unit>quarter</beat-unit>",
    `<per-minute>${bpm}</per-minute>`,
    "</metronome>",
    "</direction-type>",
    `<sound tempo="${bpm}"/>`,
    "</direction>",
  ];
}

/**
 * Render notes, a chord, a scale, or a full score as a MusicXML
 * `score-partwise` document.
 *
 * Beyond notes and rests, a score can carry chord symbols (written as
 * `<harmony>`, so a lead sheet opens in notation software with its chords),
 * lyrics, rehearsal marks, and key, time, and tempo changes; a
 * {@link MultiPartScore} writes one part per instrument with several voices
 * each, and a part from `tabPart` (fretboard module) becomes a tablature
 * staff with string and fret on every note.
 *
 * @example
 * ```ts
 * import { toMusicXML, Chord, tabPart } from "musictheoryjs";
 * const xml = toMusicXML(Chord.from("Cmaj7"));
 * xml.includes("<step>C</step>"); // => true
 * xml.includes("<chord/>"); // => true
 * const sharp = toMusicXML(["F#4"], { key: "D major" });
 * sharp.includes("<fifths>2</fifths>"); // => true
 * sharp.includes("<alter>1</alter>"); // => true
 * const lead = toMusicXML([{ notes: ["E4"], symbol: "C/E", lyric: "la", duration: "1" }]);
 * lead.includes('<kind text="">major</kind>'); // => true
 * lead.includes("<bass-step>E</bass-step>"); // => true
 * lead.includes("<text>la</text>"); // => true
 * const tab = toMusicXML({ parts: [tabPart(["E2"], { instrument: "guitar" })] });
 * tab.includes("<sign>TAB</sign>"); // => true
 * tab.includes("<string>6</string>"); // => true
 * ```
 */
export function toMusicXML(
  input: ScoreInput,
  options: NotationOptions = {}
): string {
  const score = asScore(input, options);
  const first = layoutVoice(score.events, score.timeSignature);
  const meters = first.meters;

  // The key in force at each measure, from changes on the first voice.
  const keys: Key[] = [];
  {
    let key = score.key;
    first.measures.forEach((measure, i) => {
      const change = measure[0]?.first ? measure[0].event.key : undefined;
      if (change !== undefined) key = change;
      keys[i] = key;
    });
  }

  const layouts = score.parts.map((part, p) =>
    part.voices.map((voice, v) =>
      p === 0 && v === 0
        ? first
        : layoutVoice(voice, score.timeSignature, meters)
    )
  );
  const measureCount = Math.max(
    1,
    ...layouts.flatMap((voices) => voices.map((l) => l.measures.length))
  );
  const meterAt = (i: number): TimeSignature =>
    meters[i] ?? (meters[meters.length - 1] as TimeSignature);
  const keyAt = (i: number): Key =>
    keys[i] ?? keys[keys.length - 1] ?? score.key;

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="4.0">',
  ];
  if (score.title !== undefined) {
    lines.push(
      "<work>",
      `<work-title>${escapeXml(score.title)}</work-title>`,
      "</work>"
    );
  }
  lines.push("<part-list>");
  score.parts.forEach((part, p) => {
    lines.push(
      `<score-part id="P${p + 1}">`,
      `<part-name>${escapeXml(part.name ?? (score.parts.length === 1 ? "Music" : `Part ${p + 1}`))}</part-name>`,
      "</score-part>"
    );
  });
  lines.push("</part-list>");

  score.parts.forEach((part, p) => {
    lines.push(`<part id="P${p + 1}">`);
    const context: PartContext =
      part.tab !== undefined ? { tab: part.tab } : {};
    const voiceLayouts = layouts[p] as LaidOutVoice[];
    const pendingTies = voiceLayouts.map(() => false);
    for (let index = 0; index < measureCount; index++) {
      const meter = meterAt(index);
      const barLength = meter.numerator / meter.denominator;
      lines.push(`<measure number="${index + 1}">`);
      if (index === 0) {
        lines.push(...firstAttributes(part, keyAt(0), meter));
        if (p === 0 && score.tempo !== undefined) {
          lines.push(...tempoDirection(score.tempo));
        }
      } else {
        const keyChanged = keyAt(index) !== keyAt(index - 1);
        const meterChanged = meter !== meterAt(index - 1);
        if (keyChanged || meterChanged) {
          lines.push(
            "<attributes>",
            ...(keyChanged ? keyElement(keyAt(index)) : []),
            ...(meterChanged ? timeElement(meter) : []),
            "</attributes>"
          );
        }
      }
      voiceLayouts.forEach((layout, v) => {
        if (v > 0) {
          lines.push(
            "<backup>",
            `<duration>${Math.round(barLength * 4 * DIVISIONS)}</duration>`,
            "</backup>"
          );
        }
        const measure = layout.measures[index] ?? [];
        let used = 0;
        for (const piece of measure) {
          lines.push(
            ...renderPiece(
              piece,
              pendingTies[v] as boolean,
              v + 1,
              context,
              p === 0 && v === 0
            )
          );
          pendingTies[v] = piece.tie;
          used += wholeNotes(piece.duration);
        }
        // Pad a short or missing measure with rests.
        for (const rest of decomposeWholeNotes(barLength - used)) {
          lines.push(...restNote(rest, v + 1));
        }
      });
      if (index === measureCount - 1) {
        lines.push(
          '<barline location="right">',
          "<bar-style>light-heavy</bar-style>",
          "</barline>"
        );
      }
      lines.push("</measure>");
    }
    lines.push("</part>");
  });

  lines.push("</score-partwise>");
  return lines.join("\n");
}
