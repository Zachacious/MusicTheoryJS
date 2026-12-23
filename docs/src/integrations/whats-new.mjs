/**
 * Astro integration: builds the What's new page (/whats-new/) from the
 * repository's CHANGELOG.md, so release notes are written once, as a
 * changeset, and the site never drifts from what was published.
 *
 * Runs on every `astro dev` and `astro build`, before the content layer reads
 * the docs collection. In dev, editing CHANGELOG.md restarts the server,
 * which regenerates the page. The generated file is gitignored.
 *
 * Changesets writes no dates, so each release is dated by the commit that
 * added its `## x.y.z` heading to CHANGELOG.md: the merge of the Version
 * Packages PR, which is when it published. A shallow clone has no such
 * history, and the page then omits dates rather than print wrong ones (the
 * docs workflow checks out with full history).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseChangelog } from "./changelog.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CHANGELOG = `${ROOT}CHANGELOG.md`;
const PAGE = fileURLToPath(
  new URL("../content/docs/whats-new.md", import.meta.url),
);
const REPO = "https://github.com/Zachacious/MusicTheoryJS";

const RELEASE_KIND = {
  Major: "Major release",
  Minor: "Minor release",
  Patch: "Patch release",
};

function git(args) {
  try {
    return execFileSync("git", args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

/** YYYY-MM-DD → "August 1, 2026", or "" when the history can't say. */
function releaseDate(version, shallow) {
  if (shallow) return "";
  // Oldest commit that changed the count of this heading. Taking the oldest
  // also handles prefixes: adding "## 3.0.10" later matches "## 3.0.1" too.
  const days = git([
    "log",
    "--format=%cs",
    `-S## ${version}`,
    "--",
    "CHANGELOG.md",
  ]).split("\n");
  const day = days[days.length - 1];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function indent(lines) {
  return lines.map((l) => (l ? `  ${l}` : l));
}

function render(releases, shallow) {
  const out = [
    "---",
    "title: What's new",
    "description: Every published version of MusicTheoryJS, newest first, with what each one added, changed, and fixed.",
    "tableOfContents:",
    "  maxHeadingLevel: 2",
    "---",
    "",
    "<!-- Generated from CHANGELOG.md by src/integrations/whats-new.mjs. Edit the changeset, not this file. -->",
    "",
    `Every published version, newest first. The same notes are in [CHANGELOG.md](${REPO}/blob/master/CHANGELOG.md) and on [GitHub Releases](${REPO}/releases). Coming from 2.x? Start with the [migration guide](/guides/migration/).`,
    "",
  ];
  releases.forEach((release, i) => {
    const { version, kind, summary, sections, notes, extra } = release;
    const date = releaseDate(version, shallow);
    const meta = [
      kind && `<span class="release-kind" data-kind="${kind.toLowerCase()}">${RELEASE_KIND[kind]}</span>`,
      date && `<span class="release-date">${date}</span>`,
      i === 0 && `<span class="release-latest">Latest</span>`,
    ].filter(Boolean);
    // Each release is a card. The markdown inside stays markdown: the
    // wrapper tags sit on their own lines, separated by blank lines.
    out.push(`<section class="release">`, "", `## ${version}`, "");
    if (meta.length) out.push(`<p class="release-meta">${meta.join("")}</p>`, "");
    if (summary.length) out.push(...summary, "");
    for (const block of notes) out.push(...block, "");
    for (const { title, body } of sections) {
      if (title) out.push(`### ${title}`, "");
      out.push(...body, "");
    }
    if (extra.length) {
      out.push("### Also in this release", "");
      for (const [first, ...more] of extra) out.push(`- ${first}`, ...indent(more));
      out.push("");
    }
    out.push("</section>", "");
  });
  return `${out.join("\n").trimEnd()}\n`;
}

export function generateWhatsNew() {
  const shallow = git(["rev-parse", "--is-shallow-repository"]) === "true";
  const page = render(parseChangelog(readFileSync(CHANGELOG, "utf8")), shallow);
  // Rewriting an unchanged file would trigger a needless content reload.
  if (existsSync(PAGE) && readFileSync(PAGE, "utf8") === page) return;
  writeFileSync(PAGE, page);
}

export function whatsNew() {
  return {
    name: "mtjs-whats-new",
    hooks: {
      "astro:config:setup": ({ addWatchFile, logger }) => {
        generateWhatsNew();
        addWatchFile(CHANGELOG);
        logger.info("generated whats-new.md from CHANGELOG.md");
      },
    },
  };
}
