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
import { fakeLinear } from "./fake";

const KEY = Buffer.alloc(32, 7).toString("base64");
const DAY = 86_400_000;
const SCOPES = "read,write,app:assignable,app:mentionable";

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
    expect(Buffer.from(row!.secretSealed).toString("utf8")).not.toContain("s3cret");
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
  });
});
