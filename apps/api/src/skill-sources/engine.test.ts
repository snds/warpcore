import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { addSkill, findEngine, findSySources, listSkills, removeSkill, settle, standaloneEngine, synapseEngine, type SourcesEngine } from "./engine";
import { skillSourceRoutes } from "./routes";

const proposal = { id: "001-park-tdd", title: "Park tdd", why: "Off, with no update checks.", state: "proposed", files: ["sources.lock"], created: "2026-12-21T10:00:00-08:00" };

/** An engine that answers from a table and records what it was asked. */
function fake(answers: Record<string, unknown>): SourcesEngine & { asked: [string, unknown][] } {
  const asked: [string, unknown][] = [];
  return {
    kind: "standalone",
    asked,
    call: async (method, params = {}) => {
      asked.push([method, params]);
      if (!(method in answers)) throw new Error(`no method ${method}`);
      return answers[method];
    },
  };
}

describe("finding the engine", () => {
  it("prefers Synapse, then sy-sources on Warpcore's own workspace, else none", () => {
    expect(findEngine({ syServiceSocket: "/run/sy.sock", sySources: "/bin/sy-sources", workspace: "/brain/workspace" })?.kind).toBe("synapse");
    expect(findEngine({ syServiceSocket: null, sySources: "/bin/sy-sources", workspace: "/brain/workspace" })?.kind).toBe("standalone");
    expect(findEngine({ syServiceSocket: null, sySources: "/bin/sy-sources", workspace: null })).toBeNull();
    expect(findEngine({ syServiceSocket: null, sySources: null, workspace: "/brain/workspace" })).toBeNull();
  });

  it("finds sy-sources from the setting or the PATH, and off turns it off", () => {
    const here = (p: string) => p === "/opt/sy/sy-sources" || p === "C:\\sy\\sy-sources.exe";
    expect(findSySources("off", { PATH: "/opt/sy" }, here, "linux")).toBeNull();
    expect(findSySources("/x/sy-sources", {}, here, "linux")).toBe("/x/sy-sources");
    expect(findSySources(undefined, { PATH: "/usr/bin:/opt/sy" }, here, "linux")).toBe("/opt/sy/sy-sources");
    expect(findSySources(undefined, { PATH: "/usr/bin" }, here, "linux")).toBeNull();
  });
});

describe("the two engines", () => {
  /** These run nothing, so there's no folder to make. */
  const made = async () => undefined;

  it("makes the workspace folder on a new server, before sy-sources needs it", async () => {
    const root = await mkdtemp(join(tmpdir(), "warpcore-engine-"));
    const workspace = join(root, "brain", "workspace");
    const engine = standaloneEngine("/bin/sy-sources", workspace, async () => JSON.stringify({ there: existsSync(workspace) }));
    expect(await engine.call("integrations_list")).toEqual({ there: true });
    expect(await engine.call("integrations_list")).toEqual({ there: true });
    await rm(root, { recursive: true });
  });

  it("logs a raw error, and tells the person in plain words", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = (message: string) => standaloneEngine("/bin/sy-sources", "/brain/workspace", () => Promise.reject(new Error(message)), null, made);
    for (const raw of ["/var/lib/warpcore-brain/workspace: No such file or directory (os error 2)", "spawn /usr/local/bin/sy-sources ENOENT", "C:\\Users\\a\\brain: Access is denied."]) {
      await expect(failing(raw).call("integrations_list")).rejects.toThrow("Warpcore couldn't open its files.");
      expect(log).toHaveBeenLastCalledWith(`sources engine: integrations_list: ${raw}`);
    }
    const own = "couldn't fetch https://github.com/acme/home/skills.git at HEAD";
    await expect(failing(own).call("sources_look")).rejects.toThrow(own);
    log.mockRestore();
  });

  it("runs sy-sources with the method as Synapse names it, and reads its JSON", async () => {
    const runs: string[][] = [];
    const engine = standaloneEngine("/bin/sy-sources", "/brain/workspace", async (_bin, args) => {
      runs.push(args);
      return JSON.stringify({ sources: [], entries: [] });
    }, null, made);
    await engine.call("sources_lock");
    expect(runs[0]).toEqual(["call", "/brain/workspace", "sources_lock", "{}", "--json"]);
  });

  it("keeps sy-sources' data on the notes volume when told where", async () => {
    let seen: Record<string, string | undefined> | undefined;
    const engine = standaloneEngine("/bin/sy-sources", "/brain/workspace", async (_bin, _args, env) => {
      seen = env;
      return "{}";
    }, "/brain/.sy-sources", made);
    await engine.call("sources_lock");
    expect(seen?.XDG_DATA_HOME).toBe("/brain/.sy-sources/data");
    expect(seen?.XDG_CACHE_HOME).toBe("/brain/.sy-sources/cache");
  });

  it("asks Synapse's service by the same names", async () => {
    const calls: [string, string, unknown][] = [];
    const engine = synapseEngine("/run/sy.sock", async (socket, method, params) => {
      calls.push([socket, method, params]);
      return proposal;
    });
    const r = await settle(engine, "001-park-tdd", "apply");
    expect(calls[0]).toEqual(["/run/sy.sock", "apply", { id: "001-park-tdd" }]);
    // The service answers the proposal itself.
    expect(r.proposal?.id).toBe("001-park-tdd");
  });
});

describe("skills", () => {
  it("lists adopted items with their lifecycle state", async () => {
    const engine = fake({
      sources_lock: {
        sources: [{ id: "acme", kind: "git-repo", location: "https://github.com/acme/skills", muted: true }],
        entries: [
          { item: { source: "acme", path: "skills/tdd", name: "tdd" }, kind: "skill", mode: "copy", path: "skills/tdd" },
          { item: { source: "acme", path: "skills/old" }, kind: "skill", mode: "link", state: "parked", detached: "2026-12-20" },
        ],
      },
    });
    const r = await listSkills(engine);
    expect(r.engine).toBe("standalone");
    expect(r.sources[0]).toEqual({ id: "acme", kind: "git-repo", location: "https://github.com/acme/skills", muted: true });
    expect(r.items).toEqual([
      { source: "acme", item: "skills/tdd", name: "tdd", kind: "skill", state: "active", detached: false, path: "skills/tdd" },
      { source: "acme", item: "skills/old", name: "old", kind: "skill", state: "parked", detached: true, path: null },
    ]);
  });

  it("adds through the gate, and never consents for the person", async () => {
    const clear = fake({ adopt_preview: { gate: { hash: "sha256:aa", tools: [], blocked: [] } }, adopt_propose: { proposal } });
    expect((await addSkill(clear, { source: "acme", item: "skills/tdd" })).proposal?.id).toBe("001-park-tdd");
    expect(clear.asked[1]).toEqual(["adopt_propose", { source: "acme", item: "skills/tdd", hash: "sha256:aa" }]);

    const asks = fake({ adopt_preview: { gate: { hash: "sha256:aa", tools: [{ id: "hook:pre", name: "pre-commit hook" }], blocked: [] } } });
    const r = await addSkill(asks, { source: "acme", item: "skills/hooky" });
    expect(r).toEqual({ proposal: null, consent: ["pre-commit hook"], blocked: [] });
    expect(asks.asked.map(([m]) => m)).toEqual(["adopt_preview"]);
  });

  it("removes by parking", async () => {
    const engine = fake({ sources_park: { proposal } });
    await removeSkill(engine, { source: "acme", item: "skills/tdd" });
    expect(engine.asked[0]).toEqual(["sources_park", { source: "acme", item: "skills/tdd" }]);
  });
});

describe("routes", () => {
  const app = (engine: SourcesEngine | null, owner = true) =>
    new Hono()
      .use("*", async (c, next) => {
        c.set("identity" as never, { email: "a@b.co", sub: "s" } as never);
        await next();
      })
      .route("/", skillSourceRoutes(engine, () => owner));

  it("says there's no engine rather than failing", async () => {
    const r = await app(null).request("/");
    expect(await r.json()).toEqual({ engine: null, sources: [], items: [] });
  });

  it("is the owners' only", async () => {
    expect((await app(fake({}), false).request("/")).status).toBe(404);
  });

  it("answers a change as a proposal, and the engine's refusal in its own words", async () => {
    const engine = fake({ sources_park: { proposal } });
    const ok = await app(engine).request("/remove", { method: "POST", body: JSON.stringify({ source: "acme", item: "skills/tdd" }), headers: { "content-type": "application/json" } });
    expect((await ok.json()).proposal.title).toBe("Park tdd");
    const bad = await app(engine).request("/remove", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    expect(bad.status).toBe(400);
    const refused = await app(engine).request("/proposals/001-x/apply", { method: "POST" });
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.message).toBe("no method apply");
    expect((await app(engine).request("/proposals/..%2Fx/apply", { method: "POST" })).status).toBe(404);
  });
});
