import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

/** One version of a vendor's program, as the vendor publishes it on npm, checked against the hash written here. */
export type Published = {
  name: string;
  version: string;
  url: string;
  sha512: string;
  /** Where in the package its files are. */
  dir: string;
  /** Only these are taken out. */
  files: string[];
};
export type Getting = { fetchFn: typeof fetch; signal: AbortSignal; onProgress: (part: number) => void };

/**
 * Downloads it into `folder`, says how far it is (0 to 1), and gives back the folder with its files. An older copy
 * stays until this one is whole, so chats go on meanwhile.
 */
export async function getPublished(folder: string, it: Published, { fetchFn, signal, onProgress }: Getting): Promise<string> {
  const packed = join(folder, "download.tgz");
  await mkdir(folder, { recursive: true });
  await rm(join(folder, "package"), { recursive: true, force: true });
  const response = await fetchFn(it.url, { signal, redirect: "error" });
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
  await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), count, createWriteStream(packed), { signal });
  if (hash.digest("base64") !== it.sha512) {
    await rm(packed, { force: true });
    throw new Error(`the download isn't the published ${it.name}`);
  }
  // Names without a folder in front: some versions of tar read `C:` as another computer.
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  await new Promise<void>((resolve, reject) => execFile(tar, ["-xzf", "download.tgz", ...it.files.map((file) => `${it.dir}/${file}`)], { cwd: folder, windowsHide: true, signal }, (err) => (err ? reject(err) : resolve())));
  await Promise.all((await readdir(folder)).filter((had) => had !== "download.tgz" && had !== "package").map((had) => rm(join(folder, had), { recursive: true, force: true })));
  await rename(join(folder, ...it.dir.split("/")), join(folder, it.version));
  await Promise.all([rm(packed), rm(join(folder, "package"), { recursive: true, force: true })]);
  return join(folder, it.version);
}
