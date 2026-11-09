/**
 * D12: snds/app-updates' update rules (`src/lib.rs`), for a server written in TypeScript. The same
 * channels, version order, hosts and redirect checks; no signature, because the restart helper checks
 * each image's digest instead.
 */
import { z } from "zod";

/** The hosts a GitHub release download comes from. Every redirect is checked against the same list. */
export const GITHUB_HOSTS = ["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com", "github-releases.githubusercontent.com"];

/** How often a running server checks, with the automatic check on. */
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** How long a check may take before it counts as failed. A manifest is small. */
export const CHECK_TIMEOUT_MS = 30_000;

export type Channel = "main" | "stable";

export type Feed = {
  /** The "main" channel's manifest and its page (every build of `main`). */
  mainEndpoint: string;
  mainPage: string;
  /** Tagged releases, once they're built. */
  stableEndpoint: string | null;
  stablePage: string | null;
  hosts: string[];
};

/** Public: a manifest names versions, a commit and image digests, nothing else. */
export const WARPCORE_FEED: Feed = {
  mainEndpoint: "https://github.com/snds/releases/releases/download/warpcore-main/latest.json",
  mainPage: "https://github.com/snds/releases/releases/tag/warpcore-main",
  stableEndpoint: null,
  stablePage: null,
  hosts: GITHUB_HOSTS,
};

type Version = { major: number; minor: number; patch: number; pre: string[] };

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseVersion(text: string): Version | null {
  const m = VERSION.exec(text.trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ? m[4].split(".") : [] };
}

/** The channel a build follows, from its own version: `x.y.z-main.<time>` follows main, a plain version stable. */
export function channelOf(version: Version): Channel {
  const pre = version.pre.join(".");
  return pre === "main" || pre.startsWith("main.") ? "main" : "stable";
}

function compare(a: Version, b: Version): number {
  for (const k of ["major", "minor", "patch"] as const) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
  // A release sorts after its own pre-releases.
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      // Numeric fields compare as numbers, however long: `main.20261107093000` < `main.20261107120000`.
      const d = BigInt(x) - BigInt(y);
      if (d !== 0n) return d < 0n ? -1 : 1;
    } else if (xn !== yn) return xn ? -1 : 1;
    else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Only a strictly higher version is an update. The same, an older or a garbled one never is. */
export function isNewer(current: string, offered: string): boolean {
  const a = parseVersion(current);
  const b = parseVersion(offered);
  return !!a && !!b && compare(a, b) < 0;
}

/** Whether `url` is somewhere an update may come from: `https` on one of `hosts`, default port, no user name. */
export function allowed(url: string, hosts: string[]): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "the update address isn't a web address";
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.username || parsed.password) return "the update address carries a user name";
  if (!hosts.some((h) => h.toLowerCase() === host)) return `updates don't come from ${host}`;
  if (parsed.protocol !== "https:") return "updates come only over https";
  if (parsed.port) return `updates from ${host} use its usual port`;
  return null;
}

/** latest.json, as CI writes it (deploy/release/manifest.mjs). */
export const Manifest = z.object({
  version: z.string().refine((v) => parseVersion(v) !== null, "not a version"),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  byHand: z.boolean(),
  byHandAt: z.string().nullable().optional(),
  images: z.record(z.string(), z.object({ repository: z.string(), digest: z.string().regex(/^sha256:[0-9a-f]{64}$/) })),
});
export type Manifest = z.infer<typeof Manifest>;

export class CheckFailed extends Error {}

const MAX_HOPS = 5;
const MAX_BYTES = 256 * 1024;

/**
 * Reads the manifest, following redirects one at a time so each is checked against the hosts. Sends no
 * cookies, no credentials and nothing about this server.
 */
export async function fetchManifest(url: string, hosts: string[], fetchFn: typeof fetch = fetch, timeoutMs = CHECK_TIMEOUT_MS): Promise<Manifest> {
  const signal = AbortSignal.timeout(timeoutMs);
  let at = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const refused = allowed(at, hosts);
    if (refused) throw new CheckFailed(`Couldn't check: ${refused}.`);
    let response: Response;
    try {
      response = await fetchFn(at, { redirect: "manual", credentials: "omit", headers: { accept: "application/json, application/octet-stream" }, signal });
    } catch {
      throw new CheckFailed("Couldn't reach GitHub.");
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      if (!next) throw new CheckFailed("Couldn't check: GitHub sent nowhere to go.");
      at = new URL(next, at).href;
      continue;
    }
    if (response.status === 404) throw new CheckFailed("Nothing is published yet.");
    if (!response.ok) throw new CheckFailed(`Couldn't check: GitHub answered ${response.status}.`);
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new CheckFailed("Couldn't check: the update list is too big.");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    const manifest = Manifest.safeParse(body);
    if (!manifest.success) throw new CheckFailed("Couldn't check: the update list isn't valid.");
    return manifest.data;
  }
  throw new CheckFailed("Couldn't check: too many redirects.");
}
