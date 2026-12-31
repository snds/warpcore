import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { run } from "../models/programs";
import { createSetups, readLoose } from "./setups";

let home: string;
let folder: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "warpcore-setups-"));
  folder = join(home, "warpcore", "editor");
});
afterEach(() => rm(home, { recursive: true, force: true }));

const put = async (path: string, text: string) => {
  await mkdir(dirname(join(home, path)), { recursive: true });
  await writeFile(join(home, path), text);
};
const SUPPORT = "Library/Application Support";
const start = (over: Partial<Parameters<typeof createSetups>[0]> = {}) => createSetups({ folder, program: async () => "/code-server", home, platform: "darwin", runs: vi.fn(async () => ({ ok: true, out: "", err: "" })) as unknown as typeof run, ...over });
const mine = async (name: string) => JSON.parse(await readFile(join(folder, "data", "User", name), "utf8")) as unknown;

const vscode = async () => {
  await put(
    `${SUPPORT}/Code/User/settings.json`,
    `{
      // How I like it
      "editor.fontSize": 14, /* bigger */
      "editor.fontFamily": "Fira // Code, \\"Mono\\"",
      "workbench.colorTheme": "Monokai",
      "security.workspace.trust.enabled": false,
      "chat.agent.enabled": true,
    }`,
  );
  await put(`${SUPPORT}/Code/User/keybindings.json`, `[{ "key": "cmd+k", "command": "x", "when": "editorFocus" },]`);
  await put(`${SUPPORT}/Code/User/snippets/ts.json`, `{}`);
  await put(`.vscode/extensions/extensions.json`, JSON.stringify([{ identifier: { id: "Esbenp.prettier-vscode" } }, { identifier: { id: "ms-vscode-remote.remote-ssh" } }, { identifier: { id: "--force" } }]));
};

describe("a setup from another editor", () => {
  it("finds what VS Code has, without what stays there", async () => {
    await vscode();
    expect(await start().find()).toMatchObject({ setups: [{ app: "vscode", has: { settings: 2, shortcuts: 1, snippets: 1, extensions: 2 } }], adding: null, missing: [] });
  });

  it("finds none where there are none", async () => {
    expect((await start().find()).setups).toEqual([]);
    expect(await start().bring("vscode", ["settings"])).toBe(false);
  });

  it("puts the one used last first, and finds Grok Build by its old name too", async () => {
    await vscode();
    await put(`${SUPPORT}/Cursor/User/settings.json`, `{ "editor.tabSize": 2, "cursor.cpp.enable": true }`);
    await utimes(join(home, SUPPORT, "Code/User/settings.json"), new Date(1e12), new Date(1e12));
    const { setups } = await start().find();
    expect(setups.map((it) => it.app)).toEqual(["grok", "vscode"]);
    expect(setups[0]!.has.settings).toBe(1);
  });

  it("brings what was asked for, over what code mode had, and keeps the earlier one", async () => {
    await vscode();
    await mkdir(join(folder, "data", "User"), { recursive: true });
    await writeFile(join(folder, "data", "User", "settings.json"), `{ "editor.fontSize": 12, "editor.wordWrap": "on" }`);
    const setups = start();
    expect(await setups.bring("vscode", ["settings", "shortcuts", "snippets"])).toBe(true);
    expect(await mine("settings.json")).toEqual({ "editor.fontSize": 14, "editor.wordWrap": "on", "editor.fontFamily": 'Fira // Code, "Mono"' });
    expect(await mine("snippets/ts.json")).toEqual({});
    // A second time adds nothing twice.
    await setups.bring("vscode", ["shortcuts"]);
    expect(await mine("keybindings.json")).toEqual([{ key: "cmd+k", command: "x", when: "editorFocus" }]);
    const [first] = (await readdir(join(folder, "earlier"))).sort();
    expect(await readFile(join(folder, "earlier", first!, "settings.json"), "utf8")).toContain('"editor.fontSize": 12');
  });

  it("adds extensions one by one, names the ones that didn't come, and never takes one for a flag", async () => {
    await vscode();
    const asked: string[] = [];
    let go = () => undefined as void;
    const held = new Promise<void>((done) => (go = done));
    const runs = vi.fn(async (_file: string, args: string[]) => {
      await held;
      asked.push(args.at(-1)!);
      return { ok: !args.at(-1)!.startsWith("ms-vscode-remote"), out: "", err: "" };
    });
    const setups = start({ runs: runs as unknown as typeof run });
    await setups.bring("vscode", ["extensions"]);
    expect((await setups.find()).adding).toEqual({ done: 0, of: 2 });
    go();
    await setups.settled();
    expect(asked).toEqual(["esbenp.prettier-vscode", "ms-vscode-remote.remote-ssh"]);
    expect(await setups.find()).toMatchObject({ adding: null, missing: ["ms-vscode-remote.remote-ssh"] });
    // Only extensions were asked for.
    await expect(mine("settings.json")).rejects.toThrow();
  });

  it("reads JSON the way VS Code keeps it", () => {
    expect(readLoose('{"a": "x,}", "b": [1, 2,], /* , */ }')).toEqual({ a: "x,}", b: [1, 2] });
    expect(readLoose("")).toBeNull();
    expect(readLoose("{oops")).toBeNull();
  });
});
