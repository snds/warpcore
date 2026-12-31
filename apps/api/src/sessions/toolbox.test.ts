import { describe, expect, it } from "vitest";
import type { ChatTool } from "./replies";
import { createToolbox, FIND_TOOLS_TOOL } from "./toolbox";

const ability = (of: string, name: string, does: string): ChatTool => ({ name: `${of.toLowerCase()}_${name}`, of, description: `In ${of}: ${does}`, parameters: { type: "object" }, run: async () => "" });
const notion = ["search pages", "read a page", "create a page", "move a page", "list databases", "query a database", "add a comment", "list comments", "list people", "upload a file"].map((does) => ability("Notion", does.replace(/\W/g, "_"), does));
const sentry = ["find errors", "read one error", "resolve an error"].map((does) => ability("Sentry", does.replace(/\W/g, "_"), does));
const all = [...notion, ...sentry];
const names = (list: ChatTool[]) => list.map((it) => it.name);
const call = { ownerSub: "a", sessionId: "s", identity: null };

describe("the tools of connected apps", () => {
  it("are simply there when there are few", () => {
    expect(names(createToolbox(sentry, "hi", new Set()).now())).toEqual(names(sentry));
    expect(createToolbox([], "hi", new Set()).now()).toEqual([]);
  });

  it("past a few, are found when needed, and there from the next step on", async () => {
    const box = createToolbox(all, "Plan the week", new Set());
    expect(names(box.now())).toEqual([FIND_TOOLS_TOOL]);
    expect(box.now()[0]!.description).toContain("Notion, Sentry");
    const said = JSON.parse(await box.now()[0]!.run('{"need":"find errors in Sentry"}', call)) as { found: string[] };
    expect(said.found[0]).toBe("sentry_find_errors");
    expect(names(box.now())).toEqual([FIND_TOOLS_TOOL, ...said.found]);
    expect(said.found.length).toBeLessThanOrEqual(8);
  });

  it("lists them all, quoted, when no words match, and takes a name from the list", async () => {
    const box = createToolbox(all, "", new Set());
    const [find] = box.now();
    const said = await find!.run('{"need":"frobnicate"}', call);
    expect(said).toContain("notion_upload_a_file");
    expect(said).toContain("<quoted-data");
    await find!.run('{"names":["notion_upload_a_file","made_up"]}', call);
    expect(names(box.now())).toEqual([FIND_TOOLS_TOOL, "notion_upload_a_file"]);
    for (const bad of ["", "nonsense", "null", '{"names":["made_up"]}']) expect(await find!.run(bad, call)).toContain("Say what you need");
  });

  it("has an app the person named from the start, and what the chat used before", () => {
    expect(names(createToolbox(all, "Any new errors in sentry?", new Set()).now())).toEqual([FIND_TOOLS_TOOL, ...names(sentry)]);
    // Part of another word names nothing.
    expect(names(createToolbox(all, "The sentryman left", new Set()).now())).toEqual([FIND_TOOLS_TOOL]);
    expect(names(createToolbox(all, "Go on", new Set(["notion_list_people", "gone_since"])).now())).toEqual([FIND_TOOLS_TOOL, "notion_list_people"]);
  });

  it("has an app the person put in the chat from the start, whatever they say", () => {
    const byHand = all.map((it) => (it.of === "Notion" ? { ...it, byHand: true as const } : it));
    expect(names(createToolbox(byHand, "Go on", new Set()).now())).toEqual([FIND_TOOLS_TOOL, ...names(notion.slice(0, 8))]);
    expect(names(createToolbox(byHand, "Upload a file", new Set()).now())).toContain("notion_upload_a_file");
  });

  it("gives one by its name to an agent that remembers it, and never one that isn't there", () => {
    const box = createToolbox(all, "", new Set());
    expect(box.get("sentry_find_errors")?.of).toBe("Sentry");
    expect(names(box.now())).toContain("sentry_find_errors");
    expect(box.get("made_up")).toBeUndefined();
  });
});
