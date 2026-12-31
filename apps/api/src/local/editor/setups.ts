import { copyFile, cp, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { EditorSetups, SetupApp, SetupPart } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { run } from "../models/programs";

export const BringRequest = z.object({ app: z.enum(["vscode", "grok"]), parts: z.array(z.enum(["settings", "shortcuts", "snippets", "extensions"])).min(1) }).strict();

/** Where each editor keeps a person's setup. Grok Build was Cursor, and an install from then keeps its old folders. */
const NAMES: Record<SetupApp, { user: string[]; extensions: string[] }> = {
  vscode: { user: ["Code"], extensions: [".vscode"] },
  grok: { user: ["Grok Build", "Cursor"], extensions: [".grok-build", ".cursor"] },
};

/**
 * Left where it is. How code mode looks and what keeps an agent's copy safe are Warpcore's to say, and the rest is
 * for things code mode doesn't have: the editors' own AI, reports to their makers, updates, and other computers.
 */
export const STAYS = /^(workbench\.(colorTheme|iconTheme|productIconTheme|colorCustomizations|preferred\w+|startupEditor|experimental\..*|layoutControl\..*)|window\..*|security\..*|telemetry\..*|update\..*|extensions\.autoUpdate|settingsSync\..*|chat\..*|inlineChat\..*|github\.copilot.*|cursor\..*|cursorpyright\..*|grok\..*|remote\..*|http\.proxy.*|task\.allowAutomaticTasks)$/;
/** An extension's name, and nothing that could read as a flag. */
export const EXTENSION = /^[a-z0-9][\w-]*\.[a-z0-9][\w.-]*$/i;
export const INSTALL_MS = 3 * 60_000;

/** JSON as VS Code keeps it: with comments, and commas after the last thing. Null: it can't be read. */
export function readLoose(text: string): unknown {
  let out = "";
  for (let at = 0; at < text.length; ) {
    const rest = text.slice(at, at + 2);
    if (text[at] === '"') {
      let end = at + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
      out += text.slice(at, end + 1);
      at = end + 1;
    } else if (rest === "//") {
      while (at < text.length && text[at] !== "\n") at++;
    } else if (rest === "/*") {
      const end = text.indexOf("*/", at + 2);
      at = end < 0 ? text.length : end + 2;
    } else {
      // A comma waits to see what follows it.
      if (text[at] === "}" || text[at] === "]") out = out.replace(/,\s*$/, "");
      out += text[at++];
    }
  }
  try {
    return JSON.parse(out.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

export const Settings = z.record(z.string(), z.unknown());
export const Shortcuts = z.array(z.looseObject({ key: z.string(), command: z.string() }));
export const Extensions = z.array(z.object({ identifier: z.object({ id: z.string() }) }));

type Found = { app: SetupApp; user: string; usedAt: string | null; settings: Record<string, unknown>; shortcuts: z.infer<typeof Shortcuts>; snippets: string[]; extensions: string[] };

/**
 * The setup a person already has in another editor on this computer, brought into code mode when they press for it.
 * It only reads the other editor's files, so that one stays as it is.
 */
export function createSetups({ folder, program, home = homedir(), platform = process.platform, runs = run }: { /** Code mode's own, as `createEditor` has it. */ folder: string; /** Null: VS Code isn't downloaded yet. */ program: () => Promise<string | null>; home?: string; platform?: NodeJS.Platform; runs?: typeof run }) {
  const user = join(folder, "data", "User");
  let adding: EditorSetups["adding"] = null;
  let missing: string[] = [];
  let work: Promise<void> | null = null;

  const text = (path: string) => readFile(path, "utf8").catch(() => null);
  const loose = async <T>(path: string, shape: z.ZodType<T>, empty: T): Promise<T> => {
    const it = await text(path);
    return it === null ? empty : (shape.safeParse(readLoose(it)).data ?? empty);
  };
  const time = (path: string) => stat(path).then((it) => it.mtime.toISOString(), () => null);

  const findOne = async (app: SetupApp): Promise<Found | null> => {
    const config = platform === "darwin" ? join(home, "Library", "Application Support") : join(process.env.XDG_CONFIG_HOME ?? join(home, ".config"));
    for (const name of NAMES[app].user) {
      const at = join(config, name, "User");
      const [state, own] = [await time(join(at, "globalStorage", "state.vscdb")), await time(join(at, "settings.json"))];
      if (!state && !own) continue;
      const lists = await Promise.all(NAMES[app].extensions.map((dir) => loose(join(home, dir, "extensions", "extensions.json"), Extensions, [])));
      const settings = await loose(join(at, "settings.json"), Settings, {});
      return {
        app,
        user: at,
        usedAt: state ?? own,
        settings: Object.fromEntries(Object.entries(settings).filter(([key]) => !STAYS.test(key))),
        shortcuts: await loose(join(at, "keybindings.json"), Shortcuts, []),
        snippets: (await readdir(join(at, "snippets")).catch(() => [])).filter((it) => /^[^/\\]+\.(json|code-snippets)$/.test(it)),
        extensions: [...new Set((lists.find((it) => it.length > 0) ?? []).map((it) => it.identifier.id.toLowerCase()))].filter((id) => EXTENSION.test(id)),
      };
    }
    return null;
  };

  /** Written beside it first, so a stop halfway leaves the old one whole. */
  const write = async (name: string, value: unknown) => {
    const at = join(user, name);
    await writeFile(`${at}.new`, `${JSON.stringify(value, null, 2)}\n`);
    await rename(`${at}.new`, at);
  };
  /** What code mode had before, kept, so bringing one over loses nothing. */
  const keep = async () => {
    const to = join(folder, "earlier", new Date().toISOString().replace(/[:.]/g, "-"));
    await mkdir(to, { recursive: true });
    for (const name of ["settings.json", "keybindings.json"]) await copyFile(join(user, name), join(to, name)).catch(() => undefined);
    await cp(join(user, "snippets"), join(to, "snippets"), { recursive: true }).catch(() => undefined);
  };

  const add = async (file: string, extensions: string[]) => {
    adding = { done: 0, of: extensions.length };
    for (const id of extensions) {
      const said = await runs(file, ["--user-data-dir", join(folder, "data"), "--extensions-dir", join(folder, "extensions"), "--install-extension", id], { timeout: INSTALL_MS }).catch(() => null);
      if (!said?.ok) missing.push(id);
      adding = { ...adding, done: adding.done + 1 };
    }
  };

  const setups = {
    /** The editors found here, the last used first, and how far adding extensions is. */
    async find(): Promise<EditorSetups> {
      const found = (await Promise.all((["vscode", "grok"] as const).map(findOne))).filter((it) => it !== null);
      return {
        setups: found
          .map(({ app, usedAt, settings, shortcuts, snippets, extensions }) => ({ app, usedAt, has: { settings: Object.keys(settings).length, shortcuts: shortcuts.length, snippets: snippets.length, extensions: extensions.length } }))
          .filter((it) => Object.values(it.has).some(Boolean))
          .sort((a, b) => (b.usedAt ?? "").localeCompare(a.usedAt ?? "")),
        adding,
        missing,
      };
    },

    /** Settings, shortcuts, and snippets are there when this returns. Extensions come one by one after. False: there's nothing to bring. */
    async bring(app: SetupApp, parts: readonly SetupPart[]): Promise<boolean> {
      if (work) return true;
      const it = await findOne(app);
      if (!it) return false;
      const file = await program();
      await mkdir(join(user, "snippets"), { recursive: true });
      await keep();
      if (parts.includes("settings")) await write("settings.json", { ...(await loose(join(user, "settings.json"), Settings, {})), ...it.settings });
      if (parts.includes("shortcuts")) {
        const mine = await loose(join(user, "keybindings.json"), Shortcuts, []);
        const had = new Set(mine.map((one) => JSON.stringify(one)));
        await write("keybindings.json", [...mine, ...it.shortcuts.filter((one) => !had.has(JSON.stringify(one)))]);
      }
      if (parts.includes("snippets")) for (const name of it.snippets) await copyFile(join(it.user, "snippets", name), join(user, "snippets", name));
      missing = [];
      if (parts.includes("extensions") && it.extensions.length > 0) {
        if (file) work = add(file, it.extensions).finally(() => void ((work = null), (adding = null)));
        else missing = it.extensions;
      }
      return true;
    },

    /** Whether it's still adding extensions. */
    busy: () => work !== null,
    /** For tests: once every extension was tried. */
    settled: () => work ?? Promise.resolve(),
  };
  return setups;
}
export type Setups = ReturnType<typeof createSetups>;
