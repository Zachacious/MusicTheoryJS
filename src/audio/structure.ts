/**
 * Song structure from audio: self-similarity, novelty, sections.
 *
 * Beat-synchronous chroma is compared beat against beat in a
 * self-similarity matrix. A Gaussian-tapered checkerboard kernel slid along
 * its diagonal (Foote 2000) yields a novelty curve that peaks where the
 * music before a beat stops resembling the music after it; those peaks are
 * the section boundaries. Sections are then compared with each other, beat
 * by beat, and sections that repeat share a letter label (A, B, A, C, …).
 */

import { type BeatChromaOptions, beatChroma } from "./beat-chroma.js";
import { type BeatTrackOptions, trackBeats } from "./beat.js";

/** Options for {@link selfSimilarity}. */
export interface SelfSimilarityOptions {
  /**
   * Subtract the mean vector from every vector before comparing, so the
   * similarity of unrelated passages drops toward 0 (or below) rather than
   * sitting high because all chroma is non-negative. Default false.
   */
  readonly center?: boolean;
}

/** Options for {@link analyzeStructure}. */
export interface StructureOptions extends BeatChromaOptions {
  /** Beat times in seconds; tracked with {@link trackBeats} when omitted. */
  readonly beats?: readonly number[];
  /** Options for the beat tracker when `beats` is omitted. */
  readonly beatTracking?: BeatTrackOptions;
  /** Checkerboard kernel width in beats (even). Default 16. */
  readonly kernelSize?: number;
  /** Shortest section in beats. Default 8. */
  readonly minSection?: number;
  /**
   * Peak threshold, in standard deviations above the mean novelty. Lower
   * finds more boundaries. Default 0.5.
   */
  readonly threshold?: number;
  /**
   * Mean beat-by-beat similarity (centred cosine, in [-1, 1]) at or above
   * which two sections get the same label. Default 0.5.
   */
  readonly labelThreshold?: number;
}

/** One labelled section of a recording. */
export interface StructureSection {
  /** Start in seconds (a beat time). */
  readonly start: number;
  /** End in seconds (a beat time). */
  readonly end: number;
  /** Index of the first beat span of the section. */
  readonly startBeat: number;
  /** Index one past the last beat span of the section. */
  readonly endBeat: number;
  /** `"A"`, `"B"`, …: repeated sections share a label. */
  readonly label: string;
}

/** The result of {@link analyzeStructure}. */
export interface SongStructure {
  readonly sections: readonly StructureSection[];
  /** Section boundaries in seconds (every section start after the first). */
  readonly boundaries: readonly number[];
  /** Novelty per beat span: high where a new section begins. */
  readonly novelty: Float64Array;
  /** The beat times used, in seconds. */
  readonly beats: readonly number[];
}

/**
 * The self-similarity matrix of a feature sequence: entry `[i][j]` is the
 * cosine similarity of vectors `i` and `j` (0 when either is all zeros).
 * Rows are returned as separate arrays.
 *
 * @throws TypeError when `features` is not an array; RangeError when the
 *   vectors differ in length.
 *
 * @example
 * ```ts
 * import { selfSimilarity } from "musictheoryjs";
 * const m = selfSimilarity([[1, 0], [0, 1], [2, 0]]);
 * m[0][2]; // => 1
 * m[0][1]; // => 0
 * m.length; // => 3
 * ```
 */
export function selfSimilarity(
  features: readonly ArrayLike<number>[],
  options: SelfSimilarityOptions = {}
): Float64Array[] {
  if (!Array.isArray(features)) {
    throw new TypeError("features must be an array of vectors");
  }
  const n = features.length;
  if (n === 0) return [];
  const dim = (features[0] as ArrayLike<number>).length;
  const mean = new Float64Array(dim);
  for (const f of features) {
    if (f.length !== dim) {
      throw new RangeError(
        `every feature vector must have length ${dim}, got ${f.length}`
      );
    }
    if (options.center) {
      for (let d = 0; d < dim; d++)
        mean[d] = (mean[d] as number) + (f[d] as number) / n;
    }
  }
  // Unit-normalised (optionally centred) copies, flat.
  const unit = new Float64Array(n * dim);
  for (let i = 0; i < n; i++) {
    const f = features[i] as ArrayLike<number>;
    let norm = 0;
    for (let d = 0; d < dim; d++) {
      const v = (f[d] as number) - (mean[d] as number);
      unit[i * dim + d] = v;
      norm += v * v;
    }
    norm = Math.sqrt(norm);
    for (let d = 0; d < dim; d++) {
      unit[i * dim + d] =
        norm > 1e-12 ? (unit[i * dim + d] as number) / norm : 0;
    }
  }
  const rows: Float64Array[] = [];
  for (let i = 0; i < n; i++) rows.push(new Float64Array(n));
  for (let i = 0; i < n; i++) {
    const ri = rows[i] as Float64Array;
    for (let j = i; j < n; j++) {
      let s = 0;
      for (let d = 0; d < dim; d++) {
        s += (unit[i * dim + d] as number) * (unit[j * dim + d] as number);
      }
      ri[j] = s;
      (rows[j] as Float64Array)[i] = s;
    }
  }
  return rows;
}

/**
 * Foote novelty of a self-similarity matrix: a Gaussian-tapered
 * checkerboard kernel `kernelSize` wide, centred on each diagonal point,
 * compares the similarity within the past and within the future against
 * the similarity across them. Value `i` is high when a new section starts
 * at index `i`. Near the edges only the part of the kernel inside the
 * matrix is used.
 *
 * @throws RangeError when `kernelSize` is not an even number ≥ 2.
 *
 * @example
 * ```ts
 * import { noveltyCurve, selfSimilarity } from "musictheoryjs";
 * const a = [1, 0, 0];
 * const b = [0, 1, 0];
 * const features = [a, a, a, a, b, b, b, b];
 * const novelty = noveltyCurve(selfSimilarity(features), 4);
 * novelty.indexOf(Math.max(...novelty)); // => 4
 * ```
 */
export function noveltyCurve(
  ssm: readonly ArrayLike<number>[],
  kernelSize = 16
): Float64Array {
  if (!Number.isInteger(kernelSize) || kernelSize < 2 || kernelSize % 2 !== 0) {
    throw new RangeError(
      `kernelSize must be an even integer ≥ 2, got ${kernelSize}`
    );
  }
  const n = ssm.length;
  const half = kernelSize / 2;
  const sigma = half / 2;
  const out = new Float64Array(n);
  for (let t = 0; t < n; t++) {
    let same = 0;
    let sameW = 0;
    let cross = 0;
    let crossW = 0;
    for (let u = -half; u < half; u++) {
      const i = t + u;
      if (i < 0 || i >= n) continue;
      const row = ssm[i] as ArrayLike<number>;
      const pu = u + 0.5;
      for (let v = -half; v < half; v++) {
        const j = t + v;
        if (j < 0 || j >= n) continue;
        const pv = v + 0.5;
        const w = Math.exp(-(pu * pu + pv * pv) / (2 * sigma * sigma));
        const s = row[j] as number;
        if (u < 0 === v < 0) {
          same += w * s;
          sameW += w;
        } else {
          cross += w * s;
          crossW += w;
        }
      }
    }
    out[t] = sameW > 0 && crossW > 0 ? same / sameW - cross / crossW : 0;
  }
  return out;
}

/** Mean similarity of two sections compared beat by beat (shorter length). */
function sectionSimilarity(
  ssm: readonly Float64Array[],
  a: readonly [number, number],
  b: readonly [number, number]
): number {
  const la = a[1] - a[0];
  const lb = b[1] - b[0];
  const len = Math.min(la, lb);
  if (len <= 0) return 0;
  let s = 0;
  for (let k = 0; k < len; k++) {
    const i = a[0] + Math.floor((k * la) / len);
    const j = b[0] + Math.floor((k * lb) / len);
    s += (ssm[i] as Float64Array)[j] as number;
  }
  return s / len;
}

function labelOf(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : `S${index + 1}`;
}

/**
 * Find the sections of a recording and label repeats: beat-synchronous
 * chroma (from the harmonic part by default), a centred self-similarity
 * matrix, Foote novelty with a `kernelSize`-beat checkerboard, peak
 * picking (`threshold` standard deviations above the mean, at least
 * `minSection` beats apart and from either end), and greedy labelling —
 * each section takes the label of the most similar earlier section when
 * their beat-by-beat similarity reaches `labelThreshold`, else a new
 * letter.
 *
 * @throws TypeError when `samples` is not a typed array; RangeError for bad
 *   beats or options.
 *
 * @example
 * ```ts
 * import { analyzeStructure } from "musictheoryjs";
 * const sr = 4000;
 * const chord = (fs) => Array.from({ length: sr * 4 }, (_, i) =>
 *   fs.reduce((s, f) => s + Math.sin((2 * Math.PI * f * i) / sr), 0) / 3);
 * const a = chord([261.63, 329.63, 392]);
 * const b = chord([293.66, 349.23, 440]);
 * const audio = new Float64Array([...a, ...b, ...a]);
 * const beats = Array.from({ length: 25 }, (_, i) => i * 0.5);
 * const song = analyzeStructure(audio, sr, { beats, kernelSize: 8, minSection: 4 });
 * song.sections.map((s) => s.label).join(""); // => "ABA"
 * song.boundaries; // => [4, 8]
 * ```
 */
export function analyzeStructure(
  samples: Float32Array | Float64Array,
  sampleRate: number,
  options: StructureOptions = {}
): SongStructure {
  const kernelSize = options.kernelSize ?? 16;
  if (!Number.isInteger(kernelSize) || kernelSize < 2 || kernelSize % 2 !== 0) {
    throw new RangeError(
      `kernelSize must be an even integer ≥ 2, got ${kernelSize}`
    );
  }
  const minSection = options.minSection ?? 8;
  if (!Number.isInteger(minSection) || minSection < 1) {
    throw new RangeError(
      `minSection must be a positive integer, got ${minSection}`
    );
  }
  const threshold = options.threshold ?? 0.5;
  const labelThreshold = options.labelThreshold ?? 0.5;
  const beats =
    options.beats ??
    trackBeats(samples, sampleRate, options.beatTracking).beats;
  const { beats: _b, ...chromaOptions } = options;
  const spans = beatChroma(samples, sampleRate, beats, {
    harmonic: true,
    ...chromaOptions,
  });
  const n = spans.length;
  if (n === 0) {
    return {
      sections: [],
      boundaries: [],
      novelty: new Float64Array(0),
      beats,
    };
  }

  const ssm = selfSimilarity(
    spans.map((s) => s.chroma),
    { center: true }
  );
  const novelty = noveltyCurve(ssm, kernelSize);

  // Peaks: local maxima above mean + threshold·std, inside the music.
  let mean = 0;
  for (let i = 0; i < n; i++) mean += novelty[i] as number;
  mean /= n;
  let variance = 0;
  for (let i = 0; i < n; i++) variance += ((novelty[i] as number) - mean) ** 2;
  const floor = mean + threshold * Math.sqrt(variance / n);
  const radius = Math.max(1, Math.floor(minSection / 2));
  const candidates: number[] = [];
  for (let i = minSection; i <= n - minSection; i++) {
    const v = novelty[i] as number;
    if (v <= floor || v <= 0) continue;
    let isPeak = true;
    for (
      let j = Math.max(0, i - radius);
      j <= Math.min(n - 1, i + radius);
      j++
    ) {
      const w = novelty[j] as number;
      if (w > v || (w === v && j < i)) {
        isPeak = false;
        break;
      }
    }
    if (isPeak) candidates.push(i);
  }
  // Strongest first, keeping peaks at least minSection apart.
  candidates.sort((x, y) => (novelty[y] as number) - (novelty[x] as number));
  const picked: number[] = [];
  for (const c of candidates) {
    if (picked.every((p) => Math.abs(p - c) >= minSection)) picked.push(c);
  }
  picked.sort((x, y) => x - y);

  const edges = [0, ...picked, n];
  const ranges: [number, number][] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    ranges.push([edges[i] as number, edges[i + 1] as number]);
  }
  const labels: number[] = [];
  let next = 0;
  for (let i = 0; i < ranges.length; i++) {
    let best = -1;
    let bestSim = Number.NEGATIVE_INFINITY;
    for (let j = 0; j < i; j++) {
      const sim = sectionSimilarity(
        ssm,
        ranges[j] as [number, number],
        ranges[i] as [number, number]
      );
      if (sim > bestSim) {
        bestSim = sim;
        best = j;
      }
    }
    labels.push(
      best >= 0 && bestSim >= labelThreshold ? (labels[best] as number) : next++
    );
  }

  const sections: StructureSection[] = ranges.map(([from, to], i) => ({
    start: (spans[from] as { start: number }).start,
    end: (spans[to - 1] as { end: number }).end,
    startBeat: from,
    endBeat: to,
    label: labelOf(labels[i] as number),
  }));
  return {
    sections,
    boundaries: sections.slice(1).map((s) => s.start),
    novelty,
    beats,
  };
}
