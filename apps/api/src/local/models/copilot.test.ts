import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, GatewayStream } from "../../gateway";
import { createCopilot, type CopilotParts } from "./copilot";
import { downloadCopilot } from "./copilot-program";
import { copilotStandIn } from "./copilot-stand-in";

const never = new AbortController().signal;
const hi: ChatMessage[] = [{ role: "system", content: "Be brief." }, { role: "user", content: "Hi" }];
let dir: string;
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "warpcore-copilot-"))));
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
const own = (...path: string[]) => join(dir, "own", ...path);
const there = (file: string) => access(file).then(() => true, () => false);
/** WAY and SEEN reach the stand-in as this process's own settings do. */
const copilot = (way = "ok", over: Partial<CopilotParts> = {}) => {
  vi.stubEnv("WAY", way);
  const file = copilotStandIn(dir);
  return createCopilot({ folder: own(), personHome: join(dir, "person"), parts: { own: async () => file, download: () => Promise.reject(new Error("no download")), ...over } });
};
const signedIn = async (way?: string) => {
  await mkdir(own("home"), { recursive: true });
  await Promise.all([writeFile(own("home", "config.json"), "{}"), writeFile(own("signed-in"), "")]);
  const it = copilot(way);
  await it.look();
  return it;
};
const read = async (stream: GatewayStream) => {
  let text = "";
  let usage: unknown = null;
  for await (const chunk of stream.chunks) {
    if ("text" in chunk) text += chunk.text;
    if ("usage" in chunk) usage = chunk.usage;
  }
  return { text, usage };
};

describe.runIf(process.platform !== "win32")("a GitHub Copilot plan on this computer", () => {
  it("answers a chat with nothing it can run, says how much was used, and keeps none of it", async () => {
    vi.stubEnv("SEEN", join(dir, "seen"));
    vi.stubEnv("GH_TOKEN", "x");
    const it = await signedIn();
    const reply = await it.stream("general", hi, never);
    expect(reply.model).toBe("copilot/gpt-test");
    expect(await read(reply)).toEqual({ text: "Be brief.\n\nYou have no tools of your own here: you can't run code, open files or search. Answer in text.|Hi\n\nTwo", usage: { inputTokens: 5, outputTokens: 2, costUsd: null } });
    const { made, env, args } = JSON.parse(await readFile(join(dir, "seen"), "utf8"));
    expect(made).toMatchObject({ model: "auto", systemMessage: { mode: "replace" }, tools: { availableTools: [] }, permissions: { mode: "manual", sandbox: { enabled: true, allowBypass: false } }, mcp: { servers: {} }, github: { telemetryEnabled: false }, enableConfigDiscovery: false });
    expect(args).toContain("--no-auto-update");
    // Not whoever `gh` or a token here is signed in as.
    expect(env).not.toHaveProperty("GH_TOKEN");
    expect(env).toMatchObject({ COPILOT_HOME: own("home"), GH_CONFIG_DIR: own("empty"), COPILOT_DISABLE_LOGIN_SHELL_ENV: "1" });
    await vi.waitFor(async () => expect(await readdir(own("home", "session-state"))).toEqual([]));
  });

  it("says what's left of the plan", async () => {
    expect(await (await signedIn()).left()).toMatchObject({ left: "known", limits: [{ period: "month", leftPercent: 75 }], extra: { on: false } });
  });

  it("hands over to the next provider at the plan's limit, or when something ran", async () => {
    for (const way of ["limit", "runs"]) await expect((await signedIn(way)).stream("general", hi, never), way).rejects.toThrow("gateway_error");
  });

  it("says no to anything it asks for, and stops when the person stops it", async () => {
    expect((await read(await (await signedIn("asks")).stream("general", hi, never))).text).toMatch(/refused$/);
    const stop = new AbortController();
    const reply = await (await signedIn("slow")).stream("general", hi, stop.signal);
    await expect(
      (async () => {
        for await (const _ of reply.chunks) stop.abort();
      })(),
    ).rejects.toThrow(/abort/i);
  });

  it("signs in by GitHub's page, and signs out when it's let go", async () => {
    const it = copilot();
    await it.look();
    expect(it.status().state).toBe("signed-out");
    expect(await it.forWork()).toBeNull();
    it.signIn();
    await vi.waitFor(() => expect(it.status()).toMatchObject({ state: "signing-in", signInUrl: "https://github.com/login/oauth/authorize?x=1" }));
    await vi.waitFor(() => expect(it.status()).toEqual({ state: "ready", signInUrl: null, failed: null, progress: null }));
    await it.signOut();
    expect(it.status().state).toBe("signed-out");
    expect(await there(own("home", "signed-out"))).toBe(true);
  });

  it("leaves the sign-in alone when the person's own Copilot uses it too", async () => {
    await mkdir(join(dir, "person", ".copilot"), { recursive: true });
    await writeFile(join(dir, "person", ".copilot", "config.json"), '{"lastLoggedInUser":{"login":"someone"}}');
    const it = await signedIn();
    await it.signOut();
    expect(it.status().state).toBe("signed-out");
    expect(await there(own("home", "signed-out"))).toBe(false);
  });

  it("doesn't count GitHub's own `gh` as a sign-in, and says when a sign-in was closed", async () => {
    expect((await signedIn("gh")).status().state).toBe("signed-out");
    await rm(own(), { recursive: true });
    const it = copilot("closed");
    it.signIn();
    await vi.waitFor(() => expect(it.status()).toMatchObject({ state: "signed-out", failed: "sign-in" }));
  });

  it("gets Copilot first when there is none, and says when it couldn't", async () => {
    let finish = () => {};
    const file = copilotStandIn(dir);
    const it = copilot("ok", {
      own: async () => null,
      download: async (_, { onProgress }) => {
        onProgress(0.4);
        await new Promise<void>((resolve) => (finish = resolve));
        return file;
      },
    });
    it.signIn();
    await vi.waitFor(() => expect(it.status()).toMatchObject({ state: "installing", progress: 0.4 }));
    finish();
    await vi.waitFor(() => expect(it.status().state).toBe("signing-in"));
    it.stop();
    const offline = copilot("ok", { own: async () => null });
    offline.signIn();
    await vi.waitFor(() => expect(offline.status()).toMatchObject({ state: "signed-out", failed: "install" }));
  });

  it("keeps only the published Copilot", async () => {
    const fetchFn = vi.fn(async () => new Response("not Copilot"));
    await expect(downloadCopilot(join(dir, "program"), { fetchFn, signal: never, onProgress: () => {} })).rejects.toThrow("isn't the published Copilot");
    expect(await readdir(join(dir, "program"))).toEqual([]);
  });
});
