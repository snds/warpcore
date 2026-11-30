import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFolderContext, folderSource, scoreOf, termsOf } from "./context-search";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "context-search-"));
  await mkdir(join(root, "briefs"));
  await mkdir(join(root, ".git"));
  await writeFile(join(root, "context.md"), "Project about invoices and billing.");
  await writeFile(join(root, "briefs", "billing-flow.md"), "The billing flow: invoices, refunds, invoices again.");
  await writeFile(join(root, "notes.txt"), "Nothing related here.");
  await writeFile(join(root, ".git", "billing.md"), "hidden");
  await writeFile(join(root, "logo.png"), "billing");
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("context search", () => {
  it("keeps the words worth searching for", () => {
    expect(termsOf("Fix the billing flow, and the invoices for it")).toEqual(["fix", "billing", "flow", "invoices"]);
  });

  it("counts a term in the path more than in the text", () => {
    expect(scoreOf("billing.md", "", ["billing"])).toBeGreaterThan(scoreOf("a.md", "billing", ["billing"]));
  });

  it("ranks the folder's text files and skips dot folders and other files", async () => {
    const routed = await folderSource(root).route("update the billing invoices");
    expect(routed.paths).toEqual(["briefs/billing-flow.md", "context.md"]);
  });

  it("gives a task the best files, none on no match, and no chip without a folder", async () => {
    const context = createFolderContext(async (at) => (at.sessionId === "s1" ? root : null), { maxFiles: 1, maxChars: 10_000, timeoutMs: 2_000 });
    const picked = await context.pick("billing", { sub: "u", sessionId: "s1" });
    expect(picked).toMatchObject({ state: "attached", files: [{ path: "briefs/billing-flow.md" }], left: ["context.md"] });
    expect(await context.pick("billing", { sub: "u", sessionId: "s2" })).toBeNull();
    expect(await context.pick("billing")).toBeNull();
    expect((await context.pick("weather", { sub: "u", sessionId: "s1" }))?.state).toBe("none");
  });
});
