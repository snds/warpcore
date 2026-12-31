import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createUpkeep } from "./upkeep";

let base: string;
const file = () => join(base, "upkeep-settings.json");
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "warpcore-upkeep-"));
  await mkdir(join(base, "lib", "current", "09-tools"), { recursive: true });
  await writeFile(join(base, "lib", "current", "09-tools", "upkeep.py"), "");
});
afterEach(() => rm(base, { recursive: true, force: true }));

it("has nothing to say, and saves nothing, where no upkeep is set up", async () => {
  await rm(join(base, "lib"), { recursive: true });
  const upkeep = createUpkeep(base);
  expect(await upkeep.network()).toBeNull();
  expect(await upkeep.change({ github: false })).toBeNull();
  expect(await readdir(base)).toEqual([]);
});

it("reads the switches as upkeep does", async () => {
  const upkeep = createUpkeep(base);
  const off = { github: false, trackers: false };
  expect(await upkeep.network()).toEqual({ github: true, trackers: true });
  for (const [text, network] of [
    ['{"network":{"github":false}}', { github: false, trackers: true }],
    ['{"network":{"github":"no"}}', off],
    ['{"network":[]}', off],
    ["{}", off],
    ["not json", off],
  ] as const) {
    await writeFile(file(), text);
    expect(await upkeep.network(), text).toEqual(network);
  }
});

it("changes one switch, keeps the rest of the file, and loses neither of two quick changes", async () => {
  await writeFile(file(), '{"schema_version":1,"other":"kept","network":{"github":true,"trackers":true}}');
  const upkeep = createUpkeep(base);
  await Promise.all([upkeep.change({ github: false }), upkeep.change({ trackers: false })]);
  expect(JSON.parse(await readFile(file(), "utf8"))).toEqual({ schema_version: 1, other: "kept", network: { github: false, trackers: false } });
  expect(await upkeep.change({ github: true })).toEqual({ github: true, trackers: false });
  expect((await readdir(base)).sort()).toEqual(["lib", "upkeep-settings.json"]);
});
