/** Types for changelog.mjs, which the Bun release scripts import too. */

export interface ReleaseSection {
  /** The section's heading, as inline markdown; "" when untitled. */
  title: string;
  /** The section's body, as markdown lines. */
  body: string[];
}

export interface Release {
  version: string;
  kind: "Major" | "Minor" | "Patch" | undefined;
  summary: string[];
  sections: ReleaseSection[];
  notes: string[][];
  extra: string[][];
}

export function parseChangelog(markdown: string): Release[];

export function featuredRelease(
  releases: Release[],
): (Release & { headline: string }) | undefined;

export function oneLine(lines: string[]): string;
