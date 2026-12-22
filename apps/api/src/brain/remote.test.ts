import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { BRAIN_CONTRACT, BrainError } from "@warpcore/contracts";
import { createRemoteBrain } from "./remote";
import { READ_ONLY_CHECKS } from "./remote-checks";

// The example service people copy (examples/brain-folder). It's plain JavaScript with no types, on purpose.
type ExampleOptions = { dir: string; token: string; readOnly?: boolean; perPerson?: boolean };
const example = (await import(pathToFileURL(resolve(__dirname, "../../../../examples/brain-folder/server.mjs")).href)) as {
  createBrainServer: (options: ExampleOptions) => Server;
};

const TOKEN = "t".repeat(40);
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const done of cleanups.splice(0)) await done();
});

async function serve(options: Partial<ExampleOptions> = {}, seed?: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "own-brain-"));
  await seed?.(dir);
  const server = example.createBrainServer({ dir, token: TOKEN, ...options });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  cleanups.push(async () => {
    await new Promise((ok) => server.close(ok));
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const brainAt = (url: string, extra: Partial<Parameters<typeof createRemoteBrain>[0]> = {}) =>
  createRemoteBrain({ url, token: TOKEN, person: "p-hash", projects: async () => [{ id: "p1", folder: "p1" }, { id: "p2", folder: "p2" }], ...extra });

/** T2.5's exit: the example passes the same contract as the lite brain, through the client Warpcore uses. */
describe("the 'your own' example passes the brain contract over the wire (T2.5, TX11)", () => {
  for (const check of BRAIN_CONTRACT) {
    it(check.name, async () => {
      await check.run(async () => brainAt((await serve()).url));
    });
  }
});

describe("a read-only 'your own' brain (T2.5)", () => {
  const seeded = (dir: string) =>
    mkdir(join(dir, "workspace", "memory"), { recursive: true }).then(() => writeFile(join(dir, "workspace", "memory", "likes.md"), "Prefers short answers and plain words."));
  for (const check of READ_ONLY_CHECKS) {
    it(check.name, async () => {
      const { url } = await serve({ readOnly: true }, seeded);
      await check.run(async () => brainAt(url));
    });
  }

  it("lists no proposals, rather than failing the notes view", async () => {
    const { url } = await serve({ readOnly: true }, seeded);
    expect(await brainAt(url).proposals(null)).toEqual([]);
  });
});

describe("Warpcore never trusts what a service sends back (T2.5)", () => {
  const fake = (handler: (path: string, body: Record<string, unknown>) => { status: number; body: unknown }) => {
    const seen: { path: string; auth: string | null; body: Record<string, unknown> }[] = [];
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      seen.push({ path, auth: new Headers(init?.headers).get("authorization"), body });
      const out = path === "/v1/about" ? { status: 200, body: { name: "Fake", version: 1, writes: true } } : handler(path, body);
      return new Response(JSON.stringify(out.body), { status: out.status, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    return { seen, brain: createRemoteBrain({ url: "http://own.test/", token: TOKEN, person: "p-hash", projects: async () => [{ id: "p1", folder: "Atlas" }], fetch: fetchFn }) };
  };
  const note = (projectId: string | null) => ({ itemId: "n-aaaaaaaa", projectId, kind: "note", path: "a.md", text: "x", version: 1, hash: "h" });

  it("sends the token, the person's opaque id and the project's folder", async () => {
    const { seen, brain } = fake(() => ({ status: 200, body: { notes: [] } }));
    await brain.notes("p1");
    expect(seen.at(-1)).toMatchObject({ path: "/v1/notes", auth: `Bearer ${TOKEN}`, body: { person: "p-hash", projectId: "p1", projectFolder: "Atlas" } });
  });

  it("drops a source or a note from outside the scope it asked for (TX11)", async () => {
    const cite = (projectId: string) => ({ itemId: "n-aaaaaaaa", projectId, path: "a.md", lines: { from: 1, to: 1 }, text: "x", hash: "h" });
    const { brain } = fake((path) =>
      path === "/v1/context"
        ? { status: 200, body: { sources: [cite("p1"), cite("p2")], asOf: new Date().toISOString() } }
        : { status: 200, body: { notes: [note("p1"), note("p2"), note(null)] } },
    );
    expect((await brain.context({ question: "q", projectId: "p1" })).sources.map((s) => s.projectId)).toEqual(["p1"]);
    expect((await brain.notes("p1")).map((n) => n.projectId)).toEqual(["p1"]);
  });

  it("asks a service that says it answers links, and drops what's outside the note's scope (TX11)", async () => {
    const at = (projectId: string) => ({ itemId: "n-bbbbbbbb", projectId, path: "b.md" });
    const link = { target: "b", heading: null, block: null, alias: null, embed: false, line: 1, to: [at("p1"), at("p2")] };
    const answers: Record<string, unknown> = {
      "/v1/about": { name: "Fake", version: 1, writes: true, links: true },
      "/v1/resolve": { note: note("p1") },
      "/v1/links": { links: [link] },
      "/v1/backlinks": { backlinks: [{ ...at("p2"), line: 1, text: "x" }] },
      "/v1/suggest": { suggestions: [{ ...at("p1"), name: "b", alias: null, link: "b" }, { ...at("p2"), name: "b", alias: null, link: "b" }] },
    };
    const fetchFn = (async (input: string | URL | Request) => Response.json(answers[new URL(String(input)).pathname])) as typeof fetch;
    const brain = createRemoteBrain({ url: "http://own.test", token: TOKEN, person: "p", projects: async () => [], fetch: fetchFn });
    expect((await brain.links("n-aaaaaaaa"))[0]?.to.map((t) => t.projectId)).toEqual(["p1"]);
    expect(await brain.backlinks("n-aaaaaaaa")).toEqual([]);
    expect((await brain.suggest("p1", "b")).map((s) => s.projectId)).toEqual(["p1"]);
  });

  it("turns an odd answer, a 5xx or an unknown refusal into 'unavailable'", async () => {
    for (const reply of [{ status: 200, body: { notes: "nope" } }, { status: 500, body: {} }, { status: 418, body: { error: { code: "teapot" } } }]) {
      const { brain } = fake(() => reply);
      await expect(brain.notes(null)).rejects.toEqual(new BrainError("unavailable"));
    }
  });

  it("passes on a refusal the contract knows", async () => {
    const { brain } = fake(() => ({ status: 409, body: { error: { code: "changed" } } }));
    await expect(brain.apply("x")).rejects.toMatchObject({ code: "changed" });
  });

  it("calls a service that doesn't answer unavailable", async () => {
    const brain = createRemoteBrain({ url: "http://own.test", token: TOKEN, person: "p", projects: async () => [], fetch: (async () => Promise.reject(new TypeError("refused"))) as typeof fetch });
    await expect(brain.notes(null)).rejects.toEqual(new BrainError("unavailable"));
  });
});
