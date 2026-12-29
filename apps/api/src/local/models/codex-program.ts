import { access } from "node:fs/promises";
import { join } from "node:path";
import { type Getting, getPublished } from "./npm-program";

/**
 * OpenAI's Codex, as OpenAI publishes it on npm. One version, checked against the hash written here, so what runs is
 * what was read. A new version means new hashes: `npm view @openai/codex@<version>-<platform> dist.integrity`.
 */
const VERSION = "0.179.0";
const BUILDS: Record<string, { target: string; sha512: string }> = {
  "darwin-arm64": { target: "aarch64-apple-darwin", sha512: "JOzMa/uSwC1HH4qnyNtWF9Mr5cwjF1ZEyC+JlahIja13aBw8K1rEKdSJhYSUddG2aprUwlaIPHAtjs8QSQjnMg==" },
  "darwin-x64": { target: "x86_64-apple-darwin", sha512: "k0UcN5+YNcOD7MsRSP8mhhKRid82/rRrsIRgEmxRv2rm6pek7rOQVFe7uwWyCLpQPQt+H2xpKC+u1oYSHaNSkQ==" },
  "win32-x64": { target: "x86_64-pc-windows-msvc", sha512: "+5PWoSzczP4pq5IiBTSSyQme0kbpYBRYqKbpZ8lxkH3InEa93WlHhYEAJ/yWem1zE2/YboHeF4hgoSC8Aj+mdg==" },
  "linux-x64": { target: "x86_64-unknown-linux-musl", sha512: "4+3scHuHLyLkwveuIEifTvBeNJq+P66Y1S/e/b6DhJ07egobs0yjfLqDt4eLgrKHqGjjZOZGPC7D6ExlGWBMqA==" },
  "linux-arm64": { target: "aarch64-unknown-linux-musl", sha512: "lC8ru79BqsM45MgS5GD7oRYKucRp7KrKrSPkk9WMecOZPJ2M9HQc/RAHn7kujvevS5UDQG1d+eBAExAvL9jTzg==" },
};
const build = () => BUILDS[`${process.platform}-${process.arch}`];
/** Runs the scripts OpenAI's current models work through. Work in a repo needs it; a chat doesn't, nor does Windows, where Codex does no work yet. */
const HOST = process.platform === "win32" ? null : "codex-code-mode-host";
const name = process.platform === "win32" ? "codex.exe" : "codex";

/** Warpcore's own copy, if it has one. `whole`: only one that can also work in a repo, which copies from before 2026-12-26 can't. */
export async function ownCodex(folder: string, whole = false): Promise<string | null> {
  const file = join(folder, VERSION, name);
  return access(whole && HOST ? join(folder, VERSION, HOST) : file).then(
    () => file,
    () => null,
  );
}

/** Gets Warpcore's own copy, and gives back the file. Only what answers and works is taken out. */
export async function downloadCodex(folder: string, getting: Getting): Promise<string> {
  const it = build();
  if (!it) throw new Error("no Codex for this computer");
  const url = `https://registry.npmjs.org/@openai/codex/-/codex-${VERSION}-${process.platform}-${process.arch}.tgz`;
  const got = await getPublished(folder, { name: "Codex", version: VERSION, url, sha512: it.sha512, dir: `package/vendor/${it.target}/bin`, files: [name, ...(HOST ? [HOST] : [])] }, getting);
  return join(got, name);
}
