import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { readZip } from "./zip.js";

/**
 * Known malware on npm, from OSV's `MAL-` advisories. Kept on disk and checked locally, so a lookup never waits on
 * the network and works offline once fetched. Refreshed daily; too old, and tarballs are refused.
 */
export const OSV_NPM_EXPORT = "https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip";
const HOUR = 3_600_000;

/** From is inclusive. To is exclusive and through inclusive; with neither, every later version is affected. */
export type Interval = { from: string; to?: string; through?: string };
export type Flagged = { ids: string[]; versions: string[]; ranges: Interval[] };
export type IndexFile = { fetchedAt: string; source: string; packages: Record<string, Flagged> };
export type Check = { ok: true } | { ok: false; status: number; reason: string };

type Parsed = { core: number[]; pre: string[] };
function parse(version: string): Parsed | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version.trim());
  if (!match) return null;
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ? match[4].split(".") : [] };
}

/** Semver order. Null when either isn't a version. */
export function compareVersions(a: string, b: string): number | null {
  if (a === "0") a = "0.0.0-0";
  if (b === "0") b = "0.0.0-0";
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) {
    const d = (x.core[i] ?? 0) - (y.core[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (!x.pre.length || !y.pre.length) return x.pre.length ? -1 : y.pre.length ? 1 : 0;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) return Math.sign(Number(p) - Number(q));
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

export const isPrerelease = (version: string) => Boolean(parse(version)?.pre.length);

type OsvEvent = { introduced?: string; fixed?: string; last_affected?: string; limit?: string };
type OsvRecord = {
  id?: string;
  withdrawn?: string;
  affected?: { package?: { ecosystem?: string; name?: string }; versions?: string[]; ranges?: { type?: string; events?: OsvEvent[] }[] }[];
};

/** Adds one OSV record, if it's a live `MAL-` advisory, to the packages it names. */
export function addAdvisory(packages: Map<string, Flagged>, record: OsvRecord): void {
  if (!record.id?.startsWith("MAL-") || record.withdrawn) return;
  for (const affected of record.affected ?? []) {
    const name = affected.package?.name;
    if (affected.package?.ecosystem !== "npm" || !name) continue;
    const flagged = packages.get(name) ?? { ids: [], versions: [], ranges: [] };
    if (!flagged.ids.includes(record.id)) flagged.ids.push(record.id);
    for (const version of affected.versions ?? []) if (!flagged.versions.includes(version)) flagged.versions.push(version);
    for (const range of affected.ranges ?? []) {
      if (range.type !== "SEMVER" && range.type !== "ECOSYSTEM") continue;
      let open: Interval | null = null;
      for (const event of range.events ?? []) {
        if (event.introduced !== undefined) {
          if (open) flagged.ranges.push(open);
          open = { from: event.introduced };
        } else if (open && event.fixed !== undefined) {
          flagged.ranges.push({ ...open, to: event.fixed });
          open = null;
        } else if (open && event.last_affected !== undefined) {
          flagged.ranges.push({ ...open, through: event.last_affected });
          open = null;
        }
      }
      if (open) flagged.ranges.push(open);
    }
    packages.set(name, flagged);
  }
}

/** A version that can't be ordered counts as inside a range: unknown is refused. */
export function isFlagged(flagged: Flagged, version: string): boolean {
  if (flagged.versions.includes(version)) return true;
  return flagged.ranges.some((range) => {
    const from = compareVersions(version, range.from);
    if (from === null) return true;
    if (from < 0) return false;
    if (range.to !== undefined) return (compareVersions(version, range.to) ?? -1) < 0;
    if (range.through !== undefined) return (compareVersions(version, range.through) ?? 0) <= 0;
    return true;
  });
}

export type MalwareIndexOptions = {
  /** Where the index lives between runs. Without one, it's in memory only. */
  dir?: string;
  source?: string;
  /** Older than this, tarballs are refused. */
  maxAgeMs?: number;
  /** How old the index gets before a refresh is tried. Failed refreshes are retried hourly. */
  refreshAfterMs?: number;
  now?: () => number;
  log?: (line: { sandbox: string; event: string; detail?: string }) => void;
  /** Saves the export to a file. Tests only. */
  download?: (url: string, file: string) => Promise<void>;
};

async function download(url: string, file: string): Promise<void> {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) throw new Error(`${url} answered ${answer.status}`);
  await pipeline(Readable.fromWeb(answer.body as ReadableStream<Uint8Array>), createWriteStream(file));
}

export class MalwareIndex {
  private packages = new Map<string, Flagged>();
  private fetched: number | null = null;
  private refreshing: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly now: () => number;
  private readonly maxAgeMs: number;

  constructor(private readonly options: MalwareIndexOptions = {}) {
    this.now = options.now ?? Date.now;
    this.maxAgeMs = options.maxAgeMs ?? 36 * HOUR;
  }

  /** From records already in hand, as if just fetched. Tests and the self-test only. */
  static fromRecords(records: OsvRecord[], options: MalwareIndexOptions & { fetchedAt?: number } = {}): MalwareIndex {
    const index = new MalwareIndex(options);
    for (const record of records) addAdvisory(index.packages, record);
    index.fetched = options.fetchedAt ?? index.now();
    return index;
  }

  get fetchedAt(): number | null {
    return this.fetched;
  }

  get size(): number {
    return this.packages.size;
  }

  /** The advisory that flags this version, if any. Used even when the index is old: it only ever removes. */
  flag(name: string, version: string): string | null {
    const flagged = this.packages.get(name);
    return flagged && isFlagged(flagged, version) ? (flagged.ids[0] ?? "MAL") : null;
  }

  /** For a download: refused when flagged, and when the index is missing or too old to trust. */
  check(name: string, version: string): Check {
    if (this.fetched === null) return { ok: false, status: 503, reason: "malware list not fetched yet" };
    const age = this.now() - this.fetched;
    if (age > this.maxAgeMs) return { ok: false, status: 503, reason: `malware list out of date: ${Math.round(age / HOUR)} h old` };
    const id = this.flag(name, version);
    return id ? { ok: false, status: 403, reason: `known malware: ${id}` } : { ok: true };
  }

  /** Reads the saved index. False when there isn't one. */
  async load(): Promise<boolean> {
    if (!this.options.dir) return false;
    try {
      const file = JSON.parse(await readFile(join(this.options.dir, "malware.json"), "utf8")) as IndexFile;
      this.packages = new Map(Object.entries(file.packages));
      this.fetched = Date.parse(file.fetchedAt);
      return true;
    } catch {
      return false;
    }
  }

  /** Fetches the export and rebuilds the index. The old one stays in use until the new one is complete. */
  refresh(): Promise<void> {
    this.refreshing ??= this.rebuild().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async rebuild(): Promise<void> {
    const dir = this.options.dir;
    if (!dir) throw new Error("the malware list has nowhere to download to");
    await mkdir(dir, { recursive: true });
    const source = this.options.source ?? OSV_NPM_EXPORT;
    const zip = join(dir, "osv-npm.zip.part");
    const started = this.now();
    try {
      await (this.options.download ?? download)(source, zip);
      const packages = new Map<string, Flagged>();
      await readZip(
        zip,
        (name) => name.startsWith("MAL-") && name.endsWith(".json"),
        (_name, data) => addAdvisory(packages, JSON.parse(data.toString("utf8")) as OsvRecord),
      );
      if (!packages.size) throw new Error("the export held no malware advisories");
      const file: IndexFile = { fetchedAt: new Date(started).toISOString(), source, packages: Object.fromEntries(packages) };
      await writeFile(join(dir, "malware.json.part"), JSON.stringify(file));
      await rename(join(dir, "malware.json.part"), join(dir, "malware.json"));
      this.packages = packages;
      this.fetched = started;
      this.options.log?.({ sandbox: "manager", event: "malware list updated", detail: `${packages.size} packages, ${Math.round((this.now() - started) / 1000)} s` });
    } finally {
      await rm(zip, { force: true });
    }
  }

  /** Loads what's saved, then keeps it fresh. Failures are logged, never thrown: old data still refuses what it knows. */
  async start(): Promise<void> {
    await this.load();
    const refreshAfter = this.options.refreshAfterMs ?? 24 * HOUR;
    const tick = () => {
      if (this.fetched !== null && this.now() - this.fetched < refreshAfter) return;
      this.refresh().catch((error: unknown) => {
        this.options.log?.({ sandbox: "manager", event: "malware list update failed", detail: error instanceof Error ? error.message : String(error) });
      });
    };
    tick();
    this.timer = setInterval(tick, HOUR);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
