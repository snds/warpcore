import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { linearConnection } from "../db/schema";
import { createSealer } from "../sources/seal";
import { checkGranted, mintAppToken } from "./app-token";
import { createLinearHub } from "./connection";
import { directLinear } from "./direct";
import { fakeLinear } from "./fake";

const KEY = Buffer.alloc(32, 7).toString("base64");
const DAY = 86_400_000;
const SCOPES = "read,write,app:assignable,app:mentionable";
const PERSON = "read,issues:create,comments:create";

/** A stand-in for Linear: the token endpoint and the GraphQL API, recording what was asked. */
function linearApi(opts: { scope?: string; status?: number } = {}) {
  const seen: { url: string; body: string; auth: string | null }[] = [];
  let minted = 0;
  const fetchFn = (async (url: string, init: RequestInit) => {
    const body = String(init.body);
    seen.push({ url, body, auth: new Headers(init.headers).get("authorization") });
    if (url.endsWith("/oauth/token")) {
      minted += 1;
      return new Response(JSON.stringify({ access_token: `lin_app_${minted}`, expires_in: 30 * 86_400, scope: opts.scope ?? SCOPES }), { status: opts.status ?? 200 });
    }
    const q = JSON.parse(body).query as string;
    if (q.startsWith("query($key:String!,$m")) return Response.json({ data: { issues: { nodes: [] } } });
    if (q.startsWith("query($key:String!)")) {
      const states = ["Agent Todo", "Agent Working", "Agent Needs Input", "Agent Review", "Agent Done"].map((name, i) => ({ id: `st${i}`, name, type: i === 4 ? "completed" : "started" }));
      return Response.json({ data: { teams: { nodes: [{ id: "team1", states: { nodes: states } }] } } });
    }
    if (q.startsWith("mutation($i:IssueCreateInput")) return Response.json({ data: { issueCreate: { success: true, issue: { id: "iss1", url: "https://linear.app/x/issue/ENG-1" } } } });
    if (q.startsWith("query($id:String!){issue(")) return Response.json({ data: { issue: { description: "Other work", team: { key: "ENG" } } } });
    return Response.json({ data: {} });
  }) as typeof fetch;
  return { fetchFn, seen };
}

async function db() {
  const client = new PGlite();
  const d = drizzle(client) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  return d;
}

describe("G3: Warpcore's own Linear sign-in", () => {
  it("asks for exactly the mirror's scopes and refuses an answer with more or fewer", async () => {
    expect(() => checkGranted(["read", "write", "app:assignable", "app:mentionable"])).not.toThrow();
    expect(() => checkGranted(["read", "write", "app:assignable", "app:mentionable", "admin"])).toThrow(/more than the mirror needs \(admin\)/);
    expect(() => checkGranted(["read"])).toThrow(/didn't grant write/);
    const api = linearApi({ scope: `${SCOPES},admin` });
    await expect(mintAppToken({ clientId: "c", clientSecret: "s3cret", fetchFn: api.fetchFn })).rejects.toThrow(/admin/);
    const refused = linearApi({ status: 401 });
    await expect(mintAppToken({ clientId: "c", clientSecret: "s3cret", fetchFn: refused.fetchFn })).rejects.not.toThrow(/s3cret/);
  });

  it("keeps the secret and token sealed, files through Linear directly, and comes before Synapse", async () => {
    const d = await db();
    const api = linearApi();
    const synapse = fakeLinear();
    let clock = Date.parse("2026-11-30T00:00:00Z");
    const hub = createLinearHub({ db: d, synapse: synapse.port, sealer: createSealer(KEY), owners: [], fetchFn: api.fetchFn, now: () => clock });
    expect(await hub.source()).toBe("synapse");
    await hub.connect!("sean", { clientId: "client-1", clientSecret: "s3cret", teamKey: "eng" });
    expect(await hub.source()).toBe("warpcore");
    expect(hub.owners()).toEqual(["sean"]);
    // Nothing readable in the database.
    const [row] = await d.select().from(linearConnection);
    expect(Buffer.from(row!.secretSealed!).toString("utf8")).not.toContain("s3cret");
    expect(Buffer.from(row!.tokenSealed).toString("utf8")).not.toContain("lin_app_1");
    expect(row!.teamKey).toBe("ENG");
    expect(await hub.signin!()).toEqual({ signedIn: true, expiresAt: "2026-12-30T00:00:00.000Z" });

    const filed = await hub.ensureIssue({ marker: "Warpcore task: t1", title: "Fix", description: "Warpcore task: t1", status: "todo" });
    expect(filed.issueId).toBe("iss1");
    expect(api.seen.at(-1)!.auth).toBe("Bearer lin_app_1");
    // Only issues the mirror filed, in its team.
    await expect(hub.status({ issueId: "other", status: "done" })).rejects.toThrow(/isn't one the mirror filed/);

    // Near its end, the token renews itself with the kept secret.
    clock += 28 * DAY;
    await hub.ensureIssue({ marker: "Warpcore task: t2", title: "Fix", description: "Warpcore task: t2", status: "todo" });
    expect(api.seen.at(-1)!.auth).toBe("Bearer lin_app_2");

    await hub.disconnect();
    expect(await hub.source()).toBe("synapse");
    expect(await d.select().from(linearConnection)).toEqual([]);
  }, 15_000); // slow CI runners: this one ran 5.3s on 2026-12-09

  it("waits with nothing due when there's no sign-in anywhere, and can't connect without SOURCES_KEY", async () => {
    const hub = createLinearHub({ db: await db(), synapse: null, sealer: null, owners: ["*"] });
    expect(await hub.source()).toBeNull();
    expect(hub.owners()).toEqual([]);
    expect(hub.connect).toBeNull();
    await expect(hub.status({ issueId: "x", status: "done" })).rejects.toThrow(/isn't connected/);
  }, 15_000);
});

describe("Linear's own sign-in page", () => {
  /** Linear, with the teams the person has: it takes each code and each refresh token once. */
  function page(teams: { key: string; name: string }[]) {
    const asked: URLSearchParams[] = [];
    const revoked: (string | null)[] = [];
    let good = "code-1";
    let n = 0;
    const fetchFn = (async (url: string, init: RequestInit) => {
      if (url.endsWith("/oauth/revoke")) return revoked.push(new Headers(init.headers).get("authorization")), new Response(null, { status: 200 });
      if (!url.endsWith("/oauth/token")) return Response.json({ data: { teams: { nodes: teams } } });
      const ask = new URLSearchParams(String(init.body));
      asked.push(ask);
      if ((ask.get("code") ?? ask.get("refresh_token")) !== good) return Response.json({ error: "invalid_grant" }, { status: 400 });
      n += 1;
      good = `refresh-${n}`;
      return Response.json({ access_token: `access-${n}`, refresh_token: good, expires_in: 86_400, scope: PERSON.replaceAll(",", " ") });
    }) as typeof fetch;
    return { fetchFn, asked, revoked, end: () => (good = "none") };
  }
  const hubWith = async (api: ReturnType<typeof page>, clock = { now: Date.parse("2026-12-28T00:00:00Z") }, d?: Db) => {
    d ??= await db();
    const hub = createLinearHub({ db: d, synapse: null, sealer: createSealer(KEY), owners: [], signIn: { clientId: "warpcore", redirectUrl: "http://127.0.0.1:47310/signed-in/app" }, fetchFn: api.fetchFn, now: () => clock.now });
    const signIn = hub.signIn!;
    const back = (at: string, more: Record<string, string> = { code: "code-1" }) => new URLSearchParams({ state: new URL(at).searchParams.get("state")!, ...more });
    return { d, hub, signIn, back, clock };
  };

  it("asks for only what filing issues needs, as the person, with a proof only this server has, and no secret", async () => {
    const api = page([{ key: "ENG", name: "Engineering" }]);
    const { d, hub, signIn, back } = await hubWith(api);
    const at = signIn.start("ana");
    const query = new URL(at).searchParams;
    expect(at).toMatch(/^https:\/\/linear\.app\/oauth\/authorize\?/);
    expect(Object.fromEntries(query)).toMatchObject({ client_id: "warpcore", scope: PERSON, code_challenge_method: "S256" });
    // As the app, Linear would want a secret.
    expect(query.has("actor")).toBe(false);
    expect(signIn.how("ana")).toEqual({ state: "waiting" });
    // Someone else's browser can't finish it, and another app's sign-in isn't Linear's.
    await expect(signIn.finish(back(at), "ben")).rejects.toThrow();
    expect(await signIn.finish(new URLSearchParams({ state: "x", code: "code-1" }), "ana")).toBe(false);

    expect(await signIn.finish(back(at), "ana")).toBe(true);
    expect(createHash("sha256").update(api.asked[0]!.get("code_verifier")!).digest("base64url")).toBe(query.get("code_challenge"));
    expect(api.asked[0]!.has("client_secret")).toBe(false);
    expect(signIn.how("ana")).toEqual({ state: "done" });
    // It renews by itself, so there's no end to warn about.
    expect(await hub.signin!()).toEqual({ signedIn: true, expiresAt: null });
    const [row] = await d.select().from(linearConnection);
    expect(row).toMatchObject({ teamKey: "ENG", ownerSub: "ana", secretSealed: null });
    expect(Buffer.from(row!.refreshSealed!).toString("utf8")).not.toContain("refresh-1");
    // Once.
    await expect(signIn.finish(back(at), "ana")).rejects.toThrow();
    await hub.disconnect();
    expect(api.revoked).toEqual(["Bearer access-1"]);
  }, 15_000);

  it("asks which team when there are several, and keeps it when the person signs in again", async () => {
    const api = page([{ key: "OPS", name: "Operations" }, { key: "ENG", name: "Engineering" }]);
    const { hub, signIn, back } = await hubWith(api);
    await signIn.finish(back(signIn.start("ana")), "ana");
    expect(signIn.how("ana")).toEqual({ state: "choose", teams: [{ key: "ENG", name: "Engineering" }, { key: "OPS", name: "Operations" }] });
    expect(await hub.source()).toBeNull();
    expect(await signIn.choose("ana", "NOPE")).toBe(false);
    expect(await signIn.choose("ana", "OPS")).toBe(true);
    expect(await hub.source()).toBe("warpcore");
    await signIn.finish(back(signIn.start("ana"), { code: "refresh-1" }), "ana");
    expect(signIn.how("ana")).toEqual({ state: "done" });
  }, 15_000);

  it("renews once for calls made together, and says it's signed out when Linear won't", async () => {
    const api = page([{ key: "ENG", name: "Engineering" }]);
    const { hub, signIn, back, clock } = await hubWith(api);
    await signIn.finish(back(signIn.start("ana")), "ana");
    clock.now += DAY;
    await Promise.allSettled([1, 2, 3].map((n) => hub.status({ issueId: `i${n}`, status: "done" })));
    expect(api.asked.filter((it) => it.get("grant_type") === "refresh_token")).toHaveLength(1);
    api.end();
    clock.now += DAY;
    await expect(hub.status({ issueId: "i", status: "done" })).rejects.toThrow(/Reconnect Linear/);
    expect(await hub.signin!()).toEqual({ signedIn: true, expiresAt: new Date(clock.now).toISOString() });
    const before = api.asked.length;
    await expect(hub.status({ issueId: "i", status: "done" })).rejects.toThrow(/Reconnect Linear/);
    expect(api.asked).toHaveLength(before);
  }, 15_000);

  it("says a refused sign-in didn't finish, and keeps nothing", async () => {
    const { hub, signIn, back } = await hubWith(page([]));
    await expect(signIn.finish(back(signIn.start("ana"), { error: "access_denied" }), "ana")).rejects.toThrow();
    expect(signIn.how("ana")).toEqual({ state: "failed", why: "Linear didn't approve it." });
    expect(await hub.source()).toBeNull();
  }, 15_000);

  it("says why each one failed, and never quotes an error that could hold a secret", async () => {
    const answers = (token: () => Response | Promise<Response>, teams: () => Response = () => Response.json({ data: { teams: { nodes: [{ key: "ENG", name: "Engineering" }] } } })) =>
      ({ asked: [], revoked: [], end: () => "none", fetchFn: (async (url: string) => (url.endsWith("/oauth/token") ? token() : teams())) as unknown as typeof fetch });
    const signedIn = (scope = PERSON) => () => Response.json({ access_token: "a", refresh_token: "r", expires_in: 86_400, scope });
    // One database for them all: none of them keeps anything, and making one is slow.
    const d = await db();
    const why = async (api: ReturnType<typeof answers>) => {
      const { signIn, back } = await hubWith(api, undefined, d);
      const said = await signIn.finish(back(signIn.start("ana")), "ana").then(() => "finished", (err: Error) => err.message);
      expect(signIn.how("ana")).toEqual({ state: "failed", why: said });
      return said;
    };
    expect(await why(answers(signedIn("read,issues:create")))).toMatch(/didn't grant comments:create/);
    expect(await why(answers(() => Response.json({ error: "invalid_client" }, { status: 401 })))).toMatch(/Use your own Linear app/);
    expect(await why(answers(signedIn(), () => Response.json({ data: { teams: { nodes: [] } } })))).toMatch(/aren't in a team/);
    expect(await why(answers(signedIn(), () => Response.json({ errors: [{ message: "s3cret" }] })))).toBe("Linear signed in, but wouldn't list its teams (200).");
    expect(await why(answers(() => Promise.reject(new TypeError("fetch failed"))))).toMatch(/couldn't reach Linear/);
    expect(await why(answers(() => Promise.reject(new Error("s3cret"))))).not.toMatch(/s3cret/);
    expect(await d.select().from(linearConnection)).toEqual([]);
  }, 15_000);
});

it("files in a team without Agent states by the kind of state it has", async () => {
  const states = [["Backlog", "backlog", 0], ["Todo", "unstarted", 1], ["In Review", "started", 3], ["In Progress", "started", 2], ["Done", "completed", 4]].map(([name, type, position]) => ({ id: String(name), name, type, position }));
  const set: string[] = [];
  const fetchFn = (async (_url: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.startsWith("query($id")) return Response.json({ data: { issue: { description: "Warpcore task: t", team: { key: "ENG" } } } });
    if (query.startsWith("query")) return Response.json({ data: { teams: { nodes: [{ id: "t", states: { nodes: states } }] } } });
    set.push(variables.i.stateId);
    return Response.json({ data: {} });
  }) as typeof fetch;
  const linear = directLinear({ token: async () => "t", teamKey: "ENG", fetchFn });
  for (const status of ["todo", "working", "needs_input", "review", "done"] as const) await linear.status({ issueId: "i", status });
  expect(set).toEqual(["Todo", "In Progress", "In Progress", "In Review", "Done"]);
});

it("as the person, comments on the issue instead of opening an agent session", async () => {
  const sent: { query: string; variables: any }[] = [];
  const mine = { id: "iss1", description: "Warpcore task: t1", team: { key: "ENG" } };
  const fetchFn = (async (_: string, init: RequestInit) => {
    const ask = JSON.parse(String(init.body));
    sent.push(ask);
    return Response.json({ data: ask.query.includes("agentSession(") ? { agentSession: { issue: mine } } : { issue: ask.variables.id === "iss1" ? mine : { description: "", team: { key: "ENG" } } } });
  }) as typeof fetch;
  const comments = () => sent.filter((it) => it.query.includes("commentCreate")).map((it) => it.variables.i);
  const port = directLinear({ token: async () => "t", teamKey: "ENG", asPerson: true, fetchFn });
  const { agentSessionId } = await port.openSession({ issueId: "iss1", links: [] });
  await port.activity({ agentSessionId, kind: "thought", body: "Working", ephemeral: true });
  expect(comments()).toEqual([]);
  await port.activity({ agentSessionId, kind: "response", body: "Fixed it.", ephemeral: false });
  await port.plan({ agentSessionId, steps: [{ content: "Look", status: "completed" }] });
  // One the app opened before the person signed in goes on the same way.
  await port.activity({ agentSessionId: "session-1", kind: "response", body: "Done.", ephemeral: false });
  expect(comments()).toEqual([{ issueId: "iss1", body: "**Warpcore**\n\nFixed it." }, { issueId: "iss1", body: "**Warpcore**\n\nDone." }]);
  expect(sent.some((it) => /agentSessionCreate|agentActivity|agentSessionUpdate/.test(it.query))).toBe(false);
  await expect(port.activity({ agentSessionId: "issue:other", kind: "response", body: "x", ephemeral: false })).rejects.toThrow(/isn't one the mirror filed/);
});
