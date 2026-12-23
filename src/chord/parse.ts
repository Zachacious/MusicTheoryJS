/**
 * Parsing chord symbols like `Cmaj7`, `F#m`, `Bb7`, `Gdim`, `Am7b5`.
 *
 * A symbol is a root note (letter + accidentals, no octave) followed by a
 * quality suffix. The accepted suffixes come straight from the chord
 * dictionary: every canonical {@link ChordQuality} name, every display
 * suffix, and every alias in {@link CHORD_DEFINITIONS} parses. Unicode
 * accidentals in the suffix (`♭9`, `♯11`) are read as `b9`, `#11`.
 */

import type { Interval } from "../interval/interval.js";
import { tryParseNote } from "../pitch/parse.js";
import type { SpelledPitch } from "../pitch/spelled.js";
import { applyChordModifiers, parseChordModifiers } from "./modify.js";
import { exactQuality } from "./symbol.js";
import {
  CHORD_DEFINITIONS,
  type ChordQuality,
  chordDictionaryVersion,
  chordTemplate,
  isChordQuality,
} from "./templates.js";

/**
 * Suffix → canonical quality, generated from the chord dictionary. Rebuilt
 * whenever the dictionary changes, so a quality registered at runtime is
 * parseable from its symbol immediately.
 */
let suffixCache: ReadonlyMap<string, ChordQuality> = new Map();
let suffixCacheVersion = -1;

function suffixToQuality(): ReadonlyMap<string, ChordQuality> {
  const version = chordDictionaryVersion();
  if (version === suffixCacheVersion) return suffixCache;
  const map = new Map<string, ChordQuality>();
  for (const def of CHORD_DEFINITIONS) {
    for (const suffix of [def.name, def.suffix, ...def.aliases]) {
      const existing = map.get(suffix);
      if (existing !== undefined && existing !== def.name) {
        throw new Error(
          `chord dictionary conflict: suffix "${suffix}" maps to both "${existing}" and "${def.name}"`
        );
      }
      map.set(suffix, def.name);
    }
  }
  suffixCache = map;
  suffixCacheVersion = version;
  return map;
}

/** Fold unicode accidentals/symbols in a quality suffix to their ASCII forms. */
function normalizeSuffix(suffix: string): string {
  return suffix.replace(/♯/gu, "#").replace(/♭/gu, "b").replace(/˚/gu, "°");
}

/**
 * The canonical quality for a name that may already be canonical (`"min7"`)
 * or a symbol-suffix alias (`"m7"`, `"Δ"`, `"-7"`), or `null` when unknown.
 *
 * @example
 * ```ts
 * import { normalizeChordQuality } from "musictheoryjs";
 * normalizeChordQuality("m7"); // => "min7"
 * normalizeChordQuality("min7"); // => "min7"
 * normalizeChordQuality("ø"); // => "min7b5"
 * normalizeChordQuality("what"); // => null
 * ```
 */
export function normalizeChordQuality(name: string): ChordQuality | null {
  if (isChordQuality(name)) return name;
  return suffixToQuality().get(normalizeSuffix(name)) ?? null;
}

/** A chord symbol split into its parts. */
export interface ParsedChordSymbol {
  readonly root: SpelledPitch;
  /**
   * The canonical quality: the exact dictionary quality when the tones match
   * one (`"C7(b9)"` is `dom7b9`), otherwise the quality the modifiers were
   * applied to (`"Dmaj7no5"` is `maj7`).
   */
  readonly quality: ChordQuality;
  /** The chord tones above the root, after any modifiers. */
  readonly intervals: readonly Interval[];
  /** True when {@link quality} describes the tones exactly. */
  readonly exact: boolean;
  /** The slash bass (`"C/E"` → E), when the symbol has one. */
  readonly bass?: SpelledPitch;
}

const ROOT = /^\s*([A-Ga-g][#♯bx♭𝄪𝄫]*)(.*?)\s*$/u;
const SLASH_BASS = /^(.*?)\s*\/\s*([A-Ga-g][#♯bx♭𝄪𝄫]*)$/u;

type ParseResult =
  | { readonly ok: true; readonly value: ParsedChordSymbol }
  | { readonly ok: false; readonly message: string };

function readSymbol(symbol: string): ParseResult {
  const unrecognised = (): ParseResult => ({
    ok: false,
    message: `unrecognised chord symbol: "${symbol}"`,
  });
  const match = ROOT.exec(symbol);
  if (!match) return unrecognised();
  const [, rootRaw, restRaw = ""] = match;
  const root = tryParseNote(rootRaw as string);
  if (!root) return unrecognised();

  let suffix = normalizeSuffix(restRaw);
  let bass: SpelledPitch | undefined;
  const slash = SLASH_BASS.exec(suffix);
  if (slash) {
    const parsedBass = tryParseNote(slash[2] as string);
    if (!parsedBass) return unrecognised();
    bass = { ...parsedBass, octave: root.octave - 1 };
    suffix = (slash[1] as string).trim();
  }

  const map = suffixToQuality();
  const direct = map.get(suffix);
  if (direct !== undefined) {
    return {
      ok: true,
      value: withBass(
        {
          root,
          quality: direct,
          intervals: chordTemplate(direct),
          exact: true,
        },
        bass
      ),
    };
  }

  // Longest known quality prefix whose remainder reads as modifiers.
  let failure: string | null = null;
  for (let len = suffix.length - 1; len >= 0; len--) {
    const base = map.get(suffix.slice(0, len));
    if (base === undefined) continue;
    const mods = parseChordModifiers(suffix.slice(len));
    if (mods === null) continue;
    try {
      const intervals = applyChordModifiers(chordTemplate(base), mods);
      const exactName = exactQuality(intervals);
      return {
        ok: true,
        value: withBass(
          {
            root,
            quality: exactName ?? base,
            intervals,
            exact: exactName !== undefined,
          },
          bass
        ),
      };
    } catch (error) {
      failure ??= `chord symbol "${symbol}": ${(error as Error).message}`;
    }
  }
  return failure !== null ? { ok: false, message: failure } : unrecognised();
}

function withBass(
  parsed: Omit<ParsedChordSymbol, "bass">,
  bass: SpelledPitch | undefined
): ParsedChordSymbol {
  if (
    bass === undefined ||
    (bass.step === parsed.root.step &&
      bass.alteration === parsed.root.alteration)
  ) {
    return parsed;
  }
  return { ...parsed, bass };
}

/**
 * Parse a chord symbol, or return `null` if it isn't recognised. The root
 * defaults to octave 4 and a slash bass sits in the octave below.
 *
 * Beyond the dictionary's suffixes, a symbol may carry a slash bass
 * (`"C/E"`), omissions (`"no5"`, `"omit3"`), added tones (`"add9"`,
 * `"(13)"`), raised or lowered tones (`"b9"`, `"#11"`, `"(b5)"`), `sus2` /
 * `sus4`, and a major seventh in parentheses (`"Cm(maj7)"`).
 *
 * @example
 * ```ts
 * import { tryParseChordSymbol } from "musictheoryjs";
 * tryParseChordSymbol("C7(b9,#11)")?.quality; // => "dom7b9s11"
 * tryParseChordSymbol("Dmaj7no5")?.exact; // => false
 * tryParseChordSymbol("C/E")?.bass?.step; // => 2
 * tryParseChordSymbol("Hmaj7"); // => null
 * ```
 */
export function tryParseChordSymbol(symbol: string): ParsedChordSymbol | null {
  const result = readSymbol(symbol);
  return result.ok ? result.value : null;
}

/**
 * Parse a chord symbol into its root, quality, tones, and slash bass; see
 * {@link tryParseChordSymbol} for what a symbol may contain.
 * @throws {SyntaxError} naming the problem when the symbol is not
 *   recognised — including a modifier that cannot apply (`"Cno7"`: the
 *   chord has no 7th to omit).
 *
 * @example
 * ```ts
 * import { parseChordSymbol } from "musictheoryjs";
 * parseChordSymbol("Cm(maj7)").quality; // => "minMaj7"
 * parseChordSymbol("Csus2/G").bass?.step; // => 4
 * parseChordSymbol("Cno7"); // => throws "has no 7th to omit"
 * ```
 */
export function parseChordSymbol(symbol: string): ParsedChordSymbol {
  const result = readSymbol(symbol);
  if (!result.ok) throw new SyntaxError(result.message);
  return result.value;
}
