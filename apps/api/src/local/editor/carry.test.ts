import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Choices } from "@warpcore/contracts/sync";
import { afterEach, describe, expect, it } from "vitest";
import { joinChoices } from "../../choices/store";
import { createCarry, editLoose, staysHere } from "./carry";

const homes: string[] = [];
afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true });
});

/** What the computers share, as the server keeps it. */
function shared() {
  const it = { now: { "app/theme": "dark" } as Choices, joins: 0 };
  const store = {
    choices: async () => it.now,
    join: async (_sub: string, _device: unknown, base: Choices, mine: Choices) => {
      it.joins++;
      return (it.now = joinChoices(base, it.now, mine).both);
    },
  };
  return { it, store };
}

async function computer(store: ReturnType<typeof shared>["store"], over: { platform?: NodeJS.Platform; refuses?: string[]; noProgram?: boolean } = {}) {
  const home = await mkdtemp(join(tmpdir(), "warpcore-carry-"));
  homes.push(home);
  const folder = join(home, "editor");
  const user = join(folder, "data", "User");
  const at = { ...over, said: [] as string[], time: Date.parse("2026-12-30T12:00:00Z"), changed: 0 };
  const list = join(folder, "extensions", "extensions.json");
  const write = async (path: string, text: string) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  };
  const extensions = (...ids: string[]) => write(list, JSON.stringify(ids.map((id) => ({ identifier: { id } }))));
  const has = async (): Promise<string[]> => (JSON.parse(await readFile(list, "utf8").catch(() => "[]")) as { identifier: { id: string } }[]).map((one) => one.identifier.id);
  const carry = createCarry({
    folder, home, store, sub: "local", computer: "Studio", platform: at.platform ?? "linux", now: () => at.time, onChange: () => void at.changed++,
    program: async () => (at.noProgram ? null : "/code-server"),
    runs: (async (_file: string, args: string[]) => {
      const [what, id] = args.slice(-2) as [string, string];
      at.said.push(`${what} ${id}`);
      if (at.refuses?.includes(id)) return { ok: false };
      await extensions(...(await has()).filter((one) => one.toLowerCase() !== id), ...(what === "--install-extension" ? [id] : []));
      return { ok: true };
    }) as never,
  });
  return {
    at, carry, home, folder, extensions, has,
    settings: (text: string) => write(join(user, "settings.json"), text),
    keys: (text: string) => write(join(user, "keybindings.json"), text),
    snippet: (name: string, text: string) => write(join(user, "snippets", name), text),
    file: (name: string) => readFile(join(user, name), "utf8").catch(() => null),
  };
}

describe("code mode's setup, the same on each computer", () => {
  it("brings settings, shortcuts, snippets, and extensions to the next computer, and what's taken out too", async () => {
    const { it: all, store } = shared();
    const [a, b] = [await computer(store), await computer(store)];
    await a.settings('{\n  // Mine\n  "editor.fontSize": 14,\n  "files.exclude": { "**/dist": true },\n}\n');
    await a.keys('[{ "key": "ctrl+k", "command": "x" }]');
    await a.snippet("ts.json", "{}");
    await a.extensions("Esbenp.prettier");
    await a.carry.turn();
    await b.carry.turn();
    expect(JSON.parse((await b.file("settings.json"))!)).toEqual({ "editor.fontSize": 14, "files.exclude": { "**/dist": true } });
    expect(JSON.parse((await b.file("keybindings.json"))!)).toEqual([{ key: "ctrl+k", command: "x" }]);
    expect(await b.file("snippets/ts.json")).toBe("{}");
    expect(await b.has()).toEqual(["esbenp.prettier"]);
    expect(all.now["app/theme"]).toBe("dark");

    await b.settings('{ "editor.fontSize": 16 }');
    await rm(join(b.folder, "data", "User", "snippets", "ts.json"));
    await b.extensions();
    await b.carry.turn();
    await a.carry.turn();
    expect(await a.file("settings.json")).toBe('{\n  // Mine\n  "editor.fontSize": 16,\n}\n');
    expect(await a.file("snippets/ts.json")).toBeNull();
    expect(await a.has()).toEqual([]);
    // Nothing new: nobody is asked, and nothing is written.
    const { joins } = all;
    const { changed } = a.at;
    await a.carry.turn();
    await b.carry.turn();
    expect([all.joins, a.at.changed]).toEqual([joins, changed]);
  });

  it("leaves what's this computer's own, whichever side it's on", async () => {
    for (const [key, value] of [
      ["workbench.colorTheme", '"x"'],
      ["security.workspace.trust.enabled", "false"],
      ["git.path", '"git"'],
      ["some.apiKey", '"k"'],
      ["some.headers", '{"Auth-Token":"k"}'],
      ["eslint.nodePath", '"node"'],
      ["cSpell.dictionary", '"~/words"'],
      ["x.folders", '["/Users/ana/work"]'],
      ["x.folders", '["C:\\\\work"]'],
      ["terminal.integrated.profiles.osx", "{}"],
      ["terminal.integrated.env.linux", "{}"],
    ])
      expect(staysHere(key!, value!, "/home/nobody"), key).toBe(true);
    for (const [key, value] of [["editor.fontSize", "14"], ["terminal.integrated.fontSize", "14"], ["files.exclude", '{"**/x":true}'], ["[python]", '{"editor.tabSize":4}']]) expect(staysHere(key!, value!, "/home/nobody"), key).toBe(false);

    const { it: all, store } = shared();
    const [a, b] = [await computer(store), await computer(store)];
    await a.settings('{ "x.place": "/opt/a", "x.size": 1, "x.apiKey": "k" }');
    await a.carry.turn();
    expect(all.now).toEqual({ "app/theme": "dark", "code/setting/x.size": "1" });
    // A server could say anything. What starts programs or keeps an agent's copy safe isn't taken from it.
    all.now = { ...all.now, "code/setting/security.workspace.trust.enabled": "false", "code/setting/git.path": '"/tmp/x"', "code/setting/broken": "{", "code/extension/--flag": "yes", "code/snippet/../../x.json": "no", "code/later/x": "y" };
    await b.settings('{ "x.place": "/opt/b" }');
    await b.carry.turn();
    expect(JSON.parse((await b.file("settings.json"))!)).toEqual({ "x.place": "/opt/b", "x.size": 1 });
    expect(b.at.said).toEqual([]);
    const before = { ...all.now };
    await b.carry.turn();
    expect(all.now).toEqual(before);
  });

  it("keeps a Mac's shortcuts apart from the others'", async () => {
    const { it: all, store } = shared();
    const [mac, linux] = [await computer(store, { platform: "darwin" }), await computer(store)];
    await mac.keys('[{ "key": "cmd+k", "command": "x" }]');
    await mac.carry.turn();
    await linux.carry.turn();
    expect(await linux.file("keybindings.json")).toBeNull();
    await linux.keys('[{ "key": "ctrl+k", "command": "x" }]');
    await linux.carry.turn();
    expect(Object.keys(all.now).filter((one) => one.startsWith("code/"))).toEqual(["code/shortcuts/mac", "code/shortcuts/other"]);
  });

  it("doesn't take an extension it couldn't have, a file half written, or a setup that's gone for one taken out", async () => {
    const { it: all, store } = shared();
    const [a, b] = [await computer(store), await computer(store, { refuses: ["ms.remote"], noProgram: true })];
    await a.settings('{ "x.size": 1 }');
    await a.extensions("ms.remote", "ok.one");
    await a.carry.turn();
    await b.carry.turn();
    await b.carry.turn();
    expect(b.at.said).toEqual([]);
    b.at.noProgram = false;
    await b.carry.turn();
    await b.carry.turn();
    expect(b.at.said).toEqual(["--install-extension ms.remote", "--install-extension ok.one"]);
    b.at.time += 25 * 60 * 60_000;
    await b.carry.turn();
    expect(b.at.said).toHaveLength(3);
    const everything = { ...all.now };
    expect(everything).toHaveProperty(["code/extension/ms.remote"]);
    await a.settings('{ "x.size": ');
    await a.carry.turn();
    expect(all.now).toEqual(everything);
    await rm(join(a.folder, "data"), { recursive: true });
    await rm(join(a.folder, "extensions"), { recursive: true });
    await a.carry.turn();
    expect(all.now).toEqual(everything);
    expect(JSON.parse((await a.file("settings.json"))!)).toEqual({ "x.size": 1 });
  });

  it("does nothing while it's off, and stays off", async () => {
    const { it: all, store } = shared();
    const a = await computer(store);
    await a.carry.set(false);
    await a.settings('{ "x.size": 1 }');
    await a.carry.turn();
    expect(await a.carry.follows()).toBe(false);
    expect(all.joins).toBe(0);
  });

  it("changes a settings file where it has to, and leaves the rest as it was written", () => {
    const text = '// top\n{\n  "a": 1, // one\n  /* two */ "b": { "x": "}" },\n  "c": [1, 2]\n}\n';
    expect(editLoose(text, new Map<string, unknown>([["b", "new"]]))).toBe(text.replace('{ "x": "}" }', '"new"'));
    expect(editLoose(text, new Map<string, unknown>([["d", { y: 1 }]]))).toBe(text.replace("[1, 2]", '[1, 2],\n  "d": {\n    "y": 1\n  }'));
    expect(editLoose(text, new Map<string, unknown>([["a", null]]))).toContain("// one");
    expect(JSON.parse(editLoose("{}\n", new Map<string, unknown>([["a", 1], ["b", 2]])))).toEqual({ a: 1, b: 2 });
    for (const gone of ["a", "b", "c"]) expect(editLoose(text, new Map([[gone, null]]))).not.toContain(`"${gone}"`);
    expect(editLoose("{ nonsense", new Map([["a", 1]]))).toBe('{\n  "a": 1\n}\n');
  });
});
