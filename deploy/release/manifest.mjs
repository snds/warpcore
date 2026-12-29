// Writes latest.json for the warpcore-main pre-release (D12). CI runs it after the images are pushed
// and before `:main` moves, so the manifest never names an image the registry doesn't have.
//
//   node deploy/release/manifest.mjs --version 0.1.0-main.20261108093000 --commit <sha> \
//     --image web=ghcr.io/snds/warpcore-web@sha256:… --image api=… --image sandbox=… \
//     [--previous published.json] [--changed changed.txt] --out latest.json
//
// Exits 0 with the manifest written, 3 when this exact build is already published (a rerun), and
// 4 when the published build is newer (a late run): neither of those publishes anything.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const IMAGES = ["web", "api", "sandbox"];

/**
 * What a server must take from its checkout by hand, because no image carries it: the compose files and
 * templates (the containers' own settings), the gateway stack, and the apps the gateway runs from `src/`
 * (D12). The backup scripts and the service app's config are in its image (warpcore-server), and the
 * artifact host is published, so those don't count; nor do docs and CI-only files.
 */
export function needsHands(path) {
  if (/^apps\/(provider-admin|ollama-repair)\//.test(path)) return true;
  if (!path.startsWith("deploy/")) return false;
  if (path === "deploy/Dockerfile" || path === "deploy/nginx.conf") return false;
  if (path.startsWith("deploy/release/") || path.startsWith("deploy/host/") || path.startsWith("deploy/archive/") || path.endsWith(".md")) return false;
  if (path.startsWith("deploy/server/") || path.startsWith("deploy/backup/")) return false;
  return true;
}

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** Semver order, as the API reads it: numeric pre-release fields compare as numbers; a release follows its pre-releases. */
export function compareVersions(a, b) {
  const x = VERSION.exec(a);
  const y = VERSION.exec(b);
  if (!x || !y) throw new Error(`not a version: ${!x ? a : b}`);
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) < Number(y[i]) ? -1 : 1;
  if (!x[4] || !y[4]) return x[4] === y[4] ? 0 : x[4] ? -1 : 1;
  const p = x[4].split(".");
  const q = y[4].split(".");
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const m = /^\d+$/.test(p[i]);
    const n = /^\d+$/.test(q[i]);
    if (m && n && Number(p[i]) !== Number(q[i])) return Number(p[i]) < Number(q[i]) ? -1 : 1;
    if (m !== n) return m ? -1 : 1;
    if (!m && p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

/**
 * The manifest, or why there's none. `changed` is the files changed since the previous build, or null
 * when they can't be known (the first build, or a commit no longer in the history): then it's by hand.
 */
export function buildManifest({ version, commit, pubDate, images, previous, changed }) {
  if (!VERSION.test(version) || !/-main\.\d{14}$/.test(version)) throw new Error(`${version} isn't x.y.z-main.<UTC time>`);
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`${commit} isn't a commit`);
  for (const name of IMAGES) {
    const ref = images[name];
    if (!ref || !/^ghcr\.io\/[a-z0-9-]+\/warpcore-[a-z]+@sha256:[0-9a-f]{64}$/.test(ref)) throw new Error(`no digest for ${name}`);
  }
  if (previous) {
    const order = compareVersions(previous.version, version);
    if (order === 0 && previous.commit === commit) return { skip: "already", reason: `${version} is already published` };
    if (order >= 0) return { skip: "older", reason: `${previous.version} is published, and ${version} isn't newer` };
  }
  const byHand = changed === null || changed.some(needsHands);
  return {
    manifest: {
      app: "warpcore",
      version,
      commit,
      pubDate,
      // This build's by-hand change, and the newest build that had one: a server older than that pulls first.
      byHand,
      byHandAt: byHand ? version : (previous?.byHandAt ?? null),
      images: Object.fromEntries(
        IMAGES.map((name) => {
          const [repository, digest] = images[name].split("@");
          return [name, { repository, digest }];
        }),
      ),
    },
  };
}

function args(argv) {
  const out = { image: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, "");
    if (key === "image") out.image.push(argv[i + 1]);
    else out[key] = argv[i + 1];
  }
  return out;
}

function main() {
  const a = args(process.argv.slice(2));
  const images = Object.fromEntries(a.image.map((pair) => pair.split(/=(.*)/s).slice(0, 2)));
  const previous = a.previous ? JSON.parse(readFileSync(a.previous, "utf8")) : null;
  const changed = a.changed ? readFileSync(a.changed, "utf8").split("\n").filter(Boolean) : null;
  const pubDate = a["pub-date"] ?? new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const result = buildManifest({ version: a.version, commit: a.commit, pubDate, images, previous, changed });
  if (result.skip) {
    console.error(result.reason);
    process.exit(result.skip === "already" ? 3 : 4);
  }
  writeFileSync(a.out, `${JSON.stringify(result.manifest, null, 2)}\n`);
  console.log(JSON.stringify(result.manifest, null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
