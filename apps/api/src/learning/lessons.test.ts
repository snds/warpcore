import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createLessons } from "./lessons";
import { applied, changeIn } from "./names";

describe("what a rename teaches", () => {
  it("the project's name left out, one word for another, and how a word is written", () => {
    expect(changeIn("Warpcore settings layout", "Settings layout", "Warpcore")).toEqual({ swap: null });
    expect(changeIn("Color variables for buttons", "Color tokens for buttons", null)).toEqual({ swap: { from: "variables", to: "tokens" } });
    expect(changeIn("Adding Openui to chats", "Adding OpenUI to chats", null)).toEqual({ swap: { from: "Openui", to: "OpenUI" } });
  });
  it("nothing from a whole new name, a longer one, or a capital at the start", () => {
    expect(changeIn("Color variables", "Button review", null)).toBeNull();
    expect(changeIn("Color variables", "Color variables and spacing", null)).toBeNull();
    expect(changeIn("color variables", "Color variables", null)).toBeNull();
  });
  it("is applied without leaving words hanging, and never leaves an empty name", () => {
    expect(applied("Settings for Warpcore", { swap: null }, "Warpcore")).toBe("Settings");
    expect(applied("Warpcore: icon grid", { swap: null }, "Warpcore")).toBe("Icon grid");
    expect(applied("Warpcore", { swap: null }, "Warpcore")).toBe("Warpcore");
    expect(applied("Variables in Figma", { swap: { from: "variables", to: "tokens" } }, null)).toBe("Tokens in Figma");
  });
});

describe("lessons", () => {
  it("a name lesson holds after two chats, only for that person, and is kept", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "lessons-")), "lessons.json");
    const it = createLessons({ file });
    await it.renamed("sean", "c1", "Color variables", "Color tokens", null);
    await it.renamed("sean", "c1", "Color variables", "Color tokens", null);
    expect(await it.named("sean", "Spacing variables", null)).toBe("Spacing variables");
    await it.renamed("sean", "c2", "Type variables", "Type tokens", null);
    expect(await it.named("sean", "Spacing variables", null)).toBe("Spacing tokens");
    expect(await it.named("ana", "Spacing variables", null)).toBe("Spacing variables");
    await it.saved();
    expect(JSON.parse(await readFile(file, "utf8")).names).toHaveLength(1);
    const [lesson] = await createLessons({ file }).list("sean");
    expect(lesson).toMatchObject({ about: "names", swap: { from: "variables", to: "tokens" }, chats: 2, helped: 1 });
  });

  it("putting back what a lesson changed drops it, and so does Forget", async () => {
    const it = createLessons({ file: null });
    for (const c of ["c1", "c2"]) await it.renamed("sean", c, "Warpcore icons", "Icons", "Warpcore");
    expect(await it.named("sean", "Warpcore menus", "Warpcore")).toBe("Menus");
    await it.renamed("sean", "c3", "Menus", "Warpcore menus", "Warpcore");
    expect(await it.list("sean")).toEqual([]);
    for (const c of ["c1", "c2"]) await it.renamed("sean", c, "Color variables", "Color tokens", null);
    await it.forget("ana", (await it.list("sean"))[0]!.id);
    expect(await it.list("sean")).toHaveLength(1);
    await it.forget("sean", (await it.list("sean"))[0]!.id);
    expect(await it.list("sean")).toEqual([]);
  });

  it("a source the person added is a reminder for that kind only, and never for keys, wallets, or typing", async () => {
    const it = createLessons({ file: null });
    const says = "Trace Tool: Checks a project's files";
    expect(await it.fine("Trace Tool", [{ what: "documents", says }, { what: "documents", says }, { what: "wallet", says }])).toHaveLength(1);
    expect(await it.fine("Trace Tool", [{ what: "documents", says }])).toEqual([]);
    expect(await it.about("documents")).toMatchObject([{ says }]);
    expect(await it.about("browser")).toEqual([]);
    expect(await it.about("wallet")).toEqual([]);
    for (let n = 0; n < 9; n++) await it.fine("More", [{ what: "documents", says: `Tool ${n}` }]);
    expect(await it.about("documents")).toHaveLength(4);
  });
});
