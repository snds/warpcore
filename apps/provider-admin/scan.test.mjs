import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scanHosts, scanNetwork } from "./server.mjs";

describe("look for computers", () => {
  it("looks on the /24 around each private hint, and never on a public, loopback or bad one", () => {
    const hosts = scanHosts(["http://192.168.1.20:11434", "10.0.5.0/24", "8.8.8.8", "127.0.0.1", "not a url", "host.docker.internal", ""]);
    assert.equal(hosts.filter((h) => h.startsWith("192.168.1.")).length, 254);
    assert.equal(hosts.filter((h) => h.startsWith("10.0.5.")).length, 254);
    assert.ok(hosts.includes("host.docker.internal"));
    assert.ok(!hosts.some((h) => h.startsWith("8.8.") || h.startsWith("127.")));
  });

  it("finds Ollama and LM Studio by their own model lists, and nothing else", async () => {
    const asked = [];
    const fetchFn = async (url) => {
      asked.push(url);
      if (url === "http://192.168.1.20:11434/api/tags") return Response.json({ models: [{ name: "llama3.1:8b" }, { name: "qwen2.5-coder:7b" }] });
      if (url === "http://192.168.1.30:1234/v1/models") return Response.json({ data: [{ id: "mistral-small" }, { id: "bad id with spaces" }] });
      if (url.startsWith("http://192.168.1.40")) return new Response("nope", { status: 404 });
      throw new TypeError("fetch failed");
    };
    const found = await scanNetwork(["192.168.1.30", "192.168.1.20", "192.168.1.40"], fetchFn);
    assert.deepEqual(found, [
      { host: "192.168.1.20", kind: "ollama", baseUrl: "http://192.168.1.20:11434/v1", models: ["llama3.1:8b", "qwen2.5-coder:7b"] },
      { host: "192.168.1.30", kind: "lmstudio", baseUrl: "http://192.168.1.30:1234/v1", models: ["mistral-small"] },
    ]);
    // Two fixed paths on two fixed ports, nothing more.
    assert.equal(asked.length, 6);
  });
});
