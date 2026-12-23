/**
 * Internal helpers for MIDI meta events: text encoding and key-signature
 * names. Not part of the public API (the midi barrel does not export it).
 */

/** Major keys by sharp count, -7 (seven flats) to 7 (seven sharps). */
const MAJOR = [
  "Cb",
  "Gb",
  "Db",
  "Ab",
  "Eb",
  "Bb",
  "F",
  "C",
  "G",
  "D",
  "A",
  "E",
  "B",
  "F#",
  "C#",
];
/** Minor keys by sharp count, -7 to 7. */
const MINOR = [
  "Ab",
  "Eb",
  "Bb",
  "F",
  "C",
  "G",
  "D",
  "A",
  "E",
  "B",
  "F#",
  "C#",
  "G#",
  "D#",
  "A#",
];

/** The key a FF 59 event names: `sf` sharps (negative = flats), `mi` 0 for
 * major or 1 for minor. Throws a SyntaxError on values outside the spec. */
export function keyNameFromSignature(sf: number, mi: number): string {
  if (sf < -7 || sf > 7 || mi > 1) {
    throw new SyntaxError(
      `malformed key-signature event (sharps ${sf}, mode byte ${mi}); expected -7 to 7 sharps and mode 0 or 1`
    );
  }
  const names = mi === 1 ? MINOR : MAJOR;
  return `${names[sf + 7] as string} ${mi === 1 ? "minor" : "major"}`;
}

/** The `[sf, mi]` bytes for a key name (`"Eb major"`, `"c minor"`, `"G"`).
 * Throws when the name does not parse or the key needs more than seven
 * sharps or flats. */
export function signatureFromKeyName(name: string): [number, number] {
  const m = /^\s*([A-Ga-g])([#b]?)(?:\s+(major|minor))?\s*$/i.exec(name);
  if (!m) {
    throw new SyntaxError(
      `invalid key: "${name}" (expected "<tonic>", "<tonic> major", or "<tonic> minor")`
    );
  }
  const tonic = (m[1] as string).toUpperCase() + (m[2] as string);
  const minor = (m[3] ?? "major").toLowerCase() === "minor";
  const index = (minor ? MINOR : MAJOR).indexOf(tonic);
  if (index < 0) {
    throw new RangeError(
      `"${name}" has no MIDI key signature (it needs more than seven sharps or flats)`
    );
  }
  return [index - 7, minor ? 1 : 0];
}

/** UTF-8 bytes of a string. */
export function encodeText(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) {
      out.push(
        0xe0 | (cp >> 12),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return out;
}

/** Decode text meta-event bytes: UTF-8 when the bytes are valid UTF-8, else
 * Latin-1 (older files store text one byte per character). */
export function decodeText(bytes: Uint8Array): string {
  return decodeUtf8(bytes) ?? String.fromCharCode(...bytes);
}

function decodeUtf8(bytes: Uint8Array): string | null {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i] as number;
    let cp: number;
    let extra: number;
    if (b < 0x80) {
      cp = b;
      extra = 0;
    } else if (b >= 0xc2 && b < 0xe0) {
      cp = b & 0x1f;
      extra = 1;
    } else if (b >= 0xe0 && b < 0xf0) {
      cp = b & 0x0f;
      extra = 2;
    } else if (b >= 0xf0 && b < 0xf5) {
      cp = b & 0x07;
      extra = 3;
    } else {
      return null;
    }
    for (let k = 1; k <= extra; k++) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (c & 0x3f);
    }
    // Reject overlong forms, surrogates, and values past U+10FFFF.
    if (
      (extra === 2 && cp < 0x800) ||
      (extra === 3 && (cp < 0x10000 || cp > 0x10ffff)) ||
      (cp >= 0xd800 && cp <= 0xdfff)
    ) {
      return null;
    }
    out += String.fromCodePoint(cp);
    i += extra + 1;
  }
  return out;
}
