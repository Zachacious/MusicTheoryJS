/**
 * The interval module: spelled diatonic intervals, their names/qualities, and
 * spelling-correct transposition.
 */

export * from "./interval.js";
export * from "./parse.js";
export * from "./constants.js";
export * from "./random.js";
// The public transpose (notes and interval names in, a Note out) takes the
// place of the plain-data core exported by ./interval.js.
export { transpose } from "./transpose.js";
export * from "./names.js";
