import { describe, expect, it } from "vitest";
import { askFormTool } from "./ask-form-tool";

describe("ask form tool", () => {
  const tool = askFormTool();

  it("offers the catalog's fields as its parameters", () => {
    const params = tool.parameters as { required: string[]; properties: { fields: { items: { oneOf?: unknown[]; anyOf?: unknown[] } } } };
    expect(params.required).toEqual(expect.arrayContaining(["title", "fields"]));
    const kinds = JSON.stringify(params.properties.fields.items);
    for (const kind of ["text", "select", "radio", "checkbox", "toggle", "choice"]) expect(kinds).toContain(`"${kind}"`);
    expect(JSON.stringify(params)).not.toContain("$schema");
  });

  it("says it showed a usable form, and keeps it", async () => {
    const args = JSON.stringify({ title: "Reminder", fields: [{ kind: "text", id: "when", label: "When" }] });
    expect(JSON.parse(await tool.run(args, { ownerSub: "a", sessionId: "s", identity: null }))).toMatchObject({ shown: true, fields: 1 });
    expect(tool.keepCall?.(args)).toBe(true);
  });

  it("refuses nonsense, and keeps nothing", async () => {
    for (const args of ["not json", "{}", JSON.stringify({ title: "x", fields: [{ kind: "colorpicker", id: "c", label: "Color" }] })]) {
      expect(JSON.parse(await tool.run(args, { ownerSub: "a", sessionId: "s", identity: null }))).toMatchObject({ shown: false });
      expect(tool.keepCall?.(args)).toBe(false);
    }
  });
});
