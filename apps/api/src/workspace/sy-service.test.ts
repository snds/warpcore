import { createServer, type Server } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createWorkspaceContext } from "./context";
import { SY_API_VERSION, syServiceSource } from "./sy-service";

/** A stand-in for sy-service's local API, speaking its line protocol as `server.rs` and `api.rs` do. */
function fakeService(answer: (method: string, params: Record<string, unknown>) => { result?: unknown; error?: { code: number; message: string } }) {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const server: Server = createServer((socket) => {
    socket.setEncoding("utf8");
    let buffer = "";
    let greeted = false;
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let at: number;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const req = JSON.parse(buffer.slice(0, at)) as { id: number; method: string; params: Record<string, unknown> };
        buffer = buffer.slice(at + 1);
        calls.push({ method: req.method, params: req.params });
        let reply: { result?: unknown; error?: { code: number; message: string } };
        if (req.method === "hello") {
          greeted = req.params.api === SY_API_VERSION;
          reply = greeted ? { result: { api: 1, service: "0.0.0" } } : { error: { code: -32602, message: "this service speaks API version 1" } };
        } else if (!greeted) reply = { error: { code: -32600, message: "say hello first" } };
        else reply = answer(req.method, req.params);
        socket.write(`${JSON.stringify({ jsonrpc: "2.0", id: req.id, ...reply })}\n`);
      }
    });
  });
  const path = process.platform === "win32" ? `\\\\.\\pipe\\warpcore-test-${process.pid}-${Math.random().toString(36).slice(2)}` : join(mkdtempSync(join(tmpdir(), "sy-")), "service.sock");
  return { server, path, calls, listen: () => new Promise<void>((resolve) => server.listen(path, resolve)) };
}

let open: Server | null = null;
afterEach(() => {
  open?.close();
  open = null;
});

const ROUTE = { load_set: { matched: ["release-notes"], load: ["release-notes"], paths: ["03-skills/release-notes/SKILL.md", "missing.md"], suggest: [], lenses: [] }, hints: { lines: [], hits: [], unique: 0, any_layer0: true, followthrough: [] } };

describe("sy-service source", () => {
  it("says hello, routes the request, and reads each file", async () => {
    const fake = fakeService((method, params) => {
      if (method === "route") return { result: ROUTE };
      if (method === "file") return params.path === "missing.md" ? { result: { file: null, readonly: "not found" } } : { result: { file: { path: params.path, text: "# Release notes\n", ending: "\n", bom: false, hash: "h" }, readonly: null } };
      return { error: { code: -32601, message: "no such method" } };
    });
    open = fake.server;
    await fake.listen();
    const picked = await createWorkspaceContext(syServiceSource(fake.path)).pick("Write the release notes");
    expect(picked).toMatchObject({ state: "attached", skills: ["release-notes"], files: [{ path: "03-skills/release-notes/SKILL.md", tokens: 4 }], left: ["missing.md"] });
    expect(fake.calls.map((c) => c.method)).toEqual(["hello", "route", "hello", "file", "hello", "file"]);
    expect(fake.calls[1]!.params).toEqual({ request: "Write the release notes" });
  });

  it("is none when there's no workspace to route in", async () => {
    const fake = fakeService(() => ({ result: null }));
    open = fake.server;
    await fake.listen();
    expect((await createWorkspaceContext(syServiceSource(fake.path)).pick("anything")).state).toBe("none");
  });

  it("is locked when Synapse is", async () => {
    const fake = fakeService(() => ({ error: { code: -32001, message: "locked: unlock to see or change the workspace" } }));
    open = fake.server;
    await fake.listen();
    expect((await createWorkspaceContext(syServiceSource(fake.path)).pick("anything")).state).toBe("locked");
  });

  it("is unreachable with nothing listening", async () => {
    const path = process.platform === "win32" ? `\\\\.\\pipe\\warpcore-nobody-${process.pid}` : join(tmpdir(), `nobody-${process.pid}.sock`);
    expect((await createWorkspaceContext(syServiceSource(path)).pick("anything")).state).toBe("unreachable");
  });
});
