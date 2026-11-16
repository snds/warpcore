import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const script = join(dirname(fileURLToPath(import.meta.url)), "shots.mjs");
const run = (args, env = {}) => {
  const { SHOTS_SEAN_OUT: _unset, ...rest } = process.env;
  return spawnSync(process.execPath, [script, ...args], { env: { ...rest, ...env }, encoding: "utf8" });
};

// Only the refusals: they stop before the build, so these take no browser and no time.
describe("pnpm shots", () => {
  it("won't take Sean's pictures without a folder for them (Warpcore 9)", () => {
    const result = run(["--sean"]);
    expect(result.status).toBe(2);
    expect(result.stderr.trim()).toBe("--sean needs a folder: set SHOTS_SEAN_OUT or pass --out <folder>.");
  });

  it("refuses a size it doesn't know, and medium for Sean", () => {
    expect(run(["--sizes", "tiny"]).status).toBe(2);
    expect(run(["--sean", "--out", "x", "--sizes", "medium"]).stderr).toContain("Medium pictures never go to Sean's folder.");
  });
});
