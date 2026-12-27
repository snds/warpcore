import { mkdtemp, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { LibraryItem, RecentResponse } from "@warpcore/contracts";
import type { AccessVariables } from "./access";
import { createBrains, personFolder } from "./brain/service";
import type { ProjectStore } from "./projects/store";
import { recentRoutes } from "./recent";

const OPEN = "11111111-1111-4111-8111-111111111111";
const INACTIVE = "22222222-2222-4222-8222-222222222222";
const doc = (n: number, projectId: string | null, updatedAt: string) =>
  ({ id: `33333333-3333-4333-8333-00000000000${n}`, sessionId: null, projectId, kind: "note", title: `Doc ${n}`, createdAt: updatedAt, updatedAt, sessionTitle: null, snippet: null }) satisfies LibraryItem;

describe("GET /recent", () => {
  it("mixes notes and docs, newest change first, and leaves out starter files and inactive projects", async () => {
    const dir = await mkdtemp(join(tmpdir(), "recent-"));
    // The brain asks for every project; Home only for the open ones.
    const projects = { list: async (_sub: string, opts?: { archived?: boolean }) => [{ id: OPEN, folder: "board" }, ...(opts?.archived ? [{ id: INACTIVE, folder: "old" }] : [])] } as unknown as ProjectStore;
    const brains = createBrains(dir, projects);
    const identity = { sub: "ada", email: "ada@example.com" };
    const brain = brains.for(identity);
    const write = async (projectId: string | null, folder: string, path: string, at: string) => {
      await brain.apply((await brain.propose({ projectId, path, after: `# ${path}` })).id);
      await utimes(join(dir, personFolder("ada"), folder, path), new Date(at), new Date(at));
    };
    await write(null, "workspace", "memory/tides.md", "2026-12-05T00:00:00Z");
    await write(OPEN, "board", "areas/README.md", "2026-12-03T00:00:00Z");
    await write(OPEN, "board", "handoff.md", "2026-12-09T00:00:00Z");
    await write(INACTIVE, "old", "gone.md", "2026-12-09T00:00:00Z");
    const docs = { library: async () => [doc(1, OPEN, "2026-12-04T00:00:00.000Z"), doc(2, INACTIVE, "2026-12-09T00:00:00.000Z")] };

    const app = new Hono<{ Variables: AccessVariables }>();
    app.use("*", async (c, next) => {
      c.set("identity", identity);
      await next();
    });
    app.route("/recent", recentRoutes(docs, projects, brains));
    const { items } = (await (await app.request("/recent")).json()) as RecentResponse;
    expect(items.map((i) => i.title)).toEqual(["tides", "Doc 1", "areas"]);
    expect(items[0]).toMatchObject({ projectId: null, docId: null, itemId: expect.stringMatching(/^n-/) });
  });

  it("still gives the docs when the notes can't be read", async () => {
    const app = new Hono<{ Variables: AccessVariables }>();
    app.use("*", async (c, next) => {
      c.set("identity", { sub: "ada", email: "ada@example.com" });
      await next();
    });
    const broken = { for: () => ({ notes: async () => Promise.reject(new Error("down")) }) } as never;
    app.route("/recent", recentRoutes({ library: async () => [doc(1, null, "2026-12-04T00:00:00.000Z")] }, null, broken));
    expect(((await (await app.request("/recent")).json()) as RecentResponse).items).toHaveLength(1);
  });
});
