import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { customerScrubber } from "@warpcore/monitor";
import { afterEach, describe, expect, it } from "vitest";
import { createWorkspaceContext } from "./context";
import { syRemoteSource } from "./sy-remote";

const TOKEN = "t".repeat(40);

/** A stand-in for Synapse's remote context, answering as `remote.rs` does. */
async function fakeRemote(answer: (request: string) => { status: number; body: unknown }) {
  const seen: { auth: string | undefined; path: string | undefined; method: string | undefined; request: string }[] = [];
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const request = (JSON.parse(raw || "{}") as { request?: string }).request ?? "";
      seen.push({ auth: req.headers.authorization, path: req.url, method: req.method, request });
      const out = req.headers.authorization === `Bearer ${TOKEN}` ? answer(request) : { status: 401, body: { error: "token" } };
      res.writeHead(out.status, { "content-type": "application/json" }).end(JSON.stringify(out.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  open = server;
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, seen };
}

let open: Server | null = null;
afterEach(() => {
  open?.close();
  open = null;
});

const ATTACHED = {
  state: "attached",
  skills: ["release-notes"],
  files: [{ path: "03-skills/release-notes/SKILL.md", tokens: 4, text: "# Release notes\n" }],
  left: ["03-skills/big/SKILL.md"],
  withheld: 2,
};

describe("Synapse remote context", () => {
  it("asks once, with the token, and keeps what came", async () => {
    const remote = await fakeRemote(() => ({ status: 200, body: ATTACHED }));
    const picked = await createWorkspaceContext(syRemoteSource({ url: remote.url, token: TOKEN })).pick("Write the release notes");
    expect(picked).toMatchObject({ state: "attached", skills: ["release-notes"], files: [{ path: "03-skills/release-notes/SKILL.md", tokens: 4 }], left: ["03-skills/big/SKILL.md"] });
    expect(picked.text["03-skills/release-notes/SKILL.md"]).toBe("# Release notes\n");
    expect(remote.seen).toEqual([{ auth: `Bearer ${TOKEN}`, path: "/v1/context", method: "POST", request: "Write the release notes" }]);
  });

  it("scrubs every file before it's kept", async () => {
    const remote = await fakeRemote(() => ({ status: 200, body: { ...ATTACHED, files: [{ path: "a.md", tokens: 9, text: "Call Acme at jane@example.org" }] } }));
    const source = syRemoteSource({ url: remote.url, token: TOKEN, clean: customerScrubber(["Acme"]) });
    const picked = await createWorkspaceContext(source).pick("anything");
    expect(picked.text["a.md"]).toBe("Call [customer:term] at [customer:email]");
  });

  it("is none when nothing matched", async () => {
    const remote = await fakeRemote(() => ({ status: 200, body: { state: "none", skills: [], files: [], left: [], withheld: 0 } }));
    expect((await createWorkspaceContext(syRemoteSource({ url: remote.url, token: TOKEN })).pick("anything")).state).toBe("none");
  });

  it("is locked when Synapse is", async () => {
    const remote = await fakeRemote(() => ({ status: 423, body: { state: "locked" } }));
    expect((await createWorkspaceContext(syRemoteSource({ url: remote.url, token: TOKEN })).pick("anything")).state).toBe("locked");
  });

  it("is unreachable with the wrong token, or with the PC off", async () => {
    const remote = await fakeRemote(() => ({ status: 200, body: ATTACHED }));
    expect((await createWorkspaceContext(syRemoteSource({ url: remote.url, token: "wrong".repeat(8) })).pick("anything")).state).toBe("unreachable");
    open?.close();
    expect((await createWorkspaceContext(syRemoteSource({ url: remote.url, token: TOKEN })).pick("anything")).state).toBe("unreachable");
  });

  it("drops what isn't text it can use", async () => {
    const remote = await fakeRemote(() => ({ status: 200, body: { state: "attached", skills: ["a", 3], files: [{ path: "a.md" }, { path: "b.md", text: "B" }, null], left: "x" } }));
    const picked = await createWorkspaceContext(syRemoteSource({ url: remote.url, token: TOKEN })).pick("anything");
    expect(picked).toMatchObject({ state: "attached", skills: ["a"], files: [{ path: "b.md" }], left: [] });
  });
});
