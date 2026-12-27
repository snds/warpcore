import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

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

/**
 * Downloads it into `folder`, says how far it is (0 to 1), and gives back the file. Only what answers
 * and works is taken out. An older copy stays until this one is whole, so chats go on meanwhile.
 */
export async function downloadCodex(folder: string, { fetchFn, signal, onProgress }: { fetchFn: typeof fetch; signal: AbortSignal; onProgress: (part: number) => void }): Promise<string> {
  const it = build();
  if (!it) throw new Error("no Codex for this computer");
  await mkdir(folder, { recursive: true });
  await rm(join(folder, "package"), { recursive: true, force: true });
  const id = `${process.platform}-${process.arch}`;
  const response = await fetchFn(`https://registry.npmjs.org/@openai/codex/-/codex-${VERSION}-${id}.tgz`, { signal, redirect: "error" });
  if (!response.ok || !response.body) throw new Error(`the download answered ${response.status}`);
  const size = Number(response.headers.get("content-length")) || 0;
  const hash = createHash("sha512");
  let got = 0;
  const count = new Transform({
    transform(chunk: Buffer, _, done) {
      hash.update(chunk);
      got += chunk.length;
      if (size) onProgress(Math.min(got / size, 1));
      done(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), count, createWriteStream(join(folder, "codex.tgz")), { signal });
  if (hash.digest("base64") !== it.sha512) {
    await rm(join(folder, "codex.tgz"), { force: true });
    throw new Error("the download isn't the published Codex");
  }
  // Names without a folder in front: some versions of tar read `C:` as another computer.
  const inside = [name, ...(HOST ? [HOST] : [])].map((file) => `package/vendor/${it.target}/bin/${file}`);
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  await new Promise<void>((resolve, reject) => execFile(tar, ["-xzf", "codex.tgz", ...inside], { cwd: folder, windowsHide: true, signal }, (err) => (err ? reject(err) : resolve())));
  await Promise.all((await readdir(folder)).filter((had) => had !== "codex.tgz" && had !== "package").map((had) => rm(join(folder, had), { recursive: true, force: true })));
  await rename(join(folder, "package", "vendor", it.target, "bin"), join(folder, VERSION));
  await Promise.all([rm(join(folder, "codex.tgz")), rm(join(folder, "package"), { recursive: true })]);
  return join(folder, VERSION, name);
}
