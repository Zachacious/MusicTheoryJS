/**
 * Reads CHANGELOG.md into releases a page can lay out, for the What's new
 * page, the landing page's "What's new" panel, and the README block.
 *
 * Changesets writes each release as one long bullet per changeset, hard
 * wrapped, with the real structure ("**Slash chords.** …" leads, bold
 * paragraph leads, a closing "These changes fix …:" list) buried inside it.
 * `parseChangelog` recovers that structure:
 *
 * - `summary`: the opening paragraph of a release's main changeset.
 * - `sections`: one per bold lead, `{ title, body }`, with the body as
 *   markdown dedented to column 0.
 * - `notes`: blocks that belong to no section (a release with no bold leads
 *   is only `summary` and `notes`).
 *
 * Plain Node ESM with no dependencies, so the Astro build, the landing page,
 * and the Bun release scripts can all import it.
 */

const HASH = /^- [0-9a-f]{7,40}: /;

/** Split markdown lines into blocks: paragraphs, and whole lists. */
function blocks(lines) {
  const out = [];
  let current = [];
  const flush = () => {
    if (current.length) out.push(current);
    current = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") {
      // A blank line inside a list (between items or within one) does not
      // end it: the list goes on while the next text is an item or indented.
      const next = lines.slice(i + 1).find((l) => l.trim() !== "");
      const inList = current.length && /^- /.test(current[0]);
      if (inList && next !== undefined && /^(- |\s)/.test(next)) {
        current.push(line);
        continue;
      }
      flush();
      continue;
    }
    // A list straight after a paragraph line ("…versions:\n- item") is its
    // own block.
    if (/^- /.test(line) && current.length && !/^- /.test(current[0])) flush();
    current.push(line);
  }
  flush();
  return out;
}

/** A list block → its items, each item's lines dedented. */
function items(block) {
  const out = [];
  for (const line of block) {
    if (/^- /.test(line)) out.push([line.slice(2)]);
    else out[out.length - 1]?.push(line.replace(/^ {2}/, ""));
  }
  return out.map((lines) => trimBlank(lines));
}

function trimBlank(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === "") start++;
  while (end > start && lines[end - 1].trim() === "") end--;
  return lines.slice(start, end);
}

/** "**Title.** rest" / "**Title** — rest" / "**Title**: rest" → parts. */
const LEAD = /^\*\*(.+?)\*\*\s*(?:—|–|:)?\s*/;

function cleanTitle(raw) {
  return raw.replace(/[.:]\s*$/, "").trim();
}

function splitLead(lines) {
  const match = LEAD.exec(lines[0]);
  if (!match) return undefined;
  const title = cleanTitle(match[1]);
  // "**Title** — notes placed in time" reads as a sentence once the title
  // is a heading: start it with a capital.
  const first = lines[0]
    .slice(match[0].length)
    .replace(/^[a-z]/, (c) => c.toUpperCase());
  // Keep the lead's text after the bold title as the start of the body.
  return { title, body: trimBlank([first, ...lines.slice(1)]) };
}

/**
 * One changeset's text → `{ summary, sections, notes }`. Leads are only
 * honoured when there are at least two, so a lone bold phrase in prose stays
 * prose.
 */
function structure(lines) {
  const parts = blocks(lines);
  const leads = parts.flatMap((block) =>
    /^- /.test(block[0])
      ? items(block).filter((item) => LEAD.test(item[0]))
      : LEAD.test(block[0])
        ? [block]
        : [],
  );
  const summary = parts.length && !/^- /.test(parts[0][0]) ? parts.shift() : [];
  if (leads.length < 2) {
    return { summary, sections: [], notes: parts };
  }

  const sections = [];
  const notes = [];
  const push = (block) => {
    const target = sections[sections.length - 1]?.body ?? notes;
    if (target.length) target.push("");
    target.push(...block);
  };
  for (let i = 0; i < parts.length; i++) {
    const block = parts[i];
    if (/^- /.test(block[0])) {
      // A list of leads becomes sections; leftover plain items (not leads)
      // stay a list under the last section.
      let plain = [];
      for (const item of items(block)) {
        const lead = LEAD.test(item[0]) ? splitLead(item) : undefined;
        if (lead) {
          if (plain.length) push(plain);
          plain = [];
          sections.push(lead);
        } else {
          plain.push(`- ${item[0]}`, ...item.slice(1).map((l) => (l ? `  ${l}` : l)));
        }
      }
      if (plain.length) push(plain);
      continue;
    }
    const lead = splitLead(block);
    if (lead) {
      sections.push(lead);
      continue;
    }
    // "Also: …" closes a release with odds and ends.
    const also = /^Also:\s*/.exec(block[0]);
    if (also) {
      sections.push({
        title: "Also",
        body: [block[0].slice(also[0].length), ...block.slice(1)],
      });
      continue;
    }
    // "These changes fix …:" introducing a list after the sections.
    const next = parts[i + 1];
    if (/:\s*$/.test(block[block.length - 1]) && next && /^- /.test(next[0])) {
      const text = block.join(" ");
      sections.push({
        title: /\bfix/i.test(text) ? "Fixes" : "Other changes",
        body: [...block],
      });
      continue;
    }
    push(block);
  }
  return { summary, sections, notes };
}

/**
 * CHANGELOG.md → releases, newest first:
 * `{ version, kind, summary, sections, notes, extra }`. `kind` is "Major",
 * "Minor", or "Patch". A release with several changesets lists each one as
 * a section titled by its first sentence; changesets from a smaller bump in
 * the same release (a patch shipped with a minor) come in `extra`, as the
 * plain markdown of each.
 */
export function parseChangelog(markdown) {
  const releases = [];
  let release;
  let group;
  for (const line of markdown.split("\n")) {
    const version = /^## (\S+)\s*$/.exec(line);
    if (version) {
      release = { version: version[1], groups: [] };
      releases.push(release);
      group = undefined;
      continue;
    }
    if (!release) continue; // the "# musictheoryjs" title
    const heading = /^### (Major|Minor|Patch) Changes\s*$/.exec(line);
    if (heading) {
      group = { kind: heading[1], entries: [] };
      release.groups.push(group);
      continue;
    }
    if (!group) continue;
    if (HASH.test(line)) group.entries.push([line.replace(HASH, "")]);
    else group.entries[group.entries.length - 1]?.push(line.replace(/^ {2}/, ""));
  }

  return releases.map(({ version, groups }) => {
    const [main, ...rest] = groups;
    const entries = (main?.entries ?? []).map(trimBlank);
    const extra = rest.flatMap((g) => g.entries.map(trimBlank));
    if (entries.length === 1) {
      return { version, kind: main.kind, ...structure(entries[0]), extra };
    }
    // Several changesets: each is a section, titled by its first sentence
    // when that sentence is short enough to be a title.
    const sections = entries.map((entry) => {
      const [first, ...more] = entry;
      const sentence = /^(.{3,80}?)\.(\s+|$)/.exec(first);
      if (!sentence) return { title: "", body: entry };
      const remainder = first.slice(sentence[0].length);
      return {
        title: sentence[1].replace(/\s*\(roadmap Phase \d+\)/, ""),
        body: trimBlank([remainder, ...more]),
      };
    });
    const titled = sections.every((s) => s.title);
    return {
      version,
      kind: main?.kind,
      summary: [],
      sections: titled ? sections : [],
      notes: titled ? [] : entries.map((e) => [`- ${e[0]}`, ...e.slice(1).map((l) => (l ? `  ${l}` : l))]),
      extra,
    };
  });
}

/**
 * The release a "What's new" panel should feature: the newest minor or
 * major, since patch releases rarely carry headline features. Its
 * `headline` is the version without the patch ("3.3"), which stays true
 * through the patches that follow it.
 */
export function featuredRelease(releases) {
  const release = releases.find((r) => r.kind === "Minor" || r.kind === "Major") ?? releases[0];
  if (!release) return undefined;
  const headline = release.version.replace(/^(\d+\.\d+)\.\d+.*$/, "$1");
  return { ...release, headline };
}

/** Markdown → one line of text (for a summary or a title): unwrap lines. */
export function oneLine(lines) {
  return lines.join(" ").replace(/\s+/g, " ").trim();
}
