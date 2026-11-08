import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { type Server, createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { MalwareIndex, addAdvisory, compareVersions, isFlagged, type Flagged } from "./advisories.js";
import { type EgressLogLine, createEgress } from "./egress.js";
import { NpmPolicy, npmTarget } from "./npm-policy.js";
import { readZip } from "./zip.js";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-11-07T12:00:00Z");
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();

/** Fixture advisories, shaped like OSV's. */
const ADVISORIES = [
  { id: "MAL-2025-1", affected: [{ package: { ecosystem: "npm", name: "evil-pkg" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }] }] }] },
  { id: "MAL-2025-2", affected: [{ package: { ecosystem: "npm", name: "fixture" }, versions: ["0.9.0"] }] },
  { id: "MAL-2025-3", affected: [{ package: { ecosystem: "npm", name: "@scope/hijacked" }, ranges: [{ type: "SEMVER", events: [{ introduced: "2.1.0" }, { fixed: "2.1.2" }] }] }] },
  { id: "MAL-2025-4", withdrawn: "2025-02-01T00:00:00Z", affected: [{ package: { ecosystem: "npm", name: "cleared" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }] }] }] },
  { id: "GHSA-xxxx-yyyy-zzzz", affected: [{ package: { ecosystem: "npm", name: "vulnerable-not-malware" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }] }] }] },
  { id: "MAL-2025-5", affected: [{ package: { ecosystem: "PyPI", name: "python-only" }, ranges: [{ type: "ECOSYSTEM", events: [{ introduced: "0" }] }] }] },
];

const fixturePackument = (base = "https://registry.example/") => ({
  name: "fixture",
  "dist-tags": { latest: "1.1.0", next: "2.0.0-beta.2" },
  versions: Object.fromEntries(["0.9.0", "1.0.0", "1.1.0", "2.0.0-beta.1", "2.0.0-beta.2"].map((v) => [v, { version: v, dist: { tarball: `${base}fixture/-/fixture-${v}.tgz` } }])),
  time: { created: ago(50_000), modified: ago(1), "0.9.0": ago(40_000), "1.0.0": ago(30_000), "1.1.0": ago(2), "2.0.0-beta.1": ago(100), "2.0.0-beta.2": ago(47) },
});

/** A zip, written the way OSV's export is: deflated entries, optionally with Zip64 end records. */
function zip(entries: [string, string][], zip64 = false): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const fileName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    parts.push(local, fileName, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(fileName.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, fileName);
    offset += 30 + fileName.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  if (!zip64) {
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, directory, end]);
  }
  const record = Buffer.alloc(56);
  record.writeUInt32LE(0x06064b50, 0);
  record.writeBigUInt64LE(44n, 4);
  record.writeBigUInt64LE(BigInt(entries.length), 24);
  record.writeBigUInt64LE(BigInt(entries.length), 32);
  record.writeBigUInt64LE(BigInt(directory.length), 40);
  record.writeBigUInt64LE(BigInt(offset), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(offset + directory.length), 8);
  locator.writeUInt32LE(1, 16);
  end.writeUInt16LE(0xffff, 8);
  end.writeUInt16LE(0xffff, 10);
  end.writeUInt32LE(0xffffffff, 12);
  end.writeUInt32LE(0xffffffff, 16);
  return Buffer.concat([...parts, directory, record, locator, end]);
}

describe("versions", () => {
  it("order as semver does", () => {
    expect(compareVersions("1.2.3", "1.10.0")).toBe(-1);
    expect(compareVersions("1.0.0-beta.2", "1.0.0-beta.10")).toBe(-1);
    expect(compareVersions("1.0.0-rc.1", "1.0.0")).toBe(-1);
    expect(compareVersions("1.0.0-alpha", "1.0.0-1")).toBe(1);
    expect(compareVersions("0", "0.0.0-0")).toBe(0);
    expect(compareVersions("nope", "1.0.0")).toBeNull();
  });
});

describe("malware advisories", () => {
  const packages = new Map<string, Flagged>();
  for (const record of ADVISORIES) addAdvisory(packages, record);

  it("keep only live MAL- entries for npm", () => {
    expect([...packages.keys()].sort()).toEqual(["@scope/hijacked", "evil-pkg", "fixture"]);
  });

  it("match every version, listed versions, or a range", () => {
    const get = (name: string) => packages.get(name) as Flagged;
    expect(isFlagged(get("evil-pkg"), "0.0.1")).toBe(true);
    expect(isFlagged(get("evil-pkg"), "99.0.0-beta")).toBe(true);
    expect(isFlagged(get("fixture"), "0.9.0")).toBe(true);
    expect(isFlagged(get("fixture"), "1.0.0")).toBe(false);
    expect(isFlagged(get("@scope/hijacked"), "2.1.0")).toBe(true);
    expect(isFlagged(get("@scope/hijacked"), "2.1.1")).toBe(true);
    expect(isFlagged(get("@scope/hijacked"), "2.1.2")).toBe(false);
    expect(isFlagged(get("@scope/hijacked"), "2.0.9")).toBe(false);
  });

  it("refuse downloads when missing or out of date, and name the advisory", () => {
    expect(new MalwareIndex().check("left-pad", "1.3.0")).toMatchObject({ ok: false, status: 503, reason: "malware list not fetched yet" });
    let now = NOW;
    const index = MalwareIndex.fromRecords(ADVISORIES, { now: () => now, fetchedAt: NOW });
    expect(index.check("evil-pkg", "1.0.0")).toEqual({ ok: false, status: 403, reason: "known malware: MAL-2025-1" });
    expect(index.check("left-pad", "1.3.0")).toEqual({ ok: true });
    now = NOW + 35 * HOUR;
    expect(index.check("left-pad", "1.3.0")).toEqual({ ok: true });
    now = NOW + 37 * HOUR;
    expect(index.check("left-pad", "1.3.0")).toEqual({ ok: false, status: 503, reason: "malware list out of date: 37 h old" });
    // Old data still flags what it knows.
    expect(index.flag("evil-pkg", "1.0.0")).toBe("MAL-2025-1");
  });
});

describe("the malware index on disk", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  for (const zip64 of [false, true]) {
    it(`builds from OSV's export${zip64 ? " (Zip64)" : ""}, saves it, and loads it offline`, async () => {
      const dir = await mkdtemp(join(tmpdir(), "wc-osv-"));
      dirs.push(dir);
      const archive = zip([...ADVISORIES.map((a) => [`${a.id}.json`, JSON.stringify(a)] as [string, string]), ["GHSA-unrelated.json", "not even json"]], zip64);
      const lines: unknown[] = [];
      const index = new MalwareIndex({ dir, now: () => NOW, download: (_url, file) => writeFile(file, archive), log: (line) => lines.push(line) });
      await index.refresh();
      expect(index.size).toBe(3);
      expect(index.check("fixture", "0.9.0")).toMatchObject({ status: 403 });
      expect(await readdir(dir)).toEqual(["malware.json"]);
      expect(lines).toEqual([expect.objectContaining({ event: "malware list updated" })]);

      const offline = new MalwareIndex({ dir, now: () => NOW, download: () => Promise.reject(new Error("offline")) });
      expect(await offline.load()).toBe(true);
      expect(offline.check("evil-pkg", "3.0.0")).toMatchObject({ status: 403, reason: "known malware: MAL-2025-1" });
      expect(offline.fetchedAt).toBe(NOW);
    });
  }

  it("keeps the old list when a refresh fails", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wc-osv-"));
    dirs.push(dir);
    const index = new MalwareIndex({ dir, now: () => NOW, download: (_url, file) => writeFile(file, zip(ADVISORIES.map((a) => [`${a.id}.json`, JSON.stringify(a)]))) });
    await index.refresh();
    const broken = new MalwareIndex({ dir, now: () => NOW, download: (_url, file) => writeFile(file, "not a zip") });
    await broken.load();
    await expect(broken.refresh()).rejects.toThrow("not a zip");
    expect(broken.check("evil-pkg", "1.0.0")).toMatchObject({ status: 403 });
    expect(await readdir(dir)).toEqual(["malware.json"]);
  });

  it("reads only the entries asked for", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wc-zip-"));
    dirs.push(dir);
    await writeFile(join(dir, "a.zip"), zip([["MAL-1.json", "a"], ["GHSA-1.json", "b"], ["MAL-2.json", "c"]]));
    const seen: string[] = [];
    expect(await readZip(join(dir, "a.zip"), (name) => name.startsWith("MAL-"), (name, data) => seen.push(`${name}=${data}`))).toBe(2);
    expect(seen).toEqual(["MAL-1.json=a", "MAL-2.json=c"]);
  });
});

describe("npm paths", () => {
  it("name a package, a tarball, or something else", () => {
    expect(npmTarget("/express")).toEqual({ kind: "packument", name: "express" });
    expect(npmTarget("/@types%2fnode")).toEqual({ kind: "packument", name: "@types/node" });
    expect(npmTarget("/@types/node")).toEqual({ kind: "packument", name: "@types/node" });
    expect(npmTarget("/express/-/express-5.0.0.tgz")).toEqual({ kind: "tarball", name: "express", version: "5.0.0" });
    expect(npmTarget("/@types/node/-/node-22.1.0-rc.1.tgz")).toEqual({ kind: "tarball", name: "@types/node", version: "22.1.0-rc.1" });
    expect(npmTarget("/@types%2fnode/-/node-22.1.0.tgz")).toEqual({ kind: "tarball", name: "@types/node", version: "22.1.0" });
    expect(npmTarget("/express/5.0.0")).toEqual({ kind: "other" });
    expect(npmTarget("/express/latest")).toEqual({ kind: "other" });
    expect(npmTarget("/express/-/other-5.0.0.tgz")).toEqual({ kind: "other" });
    expect(npmTarget("/%E0%A4%A")).toEqual({ kind: "other" });
  });
});

describe("the npm policy", () => {
  const malware = MalwareIndex.fromRecords(ADVISORIES, { now: () => NOW, fetchedAt: NOW });

  it("hides malware and versions under 48 hours old, and moves tags off them", () => {
    const doc = fixturePackument();
    const removed = new NpmPolicy({ malware, now: () => NOW }).filter("fixture", doc);
    expect(removed).toEqual(["0.9.0 MAL-2025-2", "1.1.0 new", "2.0.0-beta.2 new"]);
    expect(Object.keys(doc.versions)).toEqual(["1.0.0", "2.0.0-beta.1"]);
    expect(doc["dist-tags"]).toEqual({ latest: "1.0.0" });
    expect(Object.keys(doc.time)).not.toContain("1.1.0");
  });

  it("has a configurable window", () => {
    const doc = fixturePackument();
    expect(new NpmPolicy({ malware, now: () => NOW, minReleaseAgeMs: HOUR }).filter("fixture", doc)).toEqual(["0.9.0 MAL-2025-2"]);
    expect(doc["dist-tags"].latest).toBe("1.1.0");
  });

  it("holds back a version with no publish time", () => {
    const doc = { versions: { "1.0.0": {} }, "dist-tags": { latest: "1.0.0" } };
    expect(new NpmPolicy({ malware, now: () => NOW }).filter("x", doc)).toEqual(["1.0.0 new"]);
    expect(doc["dist-tags"]).toEqual({});
  });
});

describe("the npm mirror, with the policy", () => {
  const servers: Server[] = [];
  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });
  const listen = (server: Server) =>
    new Promise<number>((resolve) => {
      servers.push(server);
      server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
    });
  const call = (port: number, path: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve, reject) => {
      const outgoing = request({ port, host: "127.0.0.1", method: "GET", path, headers }, (answer) => {
        let text = "";
        answer.on("data", (chunk) => (text += chunk));
        answer.on("end", () => resolve({ status: answer.statusCode ?? 0, body: text, headers: answer.headers }));
      });
      outgoing.on("error", reject);
      outgoing.end();
    });

  /** A registry holding the fixture package, which records what was asked of it. */
  async function setup(options: { indexAgeHours?: number } = {}) {
    const asked: { url: string; accept: unknown; etag: unknown }[] = [];
    let base = "";
    const upstream = await listen(
      createServer((incoming, outgoing) => {
        asked.push({ url: incoming.url ?? "", accept: incoming.headers.accept, etag: incoming.headers["if-none-match"] });
        if (incoming.url === "/fixture") {
          const body = JSON.stringify(fixturePackument(base));
          return outgoing.writeHead(200, { "content-type": "application/json", etag: '"e1"' }).end(body);
        }
        if (incoming.url?.startsWith("/fixture/-/")) return outgoing.writeHead(200, { "content-type": "application/octet-stream" }).end("tarball");
        outgoing.writeHead(404, { "content-type": "application/json" }).end("{}");
      }),
    );
    base = `http://127.0.0.1:${upstream}/`;
    const lines: EgressLogLine[] = [];
    const index = MalwareIndex.fromRecords(ADVISORIES, { now: () => NOW, fetchedAt: NOW - (options.indexAgeHours ?? 1) * HOUR });
    const policy = new NpmPolicy({ malware: index, now: () => NOW });
    const port = await listen(
      createEgress({ route: "npm", sandbox: "s1", upstream: base, links: { from: base, to: "http://10.0.2.100:4873/" }, policy, log: (line) => lines.push(line) }),
    );
    return { port, asked, lines };
  }

  it("serves metadata without the held-back versions, fetched whole and uncached, and logs what it held", async () => {
    const { port, asked, lines } = await setup();
    const answer = await call(port, "/fixture", { accept: "application/vnd.npm.install-v1+json", "if-none-match": '"old"' });
    expect(answer.status).toBe(200);
    const doc = JSON.parse(answer.body) as ReturnType<typeof fixturePackument>;
    expect(Object.keys(doc.versions)).toEqual(["1.0.0", "2.0.0-beta.1"]);
    expect(doc["dist-tags"].latest).toBe("1.0.0");
    expect(answer.body).toContain("http://10.0.2.100:4873/fixture/-/fixture-1.0.0.tgz");
    expect(answer.headers.etag).toBeUndefined();
    expect(asked[0]).toEqual({ url: "/fixture", accept: "application/json", etag: undefined });
    expect(lines[0]).toMatchObject({ path: "/fixture", status: 200, withheld: ["0.9.0 MAL-2025-2", "1.1.0 new", "2.0.0-beta.2 new"] });
  });

  it("refuses a malware tarball without reaching the registry, and logs it", async () => {
    const { port, asked, lines } = await setup();
    const answer = await call(port, "/fixture/-/fixture-0.9.0.tgz");
    expect(answer).toMatchObject({ status: 403, body: "known malware: MAL-2025-2\n" });
    expect(asked).toEqual([]);
    expect(lines).toEqual([{ sandbox: "s1", route: "npm", method: "GET", path: "/fixture/-/fixture-0.9.0.tgz", status: 403, bytes: 0, refused: "known malware: MAL-2025-2" }]);
  });

  it("refuses a tarball published under 48 hours ago, looking up its date when it hasn't seen it", async () => {
    const { port, asked, lines } = await setup();
    const answer = await call(port, "/fixture/-/fixture-1.1.0.tgz");
    expect(answer).toMatchObject({ status: 403, body: "published under 48 h ago\n" });
    expect(asked.map((a) => a.url)).toEqual(["/fixture"]);
    expect(lines[0]).toMatchObject({ status: 403, refused: "published under 48 h ago" });
  });

  it("lets an older tarball through, reusing the dates its metadata gave", async () => {
    const { port, asked } = await setup();
    await call(port, "/fixture");
    const answer = await call(port, "/fixture/-/fixture-1.0.0.tgz");
    expect(answer).toMatchObject({ status: 200, body: "tarball" });
    expect(asked.map((a) => a.url)).toEqual(["/fixture", "/fixture/-/fixture-1.0.0.tgz"]);
  });

  it("fails closed for tarballs when the malware list is over 36 hours old", async () => {
    const { port, asked, lines } = await setup({ indexAgeHours: 40 });
    const answer = await call(port, "/fixture/-/fixture-1.0.0.tgz");
    expect(answer).toMatchObject({ status: 503, body: "malware list out of date: 40 h old\n" });
    expect(asked).toEqual([]);
    expect(lines[0]).toMatchObject({ refused: "malware list out of date: 40 h old" });
  });

  it("refuses single-version documents, which carry no publish date, and unknown packages' tarballs", async () => {
    const { port } = await setup();
    expect((await call(port, "/fixture/1.1.0")).status).toBe(403);
    expect((await call(port, "/fixture/latest")).status).toBe(403);
    expect(await call(port, "/missing/-/missing-1.0.0.tgz")).toMatchObject({ status: 404, body: "no such package\n" });
    expect((await call(port, "/missing")).status).toBe(404);
  });
});
