import { describe, expect, test } from "bun:test";
import { readmeBlock, syncReadme } from "./sync-readme.js";

const ROOT = new URL("..", import.meta.url).pathname;

describe("README What's new block", () => {
  test("matches CHANGELOG.md (run `bun run scripts/sync-readme.ts`)", async () => {
    const readme = await Bun.file(`${ROOT}README.md`).text();
    const changelog = await Bun.file(`${ROOT}CHANGELOG.md`).text();
    expect(syncReadme(readme, changelog)).toBe(readme);
  });

  test("features the newest minor or major, not a later patch", () => {
    const changelog = [
      "# musictheoryjs",
      "",
      "## 4.1.1",
      "",
      "### Patch Changes",
      "",
      "- abc1234: Fix a typo.",
      "",
      "## 4.1.0",
      "",
      "### Minor Changes",
      "",
      "- def5678: Two new things.",
      "",
      "  - **First thing.** It does one.",
      "  - **Second thing.** It does two.",
      "",
      "  These changes fix old answers:",
      "",
      "  - One was wrong.",
    ].join("\n");
    const block = readmeBlock(changelog);
    expect(block).toContain("## What's new in v4.1\n");
    expect(block).toContain(
      "Two new things.\n\n- First thing\n- Second thing\n"
    );
    expect(block).not.toContain("- Fixes");
    expect(block).toContain(
      "4.1.0 release notes, fixes included →](https://musictheoryjs.com/whats-new/#410)"
    );
  });

  test("refuses a README without markers", () => {
    expect(() => syncReadme("# Title", "## 1.0.0")).toThrow(/markers/);
  });
});
