import { type Check, type MalwareIndex, compareVersions, isPrerelease } from "./advisories.js";

/**
 * What the npm mirror lets through. Known malware is refused, and so is anything published too recently for
 * anyone to have noticed it's malware: most hijacked releases are caught within a day or two.
 */
export type NpmTarget = { kind: "packument"; name: string } | { kind: "tarball"; name: string; version: string } | { kind: "other" };

const NAME = /^(?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/i;

export function npmTarget(path: string): NpmTarget {
  const segments = path.slice(1).split("/");
  let name: string;
  let rest: string[];
  try {
    const first = decodeURIComponent(segments[0] ?? "");
    if (first.includes("/")) {
      name = first;
      rest = segments.slice(1);
    } else if (first.startsWith("@")) {
      name = `${first}/${decodeURIComponent(segments[1] ?? "")}`;
      rest = segments.slice(2);
    } else {
      name = first;
      rest = segments.slice(1);
    }
  } catch {
    return { kind: "other" };
  }
  if (!NAME.test(name)) return { kind: "other" };
  if (rest.length === 0) return { kind: "packument", name };
  const base = name.slice(name.lastIndexOf("/") + 1);
  const file = rest[1] ?? "";
  if (rest.length === 2 && rest[0] === "-" && file.startsWith(`${base}-`) && file.endsWith(".tgz")) {
    const version = file.slice(base.length + 1, -".tgz".length);
    if (version) return { kind: "tarball", name, version };
  }
  return { kind: "other" };
}

type Packument = { versions?: Record<string, unknown>; time?: Record<string, string>; "dist-tags"?: Record<string, string> };
export type Times = Record<string, string>;

export type NpmPolicyOptions = {
  malware: MalwareIndex;
  /** Versions younger than this are held back. 48 hours unless set. */
  minReleaseAgeMs?: number;
  now?: () => number;
};

const CACHE_SIZE = 2000;
const CACHE_MS = 10 * 60_000;

export class NpmPolicy {
  readonly minReleaseAgeMs: number;
  private readonly now: () => number;
  /** Publish times seen in metadata, so a tarball right after its metadata needs no second fetch. */
  private readonly times = new Map<string, { times: Times; at: number }>();

  constructor(private readonly options: NpmPolicyOptions) {
    this.minReleaseAgeMs = options.minReleaseAgeMs ?? 48 * 3_600_000;
    this.now = options.now ?? Date.now;
  }

  private tooNew(published: string | undefined): boolean {
    const at = published ? Date.parse(published) : Number.NaN;
    // No publish time means no way to know its age, so it waits.
    return Number.isNaN(at) || this.now() - at < this.minReleaseAgeMs;
  }

  /**
   * Removes versions that are too new or known malware, so resolvers pick older ones, and moves dist-tags off
   * them. Mutates the document. Returns what it removed, for the log.
   */
  filter(name: string, doc: Packument): string[] {
    const versions = doc.versions ?? {};
    const times = doc.time ?? {};
    this.remember(name, times);
    const removed: string[] = [];
    for (const version of Object.keys(versions)) {
      const flag = this.options.malware.flag(name, version);
      if (flag || this.tooNew(times[version])) {
        removed.push(`${version} ${flag ?? "new"}`);
        delete versions[version];
        delete times[version];
      }
    }
    if (!removed.length) return removed;
    const tags = doc["dist-tags"] ?? {};
    const left = Object.keys(versions);
    for (const [tag, version] of Object.entries(tags)) {
      if (version in versions) continue;
      const below = left.filter((v) => (compareVersions(v, version) ?? 1) < 0).sort((a, b) => compareVersions(b, a) ?? 0);
      const replacement = tag === "latest" ? (below.find((v) => !isPrerelease(v)) ?? below[0]) : undefined;
      if (replacement) tags[tag] = replacement;
      else delete tags[tag];
    }
    return removed;
  }

  remember(name: string, times: Times): void {
    this.times.delete(name);
    this.times.set(name, { times: { ...times }, at: this.now() });
    if (this.times.size > CACHE_SIZE) this.times.delete(this.times.keys().next().value as string);
  }

  /** Whether a tarball may download. `lookup` fetches the package's publish times when they aren't cached. */
  async tarball(name: string, version: string, lookup: (name: string) => Promise<Times | null>): Promise<Check> {
    const malware = this.options.malware.check(name, version);
    if (!malware.ok) return malware;
    let cached = this.times.get(name);
    if (!cached || this.now() - cached.at > CACHE_MS || !(version in cached.times)) {
      let times: Times | null;
      try {
        times = await lookup(name);
      } catch {
        return { ok: false, status: 502, reason: "couldn't check its publish date" };
      }
      if (!times) return { ok: false, status: 404, reason: "no such package" };
      this.remember(name, times);
      cached = this.times.get(name);
    }
    if (this.tooNew(cached?.times[version])) return { ok: false, status: 403, reason: `published under ${Math.round(this.minReleaseAgeMs / 3_600_000)} h ago` };
    return { ok: true };
  }
}
