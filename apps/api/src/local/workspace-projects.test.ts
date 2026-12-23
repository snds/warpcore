import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import { memoryProfiles } from "../profiles";
import { createContextFolders } from "../projects/context-folder";
import { createProjectStore } from "../projects/store";
import { LOCAL_IDENTITY } from "./door";
import { nameThePerson, personName, photoIn, picturePerson, withoutNotes } from "./person";
import type { SeenRepo } from "./tools/tools";
import { createWorkspaceProjects } from "./workspace-projects";

const SUB = LOCAL_IDENTITY.sub;
let home = "";
let db: Db;

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "wc-home-"));
  const put = (path: string, text: string) => {
    mkdirSync(join(home, path, ".."), { recursive: true });
    writeFileSync(join(home, path), text);
  };
  put("workspace/07-projects/32-warpcore/SESSION-STATE.md", "# State\n");
  put("workspace/07-projects/12-game/AGENTS.md", "Code lives in https://github.com/ana/legion.git.\n");
  put("workspace/07-projects/40-both/README.md", "Uses ana/legion and ana/warpcore.\n");
  put("workspace/07-projects/41-near/README.md", "See ana/legion-tools.\n");
  put("workspace/07-projects/50-portal/README.md", "# Portal\n");
  put("workspace/07-projects/_template/README.md", "# Template\n");
  put("Projects/warpcore/.git/refs/remotes/origin/HEAD", "ref: refs/remotes/origin/trunk\n");
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
  db = drizzle(client) as unknown as Db;
}, 60_000);
afterAll(() => rmSync(home, { recursive: true, force: true }));

const repos = (): SeenRepo[] => [
  { repo: "ana/warpcore", dir: join(home, "Projects/warpcore"), kind: "personal" },
  { repo: "ana/legion", dir: join(home, "Projects/legion"), kind: "personal" },
  { repo: "acme/portal", dir: join(home, "Work/portal"), kind: "work" },
];

describe("a workspace's projects, offered on Home", () => {
  it("finds each one's repo and notes, adds the ones picked, and never twice", async () => {
    const store = createProjectStore(db);
    const workspaceDir = join(home, "workspace");
    const projects = createWorkspaceProjects({ store, contexts: createContextFolders({ root: null, workspaceDir }), workspaceDir, repos: async () => repos(), home });
    expect(await projects.list(SUB)).toEqual([
      { folder: "07-projects/12-game", name: "game", repo: { name: "ana/legion", folder: join("~", "Projects/legion") }, notes: false, work: false },
      { folder: "07-projects/32-warpcore", name: "warpcore", repo: { name: "ana/warpcore", folder: join("~", "Projects/warpcore") }, notes: true, work: false },
      // Two repos named is no answer, and neither is one that only starts the same.
      { folder: "07-projects/40-both", name: "both", repo: null, notes: false, work: false },
      { folder: "07-projects/41-near", name: "near", repo: null, notes: false, work: false },
      { folder: "07-projects/50-portal", name: "portal", repo: { name: "acme/portal", folder: join("~", "Work/portal") }, notes: false, work: true },
    ]);

    const left = await projects.add(SUB, ["07-projects/32-warpcore", "07-projects/50-portal", "07-projects/none"]);
    expect(left.map((it) => it.name)).toEqual(["game", "both", "near"]);
    await projects.add(SUB, ["07-projects/32-warpcore"]);
    const made = await store.list(SUB);
    expect(made.map((it) => [it.name, it.partition, it.contextPath, it.repos, it.defaultRepo])).toEqual([
      ["portal", "work", "07-projects/50-portal", [{ remote: "https://github.com/acme/portal", baseRef: "main" }], "https://github.com/acme/portal"],
      ["warpcore", "personal", "07-projects/32-warpcore", [{ remote: "https://github.com/ana/warpcore", baseRef: "trunk" }], "https://github.com/ana/warpcore"],
    ]);
  });

  it("offers nothing without a workspace", async () => {
    const projects = createWorkspaceProjects({ store: createProjectStore(db), contexts: createContextFolders({ root: null, workspaceDir: null }), workspaceDir: null, repos: async () => [] });
    expect(await projects.list(SUB)).toEqual([]);
  });
});

describe("what the app calls the person", () => {
  const says = (said: string, platform: NodeJS.Platform = "darwin", login = "ana") => personName({ ask: async () => said, login, platform });

  it("uses the account's full name, and nothing that isn't one", async () => {
    expect(await says("Ana Ruiz\n")).toBe("Ana Ruiz");
    expect(await says("ana:x:1000:1000:Ana Ruiz,,,:/home/ana:/bin/bash", "linux")).toBe("Ana Ruiz");
    expect(await says("ana\n")).toBeNull();
    expect(await says("root:x:0:0:root:/root:/bin/bash", "linux", "root")).toBeNull();
    expect(await says("", "win32")).toBeNull();
  });

  it("never writes over a name the person gave", async () => {
    const profiles = memoryProfiles();
    await nameThePerson(profiles, async () => "Ana Ruiz");
    expect(await profiles.get(SUB)).toEqual({ name: "Ana Ruiz" });
    await profiles.put(SUB, { name: "Annie" });
    await nameThePerson(profiles, async () => "Ana Ruiz");
    expect(await profiles.get(SUB)).toEqual({ name: "Annie" });
  });

  it("takes the account's picture once, and never over the person's own choice", async () => {
    const [mac, own] = ["data:image/jpeg;base64,bWFj", "data:image/png;base64,b3du"];
    const profiles = memoryProfiles();
    await profiles.put(SUB, { name: "Annie" });
    await picturePerson(db, profiles, async () => mac);
    expect(await profiles.get(SUB)).toEqual({ name: "Annie", image: mac });
    // Removed since: it stays removed.
    await profiles.put(SUB, { name: "Annie" });
    await picturePerson(db, profiles, async () => mac);
    expect(await profiles.get(SUB)).toEqual({ name: "Annie" });

    await db.delete(appSettings);
    await profiles.put(SUB, { image: own });
    await picturePerson(db, profiles, async () => mac);
    expect(await profiles.get(SUB)).toEqual({ image: own });

    // One that's too big for a profile leaves the name as it was.
    await db.delete(appSettings);
    await profiles.put(SUB, { name: "Annie" });
    await picturePerson(db, profiles, async () => `data:image/jpeg;base64,${"A".repeat(200_000)}`);
    expect(await profiles.get(SUB)).toEqual({ name: "Annie" });
  });

  it("reads a picture out of what the Mac says", () => {
    expect(photoIn("JPEGPhoto:\n ffd8ffe0 00104a46\n")).toEqual(Buffer.from("ffd8ffe000104a46", "hex"));
    expect(photoIn("dsAttrTypeNative:JPEGPhoto:\n ffd8\n")).toEqual(Buffer.from("ffd8", "hex"));
    expect(photoIn("No such key: JPEGPhoto\n")).toBeNull();
  });

  it("leaves out what a camera wrote in the photo", () => {
    const jpeg = (hex: string) => Buffer.from(hex.replaceAll(" ", ""), "hex");
    expect(withoutNotes(jpeg("ffd8 ffe0 0004 4a46 ffe1 0005 474e53 ffed 0003 01 ffdb 0003 07 ffda 0003 ffe1 ffd9"))).toEqual(jpeg("ffd8 ffe0 0004 4a46 ffdb 0003 07 ffda 0003 ffe1 ffd9"));
  });
});
