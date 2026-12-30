import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Choices } from "@warpcore/contracts/sync";
import { z } from "zod";
import type { ChoiceStore } from "../../choices/store";
import { run } from "../models/programs";
import { EXTENSION, Extensions, INSTALL_MS, readLoose, Settings, Shortcuts, STAYS } from "./setups";

const TURN_MS = 20_000;
/** An extension that couldn't be had is tried again after this. */
const AGAIN_MS = 24 * 60 * 60_000;
const MOST = 200_000;
const [SETTING, SNIPPET, ADDON] = ["code/setting/", "code/snippet/", "code/extension/"];
const SNIPPET_FILE = /^[^/\\]{1,120}\.(json|code-snippets)$/;

/** Named like something secret, at any depth. Extensions keep keys in settings, though they shouldn't. */
const SECRET = /(token(?!iz|color)|secret|passw|api[-_.]?key|credential|private[-_.]?key)/i;
/** What starts programs, or is about one system: a computer's own, never another's to say. */
const COMPUTERS_OWN = /^terminal\.(integrated|external)\.(profiles|defaultProfile|automationProfile|env|shell\w*|\w+Exec|cwd)|\.(osx|linux|windows)$|(^|\.)(executable\w*|\w*(Path|Paths|Command|Binary|Interpreter)|paths?|command|binary|interpreter)$/;
/** A place on this computer: `/…`, `~/…`, `C:\…`, `file:…`. */
const PLACE = /"(~?\/|~"|[A-Za-z]:(\\\\|\/)|\\\\\\\\|file:)/;

/** Whether a setting is this computer's alone: neither sent nor taken in. `value` is JSON. */
export function staysHere(key: string, value: string, home = homedir()): boolean {
  return STAYS.test(key) || COMPUTERS_OWN.test(key) || SECRET.test(key) || PLACE.test(value) || value.includes(home) || [...value.matchAll(/"((?:[^"\\]|\\.)*)"\s*:/g)].some(([, name]) => SECRET.test(name!));
}

const parsed = (value: string): unknown => {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
};

/** Where each thing at the top of a settings file is. Null: it isn't one object, as while it's being written. */
function places(text: string): { key: string; from: number; value: number; to: number }[] | null {
  const found: { key: string; from: number; value: number; to: number }[] = [];
  let at = 0;
  const rest = () => {
    for (;;) {
      while (at < text.length && /[\s\uFEFF]/.test(text[at]!)) at++;
      if (text.startsWith("//", at)) while (at < text.length && text[at] !== "\n") at++;
      else if (text.startsWith("/*", at)) {
        const end = text.indexOf("*/", at + 2);
        at = end < 0 ? text.length : end + 2;
      } else return;
    }
  };
  const quoted = () => {
    const from = at++;
    while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
    return text.slice(from, ++at);
  };
  rest();
  if (text[at++] !== "{") return null;
  for (;;) {
    rest();
    if (text[at] === "}") return found;
    if (text[at] !== '"') return null;
    const from = at;
    const name = quoted();
    rest();
    if (text[at++] !== ":") return null;
    rest();
    const value = at;
    let to = at;
    for (let depth = 0; ; ) {
      rest();
      const it = text[at];
      if (it === undefined) return null;
      if (depth === 0 && (it === "," || it === "}")) break;
      if (it === '"') quoted();
      else {
        if (it === "{" || it === "[") depth++;
        if (it === "}" || it === "]") depth--;
        at++;
      }
      to = at;
    }
    try {
      found.push({ key: JSON.parse(name) as string, from, value, to });
    } catch {
      return null;
    }
    if (text[at] === ",") at++;
  }
}

/** Changes a few settings in the file as the person has it, with their comments and order. Null takes one out. */
export function editLoose(text: string, changes: ReadonlyMap<string, unknown>): string {
  const now = Settings.safeParse(readLoose(text)).data ?? {};
  const wanted = Object.fromEntries([...Object.entries(now).filter(([key]) => !changes.has(key)), ...[...changes].filter(([, value]) => value !== null)]);
  const plain = `${JSON.stringify(wanted, null, 2)}\n`;
  let out = text;
  for (const [key, value] of changes) {
    const all = places(out);
    if (!all) return plain;
    const there = all.find((it) => it.key === key);
    const last = all.at(-1);
    if (there && value === null) {
      const comma = /^\s*,/.exec(out.slice(there.to));
      out = out.slice(0, there.from).replace(/[ \t]*$/, "") + out.slice(there.to + (comma?.[0].length ?? 0)).replace(/^[ \t]*\r?\n/, "");
    } else if (there) out = out.slice(0, there.value) + JSON.stringify(value, null, 2).replace(/\n/g, "\n  ") + out.slice(there.to);
    else if (value !== null) {
      const line = `\n  ${JSON.stringify(key)}: ${JSON.stringify(value, null, 2).replace(/\n/g, "\n  ")}`;
      out = last ? `${out.slice(0, last.to)},${line}${out.slice(last.to)}` : out.replace("{", `{${line}\n`);
    }
  }
  // However odd the file was, what's written says what was meant.
  return isDeepStrictEqual(readLoose(out), wanted) ? out : plain;
}

const Carried = z.object({ on: z.boolean().default(true), base: z.record(z.string(), z.string()).default({}), missing: z.record(z.string(), z.number()).default({}) });
type Carried = z.infer<typeof Carried>;

/**
 * Code mode's setup, the same on each of the person's computers (Sean, 2026-12-29): its settings, shortcuts, snippets,
 * and extensions become some of the person's choices, which their server already keeps the same. A window that's
 * open on VS Code reads its files as it opens, so it has what changed elsewhere the next time (tried with 4.151.0).
 */
export function createCarry({ folder, program, store, sub, computer, busy = () => false, onChange = () => undefined, runs = run, home = homedir(), platform = process.platform, now = Date.now }: {
  /** Code mode's own, as `createEditor` has it. */
  folder: string;
  program: () => Promise<string | null>;
  store: Pick<ChoiceStore, "join" | "choices">;
  sub: string;
  computer: string;
  /** Another part of the app is at the same files. */
  busy?: () => boolean;
  /** Something here changed, for the server to hear of. */
  onChange?: () => void;
  runs?: typeof run;
  home?: string;
  platform?: NodeJS.Platform;
  now?: () => number;
}) {
  const user = join(folder, "data", "User");
  const file = join(folder, "carried.json");
  // As VS Code's own sync has it: a Mac's keys are its own.
  const keys = platform === "darwin" ? "code/shortcuts/mac" : "code/shortcuts/other";
  let timer: NodeJS.Timeout | undefined;
  let turning: Promise<void> | null = null;
  let over = false;

  const text = (path: string) =>
    readFile(path, "utf8").catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    });
  const put = async (path: string, value: string) => {
    await writeFile(`${path}.new`, value, { mode: 0o600 });
    await rename(`${path}.new`, path);
  };
  const read = async (): Promise<Carried> => {
    const it = await text(file);
    try {
      return Carried.parse(JSON.parse(it ?? "{}"));
    } catch {
      return Carried.parse({});
    }
  };
  const save = async (it: Carried) => {
    await mkdir(folder, { recursive: true });
    await put(file, JSON.stringify(it));
  };

  /** Whether this computer takes part in that one. What it doesn't stays as the others have it. */
  const takes = (name: string, value: string): boolean => {
    if (name.startsWith(SETTING)) return parsed(value) !== undefined && !staysHere(name.slice(SETTING.length), value, home);
    if (name.startsWith(SNIPPET)) return SNIPPET_FILE.test(name.slice(SNIPPET.length));
    if (name.startsWith(ADDON)) return EXTENSION.test(name.slice(ADDON.length));
    return name === keys && Shortcuts.safeParse(parsed(value)).success;
  };

  /** What's in its files. Null: one can't be read now, so nothing can be said about what isn't in it. */
  const look = async () => {
    const raw = { settings: await text(join(user, "settings.json")), shortcuts: await text(join(user, "keybindings.json")) };
    const blank = (it: string | null) => it === null || it.trim() === "";
    const settings = blank(raw.settings) ? {} : Settings.safeParse(readLoose(raw.settings!)).data;
    const shortcuts = blank(raw.shortcuts) ? [] : Shortcuts.safeParse(readLoose(raw.shortcuts!)).data;
    const list = await text(join(folder, "extensions", "extensions.json"));
    const extensions = blank(list) ? [] : Extensions.safeParse(readLoose(list!)).data;
    if (!settings || !shortcuts || !extensions) return null;
    const has: Choices = {};
    const own = new Set<string>();
    const add = (name: string, value: string) => {
      if (takes(name, value) && name.length <= 300 && value.length <= MOST && !value.includes("\u0000")) has[name] = value;
      else own.add(name);
    };
    for (const [key, value] of Object.entries(settings)) add(SETTING + key, JSON.stringify(value));
    if (shortcuts.length > 0) add(keys, JSON.stringify(shortcuts));
    for (const name of (await readdir(join(user, "snippets")).catch(() => [])).filter((it) => SNIPPET_FILE.test(it))) add(SNIPPET + name, (await text(join(user, "snippets", name))) ?? "");
    for (const { identifier } of extensions) add(ADDON + identifier.id.toLowerCase(), "yes");
    return { has, own, raw, fresh: raw.settings === null && raw.shortcuts === null && list === null };
  };

  const turn = async () => {
    const was = await read();
    if (!was.on || busy()) return;
    const found = await look();
    if (!found) return;
    const { has, own, raw } = found;
    // Its files are all gone, as after setting it up again: that isn't a person taking out each thing.
    const base = found.fresh ? {} : was.base;
    const mine = { ...has };
    for (const [name, value] of Object.entries(base)) if (!Object.hasOwn(mine, name) && (own.has(name) || !takes(name, value) || Object.hasOwn(was.missing, name))) mine[name] = value;

    const before = await store.choices(sub);
    const codes = (it: Choices): Choices => Object.fromEntries(Object.entries(it).filter(([name]) => name.startsWith("code/")));
    const both = isDeepStrictEqual(mine, base) && isDeepStrictEqual(codes(before), base) ? base : codes(await store.join(sub, computer, base, mine));
    if (!isDeepStrictEqual(codes(before), both)) onChange();

    const differ = [...new Set([...Object.keys(mine), ...Object.keys(both)])].filter((name) => mine[name] !== both[name] && !own.has(name) && takes(name, both[name] ?? mine[name]!));
    const missing = Object.fromEntries(Object.entries(was.missing).filter(([name]) => Object.hasOwn(both, name) && !Object.hasOwn(has, name)));
    if (differ.length > 0) await mkdir(join(user, "snippets"), { recursive: true });
    // Changed while this was going on, by VS Code or the person: left for the next turn, with nothing written.
    const same = async (name: string, had: string | null) => (await text(join(user, name))) === had;

    const settings = new Map(differ.filter((it) => it.startsWith(SETTING)).map((it) => [it.slice(SETTING.length), both[it] === undefined ? null : (JSON.parse(both[it]) as unknown)]));
    if (settings.size > 0) {
      if (!(await same("settings.json", raw.settings))) return;
      await put(join(user, "settings.json"), editLoose(raw.settings?.trim() ? raw.settings : "{}\n", settings));
    }
    if (differ.includes(keys)) {
      if (!(await same("keybindings.json", raw.shortcuts))) return;
      await put(join(user, "keybindings.json"), `${JSON.stringify(JSON.parse(both[keys] ?? "[]"), null, 2)}\n`);
    }
    for (const name of differ.filter((it) => it.startsWith(SNIPPET))) {
      const at = join(user, "snippets", name.slice(SNIPPET.length));
      if (both[name] === undefined) await rm(at, { force: true });
      else await put(at, both[name]);
    }
    // Written down first: an extension can take minutes, and one that's still to come isn't one that was taken out.
    const adding = [...differ.filter((it) => it.startsWith(ADDON) && both[it] !== undefined), ...Object.keys(missing).filter((it) => now() - missing[it]! > AGAIN_MS)];
    for (const name of adding) missing[name] = 0;
    if (!isDeepStrictEqual({ base: both, missing }, { base: was.base, missing: was.missing })) await save({ on: (await read()).on, base: both, missing });

    const code = await program();
    const removing = differ.filter((it) => it.startsWith(ADDON) && both[it] === undefined);
    // Not downloaded yet: they come once it is.
    if (!code || (adding.length === 0 && removing.length === 0)) return;
    const say = (what: "install" | "uninstall", id: string) => runs(code, ["--user-data-dir", join(folder, "data"), "--extensions-dir", join(folder, "extensions"), `--${what}-extension`, id], { timeout: INSTALL_MS }).then((it) => it?.ok === true, () => false);
    for (const name of removing) if (!over) await say("uninstall", name.slice(ADDON.length));
    for (const name of adding) {
      if (over) return;
      if (await say("install", name.slice(ADDON.length))) delete missing[name];
      else missing[name] = now();
      const kept = await read();
      await save({ ...kept, missing });
    }
  };

  const carry = {
    follows: async () => (await read()).on,
    async set(on: boolean): Promise<void> {
      await save({ ...(await read()), on });
      if (on) void carry.turn();
    },
    /** One at a time. What can't be done now is tried at the next. */
    turn: (): Promise<void> =>
      (turning ??= turn()
        .catch((err: unknown) => console.error(`keeping code mode's setup the same failed: ${err instanceof Error ? err.name : "unknown"}`))
        .finally(() => (turning = null))),
    start: () => {
      timer = setInterval(() => void carry.turn(), TURN_MS);
      timer.unref();
      void carry.turn();
    },
    stop: () => {
      over = true;
      clearInterval(timer);
    },
  };
  return carry;
}
export type Carry = ReturnType<typeof createCarry>;
