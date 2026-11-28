import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAIN_WIRE, brainOpenApi } from "@warpcore/contracts";

const FILE = resolve(import.meta.dirname, "../../../../docs/brain/openapi.json");
const text = () => `${JSON.stringify(brainOpenApi(), null, 2)}\n`;

describe("the brain calls as OpenAPI (landscape pick 8)", () => {
  it("matches docs/brain/openapi.json (WRITE_BRAIN_OPENAPI=1 pnpm test (in apps/api) rewrites it)", () => {
    if (process.env.WRITE_BRAIN_OPENAPI === "1") writeFileSync(FILE, text());
    expect(readFileSync(FILE, "utf8")).toBe(text());
  });

  it("has every call, with the schemas Warpcore checks", () => {
    const doc = brainOpenApi();
    expect(Object.keys(doc.paths).sort()).toEqual(["/v1/about", ...Object.keys(BRAIN_WIRE).map((c) => `/v1/${c}`)].sort());
    const context = (doc.paths["/v1/context"] as { post: { requestBody: { content: Record<string, { schema: { required?: string[] } }> } } }).post;
    expect(context.requestBody.content["application/json"]!.schema.required).toEqual(expect.arrayContaining(["person", "question"]));
    const apply = doc.paths["/v1/apply"] as { post: { description?: string } };
    expect(apply.post.description).toContain("read_only");
  });
});
