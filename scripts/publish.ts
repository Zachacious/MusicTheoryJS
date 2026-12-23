/**
 * `changeset publish`, tolerant of one harmless race. Run by the Release
 * workflow through `bun run release`.
 *
 * With npm trusted publishing, a new version is staged for a few minutes
 * before npm lists it as published. If another commit lands on the default
 * branch in that window (say, a docs push right after merging the Version
 * Packages PR), the second Release run sees the version as unpublished, tries
 * again, and npm refuses with "Cannot publish over previously staged
 * version" (or "previously published versions"). That version is already on
 * its way, so this exits 0 for that case only, when the refused version is
 * the one in package.json. Every other failure still fails the run.
 */

export {};

const ROOT = new URL("..", import.meta.url).pathname;
const { name, version } = (await Bun.file(`${ROOT}package.json`).json()) as {
  name: string;
  version: string;
};

const child = Bun.spawn(["bunx", "changeset", "publish"], {
  cwd: ROOT,
  stdout: "pipe",
  stderr: "pipe",
});
let output = "";
async function relay(
  stream: ReadableStream<Uint8Array>,
  write: (s: string) => void
) {
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    const text = decoder.decode(chunk, { stream: true });
    output += text;
    write(text);
  }
}
await Promise.all([
  relay(child.stdout, (s) => process.stdout.write(s)),
  relay(child.stderr, (s) => process.stderr.write(s)),
]);
const code = await child.exited;
if (code === 0) process.exit(0);

const refused =
  /previously (?:staged version|published versions?):?\s*"?(\d+\.\d+\.\d+[^\s".]*)/i.exec(
    output
  );
if (refused && refused[1] === version) {
  console.log(
    `\n${name}@${version} is already published or staged on npm (a concurrent Release run got there first); nothing to do.`
  );
  process.exit(0);
}
process.exit(code);
