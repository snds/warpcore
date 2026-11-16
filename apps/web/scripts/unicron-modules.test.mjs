import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CSS_FILE, usedModules } from "./unicron-modules.mjs";

// The lean stylesheet entry (Unicron 103) makes classes only for the modules it names. One the code uses and the
// file leaves out would draw unstyled, so the file must name exactly what the code imports.
describe("src/unicron.css", () => {
  it("names every @unicron/ui module the app imports, and nothing else", () => {
    const named = /\/\* Modules: (.*) \*\//.exec(readFileSync(CSS_FILE, "utf8"))?.[1].split(", ") ?? [];
    const used = usedModules();
    expect(used.length).toBeGreaterThan(20);
    expect(named, "run `node apps/web/scripts/unicron-modules.mjs write`").toEqual(used);
  });
});
