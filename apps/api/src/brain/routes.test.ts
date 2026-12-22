import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { BrainLinksResponse, BrainNotesResponse, BrainSuggestResponse, Identity, ProposeResponse } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { ProjectStore } from "../projects/store";
import { brainRoutes } from "./routes";
import { createBrains } from "./service";

const P1 = "11111111-1111-4111-8111-111111111111";
const THEIRS = "22222222-2222-4222-8222-222222222222";

/** Two people: Ada owns P1, Bo owns THEIRS. Each request says who's asking. */
async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "brains-"));
  const owned: Record<string, { id: string; folder: string }[]> = { ada: [{ id: P1, folder: "board" }], bo: [{ id: THEIRS, folder: "secret" }] };
  const projects = { list: async (sub: string) => owned[sub] ?? [] } as unknown as ProjectStore;
  const app = new Hono<{ Variables: AccessVariables }>();
  app.use("*", async (c, next) => {
    const sub = c.req.header("x-who") ?? "ada";
    c.set("identity", { sub, email: `${sub}.lovelace@example.com` } satisfies Identity);
    await next();
  });
  app.route("/brain", brainRoutes(createBrains(dir, projects)));
  const call = (method: string, path: string, body?: unknown, who = "ada") =>
    app.request(path, { method, headers: { "x-who": who, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { dir, call };
}

describe("the notes routes (T2.3)", () => {
  it("saves a person's own edit in one step, and lists it with its proposal", async () => {
    const { call } = await setup();
    const made = await call("POST", "/brain/proposals", { project: P1, path: "notes/plan.md", text: "Ship the board.", apply: true });
    expect(made.status).toBe(201);
    const { proposal, note } = (await made.json()) as ProposeResponse;
    expect(proposal.state).toBe("applied");
    expect(note?.itemId).toMatch(/^n-[0-9a-z]{8}$/);
    const listed = (await (await call("GET", `/brain/notes?project=${P1}`)).json()) as BrainNotesResponse;
    expect(listed.notes.map((n) => n.path)).toEqual(["notes/plan.md"]);
    expect(listed.proposals.map((p) => p.state)).toEqual(["applied"]);
  });

  it("holds an agent's change until it's accepted, and undoes it exactly", async () => {
    const { call } = await setup();
    await call("POST", "/brain/proposals", { project: P1, path: "notes/rule.md", text: "Run the tests.", apply: true });
    const waiting = (await (await call("POST", "/brain/proposals", { project: P1, path: "notes/rule.md", text: "Run the tests and the lint." })).json()) as ProposeResponse;
    expect(waiting.proposal.state).toBe("waiting");
    expect(waiting.proposal.diff).toBe("-Run the tests.\n+Run the tests and the lint.");
    expect(((await (await call("GET", `/brain/notes?project=${P1}`)).json()) as BrainNotesResponse).notes[0]!.text).toBe("Run the tests.");
    expect((await call("POST", `/brain/proposals/${waiting.proposal.id}/apply`)).status).toBe(200);
    expect((await call("POST", `/brain/proposals/${waiting.proposal.id}/apply`)).status).toBe(409);
    const back = await (await call("POST", `/brain/proposals/${waiting.proposal.id}/undo`)).json();
    expect(back.note.text).toBe("Run the tests.");
  });

  it("refuses a change made against an older text, so an edit isn't lost", async () => {
    const { call } = await setup();
    await call("POST", "/brain/proposals", { project: "me", path: "memory/me.md", text: "Short answers.", apply: true });
    const late = (await (await call("POST", "/brain/proposals", { project: "me", path: "memory/me.md", text: "Long answers." })).json()) as ProposeResponse;
    await call("POST", "/brain/proposals", { project: "me", path: "memory/me.md", text: "Short answers, with links.", apply: true });
    const res = await call("POST", `/brain/proposals/${late.proposal.id}/apply`);
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toMatch(/changed since/);
  });

  it("keeps each person's notes in their own folder, named by a hash and not by who they are", async () => {
    const { dir, call } = await setup();
    await call("POST", "/brain/proposals", { project: "me", path: "memory/me.md", text: "Ada's own.", apply: true });
    await call("POST", "/brain/proposals", { project: "me", path: "memory/me.md", text: "Bo's own.", apply: true }, "bo");
    const folders = await readdir(dir);
    expect(folders).toHaveLength(2);
    expect(folders.every((f) => /^[0-9a-f]{32}$/.test(f))).toBe(true);
    const mine = ((await (await call("GET", "/brain/notes?project=me")).json()) as BrainNotesResponse).notes;
    expect(mine.map((n) => n.text)).toEqual(["Ada's own."]);
    // The workspace's seed is Synapse's `<handle>-blank`, from the email's name.
    const seeds = await Promise.all(folders.map(async (f) => JSON.parse(await readFile(join(dir, f, "workspace", "workspace.json"), "utf8")).seed));
    expect(seeds.sort()).toEqual(["ada-lovelace-blank", "bo-lovelace-blank"]);
  });

  it("answers someone else's project as not found, and never reads its notes", async () => {
    const { call } = await setup();
    await call("POST", "/brain/proposals", { project: THEIRS, path: "notes/s.md", text: "Bo's secret plan.", apply: true }, "bo");
    expect((await call("GET", `/brain/notes?project=${THEIRS}`)).status).toBe(404);
    expect((await call("POST", "/brain/proposals", { project: THEIRS, path: "notes/s.md", text: "x" })).status).toBe(404);
    const answer = await (await call("POST", "/brain/context", { project: "me", question: "what is the secret plan" })).json();
    expect(answer.sources).toEqual([]);
  });

  it("refuses a bad note name and a bad scope plainly", async () => {
    const { call } = await setup();
    expect((await call("POST", "/brain/proposals", { project: P1, path: "../escape.md", text: "x" })).status).toBe(400);
    expect((await call("GET", "/brain/notes?project=nobody")).status).toBe(400);
  });

  it("cites the lines that answer, and says when a citation has gone stale", async () => {
    const { call } = await setup();
    await call("POST", "/brain/proposals", { project: P1, path: "notes/deploy.md", text: "# Deploys\n\nDeploys go through the helper on Unraid.", apply: true });
    const answer = await (await call("POST", "/brain/context", { project: P1, question: "which helper do deploys use" })).json();
    expect(answer.sources[0].lines).toEqual({ from: 3, to: 3 });
    const fresh = await (await call("POST", "/brain/stale", { citations: answer.sources })).json();
    expect(fresh.stale).toEqual([false]);
    await call("POST", "/brain/proposals", { project: P1, path: "notes/deploy.md", text: "Deploys go through CI.", apply: true });
    const after = await (await call("POST", "/brain/stale", { citations: answer.sources })).json();
    expect(after.stale).toEqual([true]);
  });

  it("says where a note's links go, what links to it, and what [[ could offer, only to its person", async () => {
    const { call } = await setup();
    const made = async (path: string, text: string) => ((await (await call("POST", "/brain/proposals", { project: P1, path, text, apply: true })).json()) as ProposeResponse).note!;
    const plan = await made("notes/plan.md", "Ship with [[deploy]] and [[gone]].");
    const deploy = await made("notes/deploy.md", "Run it.");
    const out = (await (await call("GET", `/brain/items/${plan.itemId}/links`)).json()) as BrainLinksResponse;
    expect(out.links.map((l) => l.to.map((t) => t.path))).toEqual([["notes/deploy.md"], []]);
    const back = (await (await call("GET", `/brain/items/${deploy.itemId}/links`)).json()) as BrainLinksResponse;
    expect(back.backlinks).toMatchObject([{ path: "notes/plan.md", line: 1, text: "Ship with deploy and gone." }]);
    const offered = (await (await call("GET", `/brain/suggest?project=${P1}&prefix=dep`)).json()) as BrainSuggestResponse;
    expect(offered.suggestions.map((s) => s.link)).toEqual(["deploy"]);
    expect((await call("GET", `/brain/items/${plan.itemId}/links`, undefined, "bo")).status).toBe(404);
    expect((await call("GET", `/brain/suggest?project=${P1}&prefix=dep`, undefined, "bo")).status).toBe(404);
  });
});
