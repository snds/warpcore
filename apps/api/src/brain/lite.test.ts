import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bytesToHex } from "@noble/hashes/utils";
import { blake3 } from "@noble/hashes/blake3";
import { BRAIN_CONTRACT } from "@warpcore/contracts";
import { createLiteBrain, nodeId } from "./lite";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function make(projects = [{ id: "p1", folder: "p1" }, { id: "p2", folder: "p2" }]) {
  const root = await mkdtemp(join(tmpdir(), "lite-brain-"));
  roots.push(root);
  return { root, brain: createLiteBrain({ root, projects: async () => projects, seed: "ada-blank" }) };
}

/** T2.3: the same contract the reference provider passes. */
describe("the lite brain passes the brain contract (T2.3, TX11)", () => {
  for (const check of BRAIN_CONTRACT) {
    it(check.name, async () => {
      await check.run(async () => (await make()).brain);
    });
  }
});

describe("renaming in the lite brain", () => {
  it("moves a file it didn't make, gives it its id, and puts every byte back", async () => {
    const { root, brain } = await make();
    await mkdir(join(root, "p1/notes"), { recursive: true });
    await writeFile(join(root, "p1/notes/plan.md"), "# Plan");
    await writeFile(join(root, "p1/home.md"), "---\nid: n-4444aaaa\ntitle: Home\n---\nSee [[plan]].");
    const plan = (await brain.notes("p1")).find((n) => n.path === "notes/plan.md")!;
    const proposal = await brain.rename(plan.itemId, "work/road-map.md");
    const moved = await brain.apply(proposal.id);
    expect(moved).toMatchObject({ itemId: plan.itemId, path: "work/road-map.md", text: "# Plan" });
    expect(await readFile(join(root, "p1/work/road-map.md"), "utf8")).toBe(`---\nid: ${plan.itemId}\n---\n\n# Plan`);
    expect(await readFile(join(root, "p1/home.md"), "utf8")).toBe("---\nid: n-4444aaaa\ntitle: Home\n---\nSee [[road-map]].");
    await expect(readFile(join(root, "p1/notes/plan.md"))).rejects.toThrow();
    await brain.undo(proposal.id);
    expect(await readFile(join(root, "p1/notes/plan.md"), "utf8")).toBe("# Plan");
    expect(await readFile(join(root, "p1/home.md"), "utf8")).toBe("---\nid: n-4444aaaa\ntitle: Home\n---\nSee [[plan]].");
  });

  it("won't undo over an edit made since, or leave its folder", async () => {
    const { root, brain } = await make();
    const note = await brain.apply((await brain.propose({ projectId: "p1", path: "a.md", after: "One" })).id);
    await expect(brain.rename(note.itemId, "../p2/a.md")).rejects.toMatchObject({ code: "bad_path" });
    const proposal = await brain.rename(note.itemId, "b.md");
    await brain.apply(proposal.id);
    await writeFile(join(root, "p1/b.md"), "Edited by hand");
    await expect(brain.undo(proposal.id)).rejects.toMatchObject({ code: "changed" });
    expect(await readFile(join(root, "p1/b.md"), "utf8")).toBe("Edited by hand");
  });
});

describe("the lite brain keeps Synapse's names (D18)", () => {
  it("uses BLAKE3 as Synapse does", () => {
    // BLAKE3's published hash of empty input.
    expect(bytesToHex(blake3(new Uint8Array()))).toBe("af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262");
  });

  it("mints ids in Synapse's shape, the same for the same path, and writes them as Synapse's Create does", async () => {
    const { root, brain } = await make();
    expect(nodeId("ada-blank", "AGENTS.md")).toMatch(/^n-[0-9abcdefghjkmnpqrstvwxyz]{8}$/);
    expect(nodeId("ada-blank", "AGENTS.md")).toBe(nodeId("ada-blank", "AGENTS.md"));
    const note = await brain.apply((await brain.propose({ projectId: null, path: "06-context/memory/likes.md", after: "Short answers." })).id);
    expect(note.itemId).toBe(nodeId("ada-blank", "06-context/memory/likes.md"));
    expect(note.kind).toBe("memory");
    expect(note.text).toBe("Short answers.");
    const file = await readFile(join(root, "workspace/06-context/memory/likes.md"), "utf8");
    expect(file).toBe(`---\nid: ${note.itemId}\n---\n\nShort answers.`);
  });

  it("names a project's note by where Synapse keeps it, and lays the note in the project's own folder (D19)", async () => {
    const { root, brain } = await make([{ id: "p1", folder: "warpcore" }]);
    const note = await brain.apply((await brain.propose({ projectId: "p1", path: "SESSION-STATE.md", after: "# Baton" })).id);
    expect(note.itemId).toBe(nodeId("ada-blank", "07-projects/warpcore/SESSION-STATE.md"));
    expect(note.kind).toBe("baton");
    await expect(readFile(join(root, "warpcore/SESSION-STATE.md"), "utf8")).resolves.toContain("# Baton");
  });

  it("keeps an id already in a file, even after the file moves, and keeps other frontmatter", async () => {
    const { root, brain } = await make();
    await mkdir(join(root, "workspace/06-context/decisions"), { recursive: true });
    await writeFile(join(root, "workspace/06-context/decisions/moved.md"), "---\nid: n-4444aaaa\ntype: decision\n---\n\nUse files.");
    const [note] = await brain.notes(null);
    expect(note!.itemId).toBe("n-4444aaaa");
    expect(note!.kind).toBe("decision");
    const proposal = await brain.propose({ projectId: null, path: "06-context/decisions/moved.md", after: "---\ntype: decision\n---\n\nUse files, synced." });
    const after = await brain.apply(proposal.id);
    expect(after.itemId).toBe("n-4444aaaa");
    expect(await readFile(join(root, "workspace/06-context/decisions/moved.md"), "utf8")).toBe("---\nid: n-4444aaaa\ntype: decision\n---\n\nUse files, synced.");
    expect((await brain.undo(proposal.id))!.text).toBe("---\ntype: decision\n---\n\nUse files.");
  });

  it("reads the seed from workspace.json, and writes one when there is none", async () => {
    const { root, brain } = await make();
    await brain.nameItem(null, "README.md");
    const made = JSON.parse(await readFile(join(root, "workspace/workspace.json"), "utf8")) as { id: string; seed: string };
    expect(made).toMatchObject({ seed: "ada-blank", id: nodeId("ada-blank", "workspace.json") });
  });
});

describe("the lite brain stays in its folders", () => {
  it("refuses paths that leave the folder or reach a hidden one", async () => {
    const { brain } = await make();
    for (const path of ["../p2/x.md", "/etc/x.md", "a/../../x.md", ".warpcore/brain/x.md", "notes\\x.md", "notes/x.txt", "notes//x.md"]) {
      await expect(brain.propose({ projectId: "p1", path, after: "x" }), path).rejects.toThrow(/bad_path/);
    }
  });

  it("refuses a link that points out of the folder", async () => {
    const { root, brain } = await make();
    await mkdir(join(root, "p1"), { recursive: true });
    await mkdir(join(root, "elsewhere"), { recursive: true });
    await symlink(join(root, "elsewhere"), join(root, "p1/out"));
    await expect(brain.propose({ projectId: "p1", path: "out/x.md", after: "x" })).rejects.toThrow(/bad_path/);
  });

  it("refuses a project it doesn't know, and never treats the workspace as a project", async () => {
    const { brain } = await make([{ id: "w", folder: "workspace" }]);
    await expect(brain.notes("nope")).rejects.toThrow(/not_found/);
    await expect(brain.notes("w")).rejects.toThrow(/not_found/);
  });

  it("skips cloned repos, tools' folders and hidden folders when listing notes", async () => {
    const { root, brain } = await make();
    const at = (p: string) => join(root, "p1", p);
    await mkdir(at("app/.git"), { recursive: true });
    await mkdir(at("node_modules/x"), { recursive: true });
    await mkdir(at(".cache"), { recursive: true });
    await mkdir(at("notes"), { recursive: true });
    await writeFile(at("app/README.md"), "repo");
    await writeFile(at("node_modules/x/README.md"), "dep");
    await writeFile(at(".cache/a.md"), "hidden");
    await writeFile(at("notes/plan.md"), "plan");
    expect((await brain.notes("p1")).map((n) => n.path)).toEqual(["notes/plan.md"]);
  });
});

describe("the lite brain and edits made outside Warpcore", () => {
  it("counts a hand edit as a version, marks old citations stale, and Undo still restores the text it replaced", async () => {
    const { root, brain } = await make();
    const first = await brain.apply((await brain.propose({ projectId: "p1", path: "notes/cap.md", after: "Cap is $10." })).id);
    const cited = (await brain.context({ question: "what is the cap", projectId: "p1" })).sources[0]!;
    const file = join(root, "p1/notes/cap.md");
    await writeFile(file, (await readFile(file, "utf8")).replace("$10", "$15"));
    const now = (await brain.resolve(first.itemId))!;
    expect(now.text).toBe("Cap is $15.");
    expect(now.version).toBe(first.version + 1);
    expect(now.hash).not.toBe(cited.hash);
    const proposal = await brain.propose({ projectId: "p1", path: "notes/cap.md", after: "Cap is $20." });
    expect(proposal.before).toBe("Cap is $15.");
    await brain.apply(proposal.id);
    expect((await brain.undo(proposal.id))!.text).toBe("Cap is $15.");
  });

  it("cites the paragraph that answers, with its lines", async () => {
    const { brain } = await make();
    await brain.apply((await brain.propose({ projectId: "p1", path: "notes/deploy.md", after: "# Notes\n\nUnrelated words here.\n\nDeploys run through the helper.\nThen the drill." })).id);
    const [source] = (await brain.context({ question: "how do deploys run", projectId: "p1" })).sources;
    expect(source!.lines).toEqual({ from: 5, to: 6 });
    expect(source!.text).toBe("Deploys run through the helper.\nThen the drill.");
  });

  it("keeps proposals across a restart", async () => {
    const { root } = await make();
    const projects = async () => [{ id: "p1", folder: "p1" }];
    const proposal = await createLiteBrain({ root, projects, seed: "ada-blank" }).propose({ projectId: "p1", path: "notes/a.md", after: "A" });
    const note = await createLiteBrain({ root, projects, seed: "ada-blank" }).apply(proposal.id);
    expect(note.text).toBe("A");
  });
});
