import { describe, expect, it } from "vitest";
import type { BrainNote } from "./brain";
import { aliasesIn, noteLinks, noteName, wikiLinks, notePreview } from "./note-links";

const note = (path: string, text = ""): BrainNote => ({ itemId: `n:${path}`, projectId: null, kind: "note", path, text, version: 1, hash: "h" });

/** The cases Synapse's sy-index and the workspace's vault_links.py pass, so the three can't drift apart unseen. */
describe("reading links", () => {
  it("reads every form, with its line and places", () => {
    const text = "a [[x#H 1|X]] b ![[img.png]] `[[code]]`\n```\n[[fenced]]\n```\n| [[t/README\\|t]] |\n[[n#^b1]] [[n#A#B]] [[#here]] [[<name>]]";
    const links = wikiLinks(text);
    expect(links.map((l) => l.target)).toEqual(["x", "img.png", "t/README", "n", "n", ""]);
    expect(links[0]).toMatchObject({ heading: "H 1", alias: "X", line: 1, embed: false });
    expect(links[1]!.embed).toBe(true);
    expect(links[2]).toMatchObject({ alias: "t", line: 5 });
    expect(links[3]).toMatchObject({ block: "b1", heading: null, line: 6 });
    expect(links[4]!.heading).toBe("B");
    expect(text.slice(links[0]!.from, links[0]!.to)).toBe("[[x#H 1|X]]");
    for (const l of links) expect(text.slice(l.targetFrom, l.targetTo)).toBe(l.target);
  });

  it("counts aliases only in frontmatter", () => {
    expect(aliasesIn('---\naliases: [a, "b c", ]\n---\n')).toEqual(["a", "b c"]);
    expect(aliasesIn("---\r\nname: x\r\naliases:\r\n  - a\r\n  - 'b'\r\n---\r\n")).toEqual(["a", "b"]);
    expect(aliasesIn("# Spec\n```yaml\naliases:\n  - ds\n```\n")).toEqual([]);
  });

  it("names a note as links do", () => {
    expect(["a/note.md", ".gitignore", "a.tar.gz", "s/x/SKILL.md"].map(noteName)).toEqual(["note", ".gitignore", "a.tar", "x"]);
  });
});

describe("where links go", () => {
  const links = noteLinks([
    note("03-skills/ds/SKILL.md", "---\naliases: [design-system]\n---\n"),
    note("a/note.md"),
    note("b/note.md"),
    note("_archive/old.md"),
    note("_archive/page.md"),
    note("page.md"),
  ]);
  const paths = (target: string, source: string) => links.resolve(target, source).map((n) => n.path);

  it("goes by path, then name, and never guesses", () => {
    expect(paths("ds", "page.md")).toEqual(["03-skills/ds/SKILL.md"]);
    expect(paths("design-system", "page.md")).toEqual(["03-skills/ds/SKILL.md"]);
    expect(paths("a/note", "page.md")).toEqual(["a/note.md"]);
    expect(paths("old", "page.md")).toEqual(["_archive/old.md"]);
    expect(paths("page", "a/note.md")).toEqual(["page.md"]);
    expect(paths("note", "b/other.md")).toEqual(["b/note.md"]);
    expect(paths("note", "page.md")).toEqual(["a/note.md", "b/note.md"]);
    expect(paths("gone", "page.md")).toEqual([]);
  });

  it("shows a backlink's line as words", () => {
    const from = note("log.md", "# Log\n\n- [x] Moved to [[page|the page]] and `[[page]]`");
    const page = note("page.md");
    expect(noteLinks([from, page]).backlinks(page)).toEqual([{ itemId: "n:log.md", projectId: null, path: "log.md", line: 3, text: "Moved to the page and `page`" }]);
  });

  it("ranks a name's start over its middle, and an archive last", () => {
    const found = noteLinks([note("_archive/plan.md"), note("floorplan.md"), note("the plan.md"), note("planning.md"), note("plans/x.md")]).suggest("plan");
    expect(found.map((s) => s.path)).toEqual(["planning.md", "the plan.md", "floorplan.md", "plans/x.md", "_archive/plan.md"]);
  });
});

describe("notePreview", () => {
  const text = "---\naliases: [x]\n---\n# Plan\n\nShip the [[board|big board]] on **Friday**.\n\n## Next steps\n- Back up first\n- Then deploy ^go\n\n## Empty\n";
  it("opens with the note's first words, past its frontmatter and title", () => expect(notePreview(text)).toBe("Ship the big board on **Friday**."));
  it("opens with a heading's section, whatever its case", () => expect(notePreview(text, { heading: "next  Steps" })).toBe("Back up first Then deploy ^go"));
  it("shows the marked block without its mark", () => expect(notePreview(text, { block: "go" })).toBe("Then deploy"));
  it("falls back to the opening when the heading is gone", () => expect(notePreview(text, { heading: "Gone" })).toBe("Ship the big board on **Friday**."));
  it("is empty for an empty note", () => expect(notePreview("")).toBe(""));
});
