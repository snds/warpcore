import { createReadStream, createWriteStream } from "node:fs";
import { access, chmod, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createBrotliDecompress } from "node:zlib";
import { type Getting, getPublished } from "./npm-program";

/**
 * Grok Build, as its maker publishes it on npm under Apache-2.0. Always Warpcore's own copy, since what it's asked
 * changes between versions. It comes packed. New hashes: `npm view @xai-official/grok-<platform>@<version> dist.integrity`;
 * npm's own "latest" of those packages is an old one.
 */
const VERSION = "1.0.116";
const BUILDS: Record<string, string> = {
  "darwin-arm64": "isDYq1P4d5a2CV6TDopOmMgZgdidFuiaXBDl3FReqamtb+hvuYUK+y6JM0bjT0oscCOdtajUhh9fFXYSTXcUcA==",
  "darwin-x64": "dhLwzg3HOFYAHhjFL/9SuDGNCUifUOhQ0I9kCH7JC80b/53DAc/mbQg8HVr79724bgeFlG/eP01l6jkmi8oAPA==",
  "win32-x64": "qZn3wngNubyUaeZa1+y1Bn/c3xCMEG/d38bCvhcp7l8jJwOAWLyUTj99Jv7LPBZ5k594ptCpjluh+1y7+ZkaDw==",
  "win32-arm64": "tZsde1dUVOFYy/wUaXNUcXFbwgo+HEKLdizkupc4+OqDyIw7cuVxA1kv5yF7dadCFjQ0+lAvmG5V4HeoNyvIgw==",
  "linux-x64": "8paGAxVrCWlR55W7hWKl+uMabl7Bm2xYzYaXfhyF1+mP8voIyXHtFFA78tYCivpu78TBcPdb9H1Lr1BSCzFD2Q==",
  "linux-arm64": "8cCntNoZHX5oiHnFOH8KkylyhGpKen5xsvfCsL0p4LJ88nvGjZrs0QmtSCrTJCvqlXFOt+w2jUiFfv6Qlb1Z4g==",
};
const name = process.platform === "win32" ? "grok.exe" : "grok";

/** Warpcore's own copy, if it has one, unpacked whole. */
export async function ownGrok(folder: string): Promise<string | null> {
  const file = join(folder, VERSION, name);
  return access(file).then(
    () => file,
    () => null,
  );
}

/** Gets it, and gives back the file. */
export async function downloadGrok(folder: string, getting: Getting): Promise<string> {
  const id = `${process.platform}-${process.arch}`;
  const sha512 = BUILDS[id];
  if (!sha512) throw new Error("no Grok Build for this computer");
  const url = `https://registry.npmjs.org/@xai-official/grok-${id}/-/grok-${id}-${VERSION}.tgz`;
  const packed = `bin/${name}.br`;
  const at = await getPublished(folder, { name: "Grok Build", version: VERSION, url, sha512, dir: "package", files: [packed, "README.md", "THIRD_PARTY_NOTICES.md"] }, getting);
  const file = join(at, name);
  // Under another name until it's whole, so a half one is never started.
  await pipeline(createReadStream(join(at, packed)), createBrotliDecompress(), createWriteStream(`${file}.part`), { signal: getting.signal });
  await chmod(`${file}.part`, 0o755);
  await rename(`${file}.part`, file);
  await rm(join(at, "bin"), { recursive: true });
  return file;
}
