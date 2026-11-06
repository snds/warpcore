import { describe, expect, it } from "vitest";
import { assetsIn } from "./new-version";

describe("assetsIn", () => {
  it("counts the script and the stylesheet, however their attributes are ordered", () => {
    const html = `<script type="module" crossorigin src="/assets/index-a.js"></script><link rel="stylesheet" crossorigin href="/assets/index-b.css"><link href="/assets/other-c.css" rel="stylesheet">`;
    expect(assetsIn(html)).toBe("/assets/index-a.js,/assets/index-b.css,/assets/other-c.css");
  });

  it("leaves out files only listed to preload, which the running page never has as scripts", () => {
    const html = `<script type="module" src="/assets/index-a.js"></script><link rel="modulepreload" crossorigin href="/assets/runtime-z.js"><link rel="stylesheet" href="/assets/index-b.css">`;
    expect(assetsIn(html)).toBe("/assets/index-a.js,/assets/index-b.css");
  });

  it("finds nothing in a page that isn't ours, such as a sign-in form", () => {
    expect(assetsIn(`<html><script src="https://example.com/x.js"></script></html>`)).toBe("");
  });
});
