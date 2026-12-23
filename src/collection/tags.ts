/**
 * Tag queries, shared by the scale and chord dictionaries.
 *
 * A query is a single tag, a list of tags (all required), or an object with
 * `all`, `any`, and `none` lists. Tags are lowercase words or kebab-case
 * phrases (`"pentatonic"`, `"melodic-minor"`); matching is exact.
 */

/** A tag filter: one tag, a list that must all match, or an object
 * combining required (`all`), alternative (`any`), and excluded (`none`)
 * tags. */
export type TagQuery =
  | string
  | readonly string[]
  | {
      readonly all?: readonly string[];
      readonly any?: readonly string[];
      readonly none?: readonly string[];
    };

/**
 * True when a tag list satisfies a {@link TagQuery}. An empty `any` list
 * places no constraint.
 * @throws {TypeError} when the query is not a string, an array, or an object.
 *
 * @example
 * ```ts
 * import { matchesTags } from "musictheoryjs";
 * const tags = ["pentatonic", "japanese", "minor"];
 * matchesTags(tags, "japanese"); // => true
 * matchesTags(tags, ["pentatonic", "minor"]); // => true
 * matchesTags(tags, { any: ["chinese", "japanese"], none: ["major"] }); // => true
 * matchesTags(tags, { all: ["pentatonic"], none: ["minor"] }); // => false
 * ```
 */
export function matchesTags(tags: readonly string[], query: TagQuery): boolean {
  if (typeof query === "string") return tags.includes(query);
  if (Array.isArray(query)) return query.every((t) => tags.includes(t));
  if (typeof query !== "object" || query === null) {
    throw new TypeError(
      `tag query must be a tag, a list of tags, or { all, any, none }, got ${String(query)}`
    );
  }
  const {
    all = [],
    any = [],
    none = [],
  } = query as {
    readonly all?: readonly string[];
    readonly any?: readonly string[];
    readonly none?: readonly string[];
  };
  return (
    all.every((t) => tags.includes(t)) &&
    (any.length === 0 || any.some((t) => tags.includes(t))) &&
    !none.some((t) => tags.includes(t))
  );
}
