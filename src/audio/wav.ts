/**
 * WAV (RIFF/WAVE) reading and writing, so a recording can go from a file's
 * bytes to sample buffers and back without a decoder dependency.
 *
 * Reads integer PCM at 8, 16, 24, and 32 bits and IEEE float at 32 and 64
 * bits, mono or any number of channels, including WAVE_FORMAT_EXTENSIBLE
 * headers. Integer samples are scaled to [-1, 1) by dividing by
 * 2^(bits − 1), and writing reverses that exactly, so integer files
 * round-trip bit for bit.
 */

/** How samples are stored in a WAV file. */
export type WavEncoding =
  | "pcm8"
  | "pcm16"
  | "pcm24"
  | "pcm32"
  | "float32"
  | "float64";

/** A decoded WAV file. */
export interface WavData<T extends Float32Array | Float64Array = Float32Array> {
  /** Samples per second. */
  readonly sampleRate: number;
  /** One buffer per channel, each in [-1, 1] for integer encodings. */
  readonly channels: readonly T[];
  /** The encoding the file used. */
  readonly encoding: WavEncoding;
}

/** Options for {@link parseWav}. */
export interface ParseWavOptions {
  /** Decode into Float64Array channels. Needed to keep 32-bit integer
   * samples exact (Float32Array holds 24 bits of mantissa). Default false. */
  float64?: boolean;
}

const FORMAT_PCM = 1;
const FORMAT_FLOAT = 3;
const FORMAT_EXTENSIBLE = 0xfffe;

function asBytes(input: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError("parseWav expects an ArrayBuffer or a typed array");
}

function tag(view: DataView, at: number): string {
  return String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3)
  );
}

function encodingOf(format: number, bits: number): WavEncoding {
  if (format === FORMAT_PCM) {
    if (bits === 8) return "pcm8";
    if (bits === 16) return "pcm16";
    if (bits === 24) return "pcm24";
    if (bits === 32) return "pcm32";
    throw new RangeError(`unsupported WAV PCM bit depth ${bits}`);
  }
  if (format === FORMAT_FLOAT) {
    if (bits === 32) return "float32";
    if (bits === 64) return "float64";
    throw new RangeError(`unsupported WAV float bit depth ${bits}`);
  }
  throw new RangeError(`unsupported WAV format tag ${format}`);
}

/**
 * Decode a WAV file's bytes into a sample rate and one buffer per channel.
 * Chunks other than `fmt ` and `data` are skipped.
 * @throws {TypeError} when the input is not bytes.
 * @throws {RangeError} when the bytes are not a RIFF/WAVE file, a chunk is
 * missing or truncated, or the encoding is unsupported.
 *
 * @example
 * ```ts
 * import { parseWav, writeWav } from "musictheoryjs";
 * const bytes = writeWav([new Float32Array([0, 0.5, -0.5])], 8000);
 * const wav = parseWav(bytes);
 * wav.sampleRate; // => 8000
 * wav.encoding; // => "pcm16"
 * Array.from(wav.channels[0]); // => [0, 0.5, -0.5]
 * parseWav(new Uint8Array(12)); // => throws "RIFF"
 * ```
 */
export function parseWav(
  input: ArrayBuffer | ArrayBufferView,
  options?: ParseWavOptions & { float64?: false }
): WavData<Float32Array>;
export function parseWav(
  input: ArrayBuffer | ArrayBufferView,
  options: ParseWavOptions & { float64: true }
): WavData<Float64Array>;
export function parseWav(
  input: ArrayBuffer | ArrayBufferView,
  options: ParseWavOptions = {}
): WavData<Float32Array> | WavData<Float64Array> {
  const bytes = asBytes(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    bytes.byteLength < 12 ||
    tag(view, 0) !== "RIFF" ||
    tag(view, 8) !== "WAVE"
  ) {
    throw new RangeError("not a WAV file: missing RIFF/WAVE header");
  }

  let format = -1;
  let channelCount = 0;
  let sampleRate = 0;
  let bits = 0;
  let blockAlign = 0;
  let dataAt = -1;
  let dataLength = 0;

  let at = 12;
  while (at + 8 <= bytes.byteLength) {
    const id = tag(view, at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt ") {
      if (size < 16 || body + 16 > bytes.byteLength) {
        throw new RangeError("WAV fmt chunk is truncated");
      }
      format = view.getUint16(body, true);
      channelCount = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      blockAlign = view.getUint16(body + 12, true);
      bits = view.getUint16(body + 14, true);
      if (format === FORMAT_EXTENSIBLE) {
        if (size < 40 || body + 26 > bytes.byteLength) {
          throw new RangeError("WAV extensible fmt chunk is truncated");
        }
        // The sub-format GUID starts with the plain format tag.
        format = view.getUint16(body + 24, true);
      }
    } else if (id === "data") {
      dataAt = body;
      // Some writers leave the size at 0 or 0xFFFFFFFF when streaming.
      dataLength = Math.min(size, bytes.byteLength - body);
      if (size === 0) dataLength = bytes.byteLength - body;
    }
    at = body + size + (size & 1);
  }

  if (format === -1) throw new RangeError("WAV file has no fmt chunk");
  if (dataAt === -1) throw new RangeError("WAV file has no data chunk");
  if (channelCount < 1) throw new RangeError("WAV file declares no channels");
  if (!(sampleRate > 0)) {
    throw new RangeError("WAV file declares no sample rate");
  }
  const encoding = encodingOf(format, bits);
  const width = bits / 8;
  if (blockAlign !== width * channelCount) {
    throw new RangeError(
      `WAV block align ${blockAlign} does not match ${channelCount} channel(s) of ${bits}-bit samples`
    );
  }

  const frames = Math.floor(dataLength / blockAlign);
  const Ctor = options.float64 ? Float64Array : Float32Array;
  const channels = Array.from({ length: channelCount }, () => new Ctor(frames));

  for (let c = 0; c < channelCount; c++) {
    const out = channels[c] as Float32Array | Float64Array;
    let p = dataAt + c * width;
    switch (encoding) {
      case "pcm8":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          out[i] = ((bytes[p] as number) - 128) / 128;
        }
        break;
      case "pcm16":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          out[i] = view.getInt16(p, true) / 32768;
        }
        break;
      case "pcm24":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          const v =
            (bytes[p] as number) |
            ((bytes[p + 1] as number) << 8) |
            ((bytes[p + 2] as number) << 16);
          out[i] = ((v << 8) >> 8) / 8388608;
        }
        break;
      case "pcm32":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          out[i] = view.getInt32(p, true) / 2147483648;
        }
        break;
      case "float32":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          out[i] = view.getFloat32(p, true);
        }
        break;
      case "float64":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          out[i] = view.getFloat64(p, true);
        }
        break;
    }
  }

  return { sampleRate, channels, encoding } as
    | WavData<Float32Array>
    | WavData<Float64Array>;
}

/** Options for {@link writeWav}. */
export interface WriteWavOptions {
  /** Sample encoding. Default `"pcm16"`. */
  encoding?: WavEncoding;
}

const BITS: Readonly<Record<WavEncoding, number>> = {
  pcm8: 8,
  pcm16: 16,
  pcm24: 24,
  pcm32: 32,
  float32: 32,
  float64: 64,
};

/** Scale a sample to a signed integer of `bits`, rounding and clamping. */
function toInt(sample: number, bits: number): number {
  const scale = 2 ** (bits - 1);
  const v = Math.round(sample * scale);
  if (v >= scale) return scale - 1;
  if (v < -scale) return -scale;
  return v;
}

/**
 * Encode sample buffers as a WAV file. Pass one buffer for mono or an array
 * of equal-length buffers, one per channel. Integer encodings clamp samples
 * to [-1, 1) and round to the nearest step; float encodings store samples as
 * they are.
 * @throws {RangeError} for a non-positive sample rate, no channels, channels
 * of different lengths, or an unknown encoding.
 *
 * @example
 * ```ts
 * import { writeWav, parseWav } from "musictheoryjs";
 * const bytes = writeWav(new Float32Array([0.25, -1]), 44100, { encoding: "pcm24" });
 * bytes.length; // => 50
 * Array.from(parseWav(bytes).channels[0]); // => [0.25, -1]
 * writeWav([new Float32Array(2), new Float32Array(3)], 44100); // => throws "same length"
 * ```
 */
export function writeWav(
  channels:
    | Float32Array
    | Float64Array
    | readonly (Float32Array | Float64Array)[],
  sampleRate: number,
  options: WriteWavOptions = {}
): Uint8Array {
  const list: readonly (Float32Array | Float64Array)[] = ArrayBuffer.isView(
    channels
  )
    ? [channels as Float32Array | Float64Array]
    : (channels as readonly (Float32Array | Float64Array)[]);
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new RangeError(
      `sample rate must be a positive integer, got ${sampleRate}`
    );
  }
  if (list.length === 0) throw new RangeError("writeWav needs a channel");
  const encoding = options.encoding ?? "pcm16";
  const bits = BITS[encoding];
  if (bits === undefined) {
    throw new RangeError(`unknown WAV encoding "${encoding}"`);
  }
  const frames = (list[0] as Float32Array | Float64Array).length;
  for (const ch of list) {
    if (ch.length !== frames) {
      throw new RangeError("every WAV channel must have the same length");
    }
  }

  const width = bits / 8;
  const blockAlign = width * list.length;
  const dataLength = frames * blockAlign;
  const out = new Uint8Array(44 + dataLength + (dataLength & 1));
  const view = new DataView(out.buffer);
  const ascii = (at: number, s: string) => {
    for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, out.length - 8, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  const isFloat = encoding === "float32" || encoding === "float64";
  view.setUint16(20, isFloat ? FORMAT_FLOAT : FORMAT_PCM, true);
  view.setUint16(22, list.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bits, true);
  ascii(36, "data");
  view.setUint32(40, dataLength, true);

  for (let c = 0; c < list.length; c++) {
    const ch = list[c] as Float32Array | Float64Array;
    let p = 44 + c * width;
    switch (encoding) {
      case "pcm8":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          out[p] = toInt(ch[i] as number, 8) + 128;
        }
        break;
      case "pcm16":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          view.setInt16(p, toInt(ch[i] as number, 16), true);
        }
        break;
      case "pcm24":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          const v = toInt(ch[i] as number, 24);
          out[p] = v & 0xff;
          out[p + 1] = (v >> 8) & 0xff;
          out[p + 2] = (v >> 16) & 0xff;
        }
        break;
      case "pcm32":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          view.setInt32(p, toInt(ch[i] as number, 32), true);
        }
        break;
      case "float32":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          view.setFloat32(p, ch[i] as number, true);
        }
        break;
      case "float64":
        for (let i = 0; i < frames; i++, p += blockAlign) {
          view.setFloat64(p, ch[i] as number, true);
        }
        break;
    }
  }
  return out;
}
