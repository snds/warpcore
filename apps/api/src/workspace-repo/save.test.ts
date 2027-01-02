import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { crc32, gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SourcesEngine } from "../skill-sources/engine";
import { createSealer } from "../sources/seal";
import { gitHubJob, JobFailed, type SaveJob, type SaveRequest, type SaveResult } from "./job";
import { createWorkspaceRepo, type RepoMemory } from "./repo";

const TOKEN = "github_pat_example0000000000";
const sealer = createSealer(randomBytes(32).toString("base64"));
type Part = { id: string; on?: boolean; commit?: string };
const list = (...parts: Part[]) =>
  `${JSON.stringify({ version: 3, sources: parts.map(({ id }) => ({ id, kind: "git-repo" })), stack: [...parts.map(({ id }) => [id]), ["workspace"]], entries: parts.map(({ id, commit = "1" }) => ({ item: { source: id, path: `skills/${id}` }, kind: "skill", commit, hash: `h${commit}`, copy_hash: `c${commit}`, mode: "copy", path: `03-skills/${id}` })), integrations: parts.map(({ id, on = true }) => ({ id, on })) }, null, 2)}\n`;
const idsIn = (lock: string) => (JSON.parse(lock) as { integrations: { id: string; on: boolean }[] }).integrations;

describe("saving a change through the workspace's own job", () => {
  let root: string;
  let errors: ReturnType<typeof vi.spyOn>;
  const path = (...at: string[]) => join(root, ...at);
  const git = (at: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Ana", "-c", "user.email=ana@example.com", ...args], { cwd: path(at), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const put = (file: string, text: string) => {
    mkdirSync(dirname(path(file)), { recursive: true });
    writeFileSync(path(file), text);
  };
  const text = (file: string) => readFileSync(path(file), "utf8");
  const gitHubs = () => git("hub.git", "show", "main:sources.lock");
  const save = (files: Record<string, string>) => {
    git("mac", "pull", "-q", "--rebase");
    for (const [name, words] of Object.entries(files)) put(`mac/${name}`, words);
    git("mac", "add", "-A");
    git("mac", "commit", "-qm", "Saved");
    git("mac", "push", "-q");
  };

  /** Plays the job: saves to main, or keeps the change for the person. */
  class Job implements SaveJob {
    asked: (SaveRequest & { lock: string; files: Record<string, string> })[] = [];
    says: (ask: { lock: string }) => SaveResult["status"] | "none" = () => "saved";
    approvals = new Map<string, "waiting" | "yes" | "no">();
    trouble: JobFailed | null = null;
    check = async () => {
      if (this.trouble) throw this.trouble;
    };
    start = async (ask: SaveRequest) => {
      if (this.trouble) throw this.trouble;
      this.asked.push({ ...ask, ...(JSON.parse(gunzipSync(Buffer.from(ask.change, "base64")).toString()) as { lock: string; files: Record<string, string> }) });
      return this.asked.length - 1;
    };
    answer = async (run: number): Promise<SaveResult | "none"> => {
      const one = this.asked[run]!;
      const status = this.says(one);
      if (status === "none") return "none";
      if (status === "saved") save({ "sources.lock": one.lock, ...one.files });
      if (status === "needs-approval") this.approvals.set(one.request_id, "waiting");
      return { status, why: status === "refused" ? ["It isn't valid"] : [], ...(status === "needs-approval" ? { link: `https://github.com/ana/notes/compare/${run}` } : {}) };
    };
    approval = async (id: string) => ({ state: this.approvals.get(id) ?? ("waiting" as const) });
    decide = (n: number, answer: "yes" | "no") => {
      const one = this.asked[n]!;
      if (answer === "yes") save({ "sources.lock": one.lock, ...one.files });
      this.approvals.set(one.request_id, answer);
    };
  }

  let job: Job;
  let stop: (() => void) | undefined;
  const server = async (over: Partial<Parameters<typeof createWorkspaceRepo>[0]> = {}) => {
    let row: unknown = null;
    const memory: RepoMemory = { get: async () => row, set: async (value) => void (row = value && JSON.parse(JSON.stringify(value))) };
    const it = createWorkspaceRepo({ dir: path("server"), memory, sealer, address: () => path("hub.git"), job: () => job, quiet: 0, look: 5, ...over });
    stop = it.stop;
    await it.connect("ana/notes");
    return { ...it, row: () => row };
  };
  const settled = (it: Awaited<ReturnType<typeof server>>) => vi.waitFor(() => expect(it.view()).toMatchObject({ busy: false, saves: { busy: false } }), { timeout: 10_000 });
  const change = (lock: string, files: Record<string, string> = {}) => {
    put("server/sources.lock", lock);
    for (const [name, words] of Object.entries(files)) put(`server/${name}`, words);
  };

  beforeEach(() => {
    job = new Job();
    root = mkdtempSync(join(tmpdir(), "workspace-save-"));
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", path("hub.git")]);
    execFileSync("git", ["clone", "-q", path("hub.git"), path("mac")], { stdio: "ignore" });
    put("mac/sources.lock", list({ id: "a" }, { id: "b" }));
    put("mac/03-skills/a/SKILL.md", "a\n");
    put("mac/03-skills/b/SKILL.md", "b\n");
    git("mac", "add", "-A");
    git("mac", "commit", "-qm", "First");
    git("mac", "push", "-q", "-u", "origin", "HEAD:main");
    errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(async () => {
    stop?.();
    errors.mockRestore();
    await new Promise((done) => setTimeout(done, 20));
    // A git run the test started can still be writing in there, and a folder that fills as it's emptied can't be removed.
    rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  it("keeps changes here until there's a token, then sends them, and never shows or stores the token in the open", async () => {
    const it = await server();
    change(list({ id: "a", on: false }, { id: "b" }));
    expect(await it.sync()).toMatchObject({ saves: null });
    expect(job.asked).toHaveLength(0);
    await it.saveChanges(TOKEN);
    await settled(it);
    expect(job.asked).toHaveLength(1);
    expect(job.asked[0]).toMatchObject({ base: git("mac", "rev-parse", "HEAD~1:sources.lock").trim(), files: {}, consent: "[]" });
    expect(idsIn(gitHubs())[0]).toEqual({ id: "a", on: false });
    expect(JSON.stringify([it.row(), it.view()])).not.toContain(TOKEN);
    // It's saved, so there's nothing left to send.
    await it.sync();
    await settled(it);
    expect(job.asked).toHaveLength(1);
  });

  it("shows what waits for the person, and saves a quick change meanwhile without it", async () => {
    const it = await server();
    await it.saveChanges(TOKEN);
    job.says = ({ lock }) => (idsIn(lock).some(({ id }) => id === "c") ? "needs-approval" : "saved");
    change(list({ id: "a" }, { id: "b" }, { id: "c" }), { "03-skills/c/SKILL.md": "c, stamped\n", "03-skills/c/more.md": "from the source\n", ".sy/notices/c/NOTICE": "Thanks\n" });
    await it.sync();
    await settled(it);
    // Only what the source doesn't have as it is.
    expect(job.asked[0]!.files).toEqual({ "03-skills/c/SKILL.md": "c, stamped\n", ".sy/notices/c/NOTICE": "Thanks\n" });
    expect(it.view().saves!.waiting).toEqual([{ link: "https://github.com/ana/notes/compare/0" }]);

    change(list({ id: "a", on: false }, { id: "b" }, { id: "c" }));
    await it.sync();
    await settled(it);
    expect(job.asked).toHaveLength(2);
    expect(idsIn(gitHubs())).toEqual([{ id: "a", on: false }, { id: "b", on: true }]);
    // The one that waits stays in use here.
    expect(idsIn(text("server/sources.lock")).map(({ id }) => id)).toEqual(["a", "b", "c"]);

    // Merged as it was asked for, on top of what main says by then.
    save({ "sources.lock": list({ id: "a", on: false }, { id: "b" }, { id: "c" }), "03-skills/c/SKILL.md": "c, stamped\n" });
    job.approvals.set(job.asked[0]!.request_id, "yes");
    await it.sync();
    await settled(it);
    expect(it.view().saves).toMatchObject({ waiting: [], trouble: null });
    expect(job.asked).toHaveLength(2);
  });

  it("sends the first list of all with an empty base, and it waits here until the person merges it", async () => {
    git("mac", "rm", "-rq", "sources.lock", "03-skills");
    put("mac/README.md", "Notes\n");
    git("mac", "add", "-A");
    git("mac", "commit", "-qm", "No list yet");
    git("mac", "push", "-q");
    const it = await server();
    await it.saveChanges(TOKEN);
    job.says = () => "needs-approval";
    const first = list({ id: "a" });
    change(first, { "03-skills/a/SKILL.md": "a, stamped\n" });
    await it.sync();
    await settled(it);
    expect(job.asked).toHaveLength(1);
    expect(job.asked[0]).toMatchObject({ base: "", files: { "03-skills/a/SKILL.md": "a, stamped\n" } });
    expect(idsIn(job.asked[0]!.lock)).toEqual([{ id: "a", on: true }]);
    expect(it.view().saves!.waiting).toHaveLength(1);
    expect(git("hub.git", "ls-tree", "--name-only", "main")).not.toContain("sources.lock");
    job.decide(0, "yes");
    await it.sync();
    await settled(it);
    expect(it.view().saves).toMatchObject({ waiting: [], trouble: null });
    expect(job.asked).toHaveLength(1);
    expect(idsIn(text("server/sources.lock"))).toEqual([{ id: "a", on: true }]);
  });

  it("takes back what the person turned down, with the files it brought, and nothing else", async () => {
    const it = await server();
    await it.saveChanges(TOKEN);
    job.says = () => "needs-approval";
    change(list({ id: "a" }, { id: "b", commit: "2" }, { id: "c" }), { "03-skills/b/SKILL.md": "b, newer\n", "03-skills/c/SKILL.md": "c\n", ".sy/notices/c/NOTICE": "Thanks\n" });
    await it.sync();
    await settled(it);
    expect(it.view().saves!.waiting).toHaveLength(1);
    job.decide(0, "no");
    await it.sync();
    await settled(it);
    expect(it.view().saves!.waiting).toEqual([]);
    expect(idsIn(text("server/sources.lock")).map(({ id }) => id)).toEqual(["a", "b"]);
    expect(existsSync(path("server/03-skills/c"))).toBe(false);
    expect(existsSync(path("server/.sy/notices/c"))).toBe(false);
    expect(text("server/03-skills/b/SKILL.md")).toBe("b\n");
    expect(text("server/03-skills/a/SKILL.md")).toBe("a\n");
    expect(job.asked).toHaveLength(1);
  });

  it("makes the change again when GitHub's list moved on, with a new id, and sends the same one again after a retry", async () => {
    const it = await server();
    await it.saveChanges(TOKEN);
    let n = 0;
    job.says = () => {
      n += 1;
      if (n === 1) save({ "sources.lock": list({ id: "a" }, { id: "b", on: false }) });
      return n === 1 ? "stale" : n === 2 ? "retry" : "saved";
    };
    change(list({ id: "a", on: false }, { id: "b" }));
    await it.sync();
    await vi.waitFor(() => expect(idsIn(gitHubs())).toEqual([{ id: "a", on: false }, { id: "b", on: false }]), { timeout: 10_000 });
    await settled(it);
    const ids = job.asked.map((one) => one.request_id);
    expect(ids).toHaveLength(3);
    expect(ids[1]).not.toBe(ids[0]);
    expect(ids[2]).toBe(ids[1]);
  });

  it("says why a change was refused, and doesn't send it again until something changes", async () => {
    const it = await server();
    await it.saveChanges(TOKEN);
    job.says = () => "refused";
    change(list({ id: "a", on: false }, { id: "b" }));
    await it.sync();
    await settled(it);
    await it.sync();
    await settled(it);
    expect(job.asked).toHaveLength(1);
    expect(it.view().saves).toMatchObject({ trouble: "refused", why: ["It isn't valid"] });
    job.says = () => "saved";
    change(list({ id: "a", on: false }, { id: "b", on: false }));
    await it.sync();
    await settled(it);
    expect(it.view().saves).toMatchObject({ trouble: null, why: [] });
  });

  it("stops after a few runs with no answer, and goes again when the person asks", async () => {
    const it = await server();
    await it.saveChanges(TOKEN);
    job.says = () => "none";
    change(list({ id: "a", on: false }, { id: "b" }));
    await it.sync();
    await vi.waitFor(() => expect(it.view().saves!.trouble).toBe("failed"), { timeout: 10_000 });
    expect(new Set(job.asked.map((one) => one.request_id)).size).toBe(1);
    job.says = () => "saved";
    await it.sync();
    await vi.waitFor(() => expect(it.view().saves).toMatchObject({ busy: false, trouble: null }), { timeout: 10_000 });
    expect(idsIn(gitHubs())[0]!.on).toBe(false);
    await settled(it);
  });

  it("says when GitHub stops taking the token, goes on with a new one, and turns down one that never worked", async () => {
    const it = await server();
    job.trouble = new JobFailed("token", "GitHub answered 401");
    await expect(it.saveChanges(TOKEN)).rejects.toThrow(JobFailed);
    expect(it.view().saves).toBeNull();
    job.trouble = null;
    await it.saveChanges(TOKEN);
    job.trouble = new JobFailed("token", "GitHub answered 401");
    change(list({ id: "a", on: false }, { id: "b" }));
    await it.sync();
    await vi.waitFor(() => expect(it.view().saves!.trouble).toBe("token"));
    job.trouble = null;
    await it.saveChanges(TOKEN);
    await vi.waitFor(() => expect(idsIn(gitHubs())[0]!.on).toBe(false), { timeout: 10_000 });
    await settled(it);
    expect(await it.stopSaving()).toMatchObject({ state: "on", saves: null });
  });

  it("doesn't send what won't fit", async () => {
    const it = await server();
    await it.saveChanges(TOKEN);
    change(list({ id: "a" }, { id: "b" }, { id: "c" }), { "03-skills/c/SKILL.md": randomBytes(60_000).toString("base64") });
    expect(await it.sync()).toMatchObject({ saves: { trouble: "refused", why: [expect.stringContaining("too big")] } });
    expect(job.asked).toHaveLength(0);
  });

  it("saves changes made close together as one, with what the person said yes to", async () => {
    const it = await server({ quiet: 300 });
    await it.saveChanges(TOKEN);
    const locks = [list({ id: "a", on: false }, { id: "b" }), list({ id: "a", on: false }, { id: "b", on: false })];
    const engine: SourcesEngine = { kind: "standalone", call: async (method) => (method === "apply" ? change(locks.shift()!) : { proposal: { id: "p1" } }) };
    const around = it.around(engine);
    await around.call("integrations_add", { consent: ["set-up.sh"] });
    await around.call("apply", { id: "p1" });
    await around.call("apply", { id: "p2" });
    await vi.waitFor(() => expect(idsIn(gitHubs()).map(({ on }) => on)).toEqual([false, false]), { timeout: 10_000 });
    await settled(it);
    expect(job.asked).toHaveLength(1);
    expect(job.asked[0]!.consent).toBe('["set-up.sh"]');
  });
});

describe("the job on GitHub", () => {
  /** One stored file, as a zip. */
  const zip = (name: string, body: string) => {
    const [n, b] = [Buffer.from(name), Buffer.from(body)];
    const both = Buffer.alloc(24);
    both.writeUInt32LE(crc32(b), 12);
    both.writeUInt32LE(b.length, 16);
    both.writeUInt32LE(b.length, 20);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), both.subarray(2, 24), Buffer.alloc(4)]);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.write("PK\x01\x02", 0, "latin1");
    central.writeUInt32LE(crc32(b), 16);
    central.writeUInt32LE(b.length, 20);
    central.writeUInt32LE(b.length, 24);
    central.writeUInt16LE(n.length, 28);
    const end = Buffer.alloc(22);
    end.write("PK\x05\x06", 0, "latin1");
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(46 + n.length, 12);
    end.writeUInt32LE(local.length + n.length + b.length, 16);
    return Buffer.concat([local, n, b, central, n, end]);
  };
  const setUp = (answers: Record<string, () => Response>) => {
    const asked: { url: string; init: RequestInit }[] = [];
    const it = gitHubJob("ana/notes", TOKEN, (async (url: string, init: RequestInit) => {
      asked.push({ url, init });
      const found = Object.entries(answers).find(([end]) => url.includes(end));
      return found ? found[1]() : new Response("{}", { status: 404 });
    }) as typeof fetch);
    return { it, asked };
  };

  it("starts it on main and asks for the run's id", async () => {
    const { it, asked } = setUp({ "/dispatches": () => Response.json({ workflow_run_id: 7 }) });
    expect(await it.start({ request_id: "r-1", base: "", change: "x", consent: "[]" })).toBe(7);
    expect(asked[0]!.url).toBe("https://api.github.com/repos/ana/notes/actions/workflows/sources-save.yml/dispatches");
    expect(JSON.parse(asked[0]!.init.body as string)).toEqual({ ref: "main", return_run_details: true, inputs: { request_id: "r-1", base: "", change: "x", consent: "[]" } });
  });

  it("reads the answer once the run is over", async () => {
    let status = "in_progress";
    const result = { name: "result", id: 3, expired: false, size_in_bytes: 200 };
    const { it } = setUp({ "/artifacts?": () => Response.json({ artifacts: [result] }), "/runs/7": () => Response.json({ status }), "/artifacts/3/zip": () => new Response(zip("result.json", '{"status":"needs-approval","why":["a is new"],"link":"https://github.com/ana/notes/compare/x","runs":[]}')) });
    expect(await it.answer(7)).toBeNull();
    status = "completed";
    expect(await it.answer(7)).toEqual({ status: "needs-approval", why: ["a is new"], link: "https://github.com/ana/notes/compare/x" });
    result.expired = true;
    expect(await it.answer(7)).toBe("none");
  });

  it("reads what the person did from the pull request", async () => {
    let pulls: object[] = [];
    const { it, asked } = setUp({ "/pulls?": () => Response.json(pulls) });
    expect(await it.approval("r-1")).toEqual({ state: "waiting" });
    expect(asked[0]!.url).toContain("head=ana%3Asources%2Fapprove-r-1");
    const pull = { state: "open", merged_at: null as string | null, html_url: "https://github.com/ana/notes/pull/1" };
    pulls = [pull];
    expect(await it.approval("r-1")).toEqual({ state: "waiting", link: pull.html_url });
    pull.state = "closed";
    expect(await it.approval("r-1")).toEqual({ state: "no" });
    pull.merged_at = "2026-12-28T00:00:00Z";
    expect(await it.approval("r-1")).toEqual({ state: "yes" });
  });

  it("tells a token GitHub won't take from a limit and from no answer", async () => {
    const trouble = (answer: () => Response) => setUp({ "/actions": answer }).it.check().then(() => null, (error: JobFailed) => error.trouble);
    expect(await trouble(() => new Response("", { status: 401 }))).toBe("token");
    expect(await trouble(() => new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0" } }))).toBe("away");
    expect(await trouble(() => new Response("", { status: 502 }))).toBe("away");
    expect(await trouble(() => { throw new Error("offline"); })).toBe("away");
  });
});
