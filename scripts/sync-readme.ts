/**
 * Keep the README's "What's new" block in step with CHANGELOG.md.
 *
 * The block sits between `<!-- whats-new:start -->` and
 * `<!-- whats-new:end -->` near the top of the README. It features the newest
 * minor or major release: its summary, the title of each feature section, and
 * a link to the full notes on the What's new page. The docs site's landing
 * page reads the same release through the same parser
 * (docs/src/integrations/changelog.mjs), so the three never disagree.
 *
 * This runs from the `version` script, after Changesets writes CHANGELOG.md,
 * so the Version Packages PR carries the new block. `sync-readme.test.ts`
 * fails CI if the README falls out of step.
 */

import {
  featuredRelease,
  oneLine,
  parseChangelog,
} from "../docs/src/integrations/changelog.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const START = "<!-- whats-new:start -->";
const END = "<!-- whats-new:end -->";
const SITE = "https://musictheoryjs.com/whats-new/";

/** Section titles that close a release rather than name a feature. */
const NOT_FEATURES = new Set(["Fixes", "Also", "Other changes"]);

/** The block's markdown, markers included, for a changelog's text. */
export function readmeBlock(changelog: string): string {
  const release = featuredRelease(parseChangelog(changelog));
  if (!release) throw new Error("CHANGELOG.md has no releases");
  const features = release.sections
    .map((s) => s.title)
    .filter((t) => t && !NOT_FEATURES.has(t));
  const fixes = release.sections.some((s) => s.title === "Fixes");
  const anchor = release.version.replace(/[^0-9a-z]/gi, "");
  const lines = [START, `## What's new in v${release.headline}`, ""];
  if (release.summary.length) lines.push(oneLine(release.summary), "");
  for (const feature of features) lines.push(`- ${feature}`);
  if (features.length) lines.push("");
  lines.push(
    `[Read the full ${release.version} release notes${fixes ? ", fixes included" : ""} →](${SITE}#${anchor})`,
    END
  );
  return lines.join("\n");
}

/** The README with its block replaced; throws when the markers are missing. */
export function syncReadme(readme: string, changelog: string): string {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start < 0 || end < start) {
    throw new Error(
      `README.md needs ${START} and ${END} markers around the What's new block`
    );
  }
  return (
    readme.slice(0, start) +
    readmeBlock(changelog) +
    readme.slice(end + END.length)
  );
}

if (import.meta.main) {
  const readme = await Bun.file(`${ROOT}README.md`).text();
  const changelog = await Bun.file(`${ROOT}CHANGELOG.md`).text();
  const next = syncReadme(readme, changelog);
  if (next === readme) {
    console.log("README What's new block already current");
  } else {
    await Bun.write(`${ROOT}README.md`, next);
    console.log("README What's new block updated");
  }
}
