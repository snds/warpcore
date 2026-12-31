import { createHash, randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { isIP } from "node:net";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { MeResponse, Profile } from "@warpcore/contracts";
import { type AskServerAgent, type ChoiceDevice, Choices, ChoicesResponse, ServerAgents } from "@warpcore/contracts/sync";
import type { ServerTrouble, YourServer } from "@warpcore/contracts/this-computer";
import type { ChoiceStore } from "../choices/store";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import { codeFor } from "../devices/connect";
import { makeDeviceKey, openWith, type DeviceKey } from "../devices/envelope";
import type { ProfileStore } from "../profiles";
import type { ProjectStore } from "../projects/store";
import type { ChatCopies } from "../sessions/copies";
import type { SessionStore } from "../sessions/store";
import type { Sealer } from "../sources/seal";
import { LOCAL_IDENTITY } from "./door";
import { findProgram, run } from "./models/programs";
import { ChatPair, joinChats } from "./chats-in-step";
import { joinProjects, Pair } from "./projects-in-step";

const ROW = "local:server";
const BINDING = "local:server";
const WAIT_MS = 10 * 60_000;
const SYNC_MS = 60_000;
/** After a change here: long enough that a burst goes as one. */
const SETTLE_MS = 1_000;
const PATIENCE_MS = 15_000;
/** A piece of a long chat, on a slow line. */
const PIECE_PATIENCE_MS = 60_000;

const Kept = z.object({
  url: z.string().url(),
  email: z.string(),
  sub: z.string(),
  /** Sealed with this computer's key. Null without a key store: it's asked for again at the next start. */
  token: z.string().nullable(),
  /** The profile as both sides last had it, which says who changed what since. */
  base: Profile,
  projects: z.array(Pair).default([]),
  chats: z.array(ChatPair).default([]),
  /** The person's choices as both sides last had them. */
  choices: Choices.default({}),
});
type Kept = z.infer<typeof Kept>;

/** Plain http only where it never leaves the home: this computer, the local network, Tailscale. */
function isPrivate(host: string): boolean {
  const name = host.replace(/^\[|\]$/g, "");
  if (isIP(name) === 4) {
    const [a, b] = name.split(".").map(Number) as [number, number];
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 100 && b >= 64 && b < 128);
  }
  if (isIP(name) === 6) return name === "::1" || /^f[cd]/i.test(name);
  return name === "localhost" || name.endsWith(".local") || !name.includes(".");
}

/** The server's address from what was typed, or null. The desktop app's setup reads one the same way (server.rs). */
export function serverAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return null;
  const bare = !text.includes("://");
  let url: URL;
  try {
    url = new URL(bare ? `https://${text}` : text);
    if (bare && isPrivate(url.hostname)) url = new URL(`http://${text}`);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  return url.protocol === "http:" && !isPrivate(url.hostname) ? null : url.origin;
}

/** Each of the name and the photo goes the way it changed. Changed on both sides, the server's stands. */
export function joinProfiles(base: Profile, here: Profile, there: Profile): Profile {
  const pick = <K extends keyof Profile>(field: K) => (there[field] === base[field] ? here[field] : there[field]);
  const [name, image] = [pick("name"), pick("image")];
  return { ...(name ? { name } : {}), ...(image ? { image } : {}) };
}
const alike = (a: Profile, b: Profile) => a.name === b.name && a.image === b.image;

export async function openBrowser(url: string): Promise<void> {
  if (process.platform === "darwin") await run("/usr/bin/open", [url]);
  else if (process.platform === "win32") await run("rundll32.exe", ["url.dll,FileProtocolHandler", url]);
  else {
    const file = await findProgram("xdg-open");
    if (file) await run(file, [url]);
  }
}

class SignedOut extends Error {}
/** Nothing answered, or only what stands in front of it did. */
class Unreached extends Error {}
/** Its answer, when that isn't what was asked for. The path goes without ids, so a log names no chat. */
class Refused extends Error {
  constructor(status: number, path: string) {
    super(`the server said ${status} to ${path.split("?")[0]!.replace(/[0-9a-f-]{20,}/g, "…")}`);
  }
}
/** What went wrong, for the log: never what a chat or a project says. */
const reason = (err: unknown) => (err instanceof Refused ? err.message : err instanceof Unreached ? "nothing answered" : err instanceof Error ? err.name : "unknown");

const lateStart = (): [AbortController, NodeJS.Timeout] => {
  const late = new AbortController();
  return [late, setTimeout(() => late.abort(), PIECE_PATIENCE_MS)];
};

/**
 * The person's own Warpcore server, joined from the desktop app so both show the same person. Optional: with none, or
 * with it out of reach, this computer works as before and catches up later.
 */
export function createYourServer({ db, profiles, projects, chats, choices = null, sealer, port, open = openBrowser, ask = fetch, now = Date.now }: {
  db: Db;
  profiles: ProfileStore;
  projects: ProjectStore;
  /** `busy`: a reply is being written in it here. */
  chats: { copies: ChatCopies; store: Pick<SessionStore, "remove">; busy: (id: string) => boolean };
  /** Null in a test that has none. */
  choices?: ChoiceStore | null;
  sealer: Sealer | null;
  port: number;
  open?: (url: string) => Promise<void>;
  ask?: typeof fetch;
  now?: () => number;
}) {
  const computer = hostname().replace(/\.local$/, "").slice(0, 60) || "this computer";
  /** Never the computer's own ids: this says only that it's the same one as last time, for this server. */
  const device = (was: Kept): ChoiceDevice => ({ id: createHash("sha256").update(`${was.url} ${was.sub} ${computer}`).digest("hex").slice(0, 32), name: computer, kind: "computer" });
  let kept: Kept | null = null;
  let token: string | null = null;
  let expired = false;
  let reached = true;
  /** The last time around, projects and chats got across. */
  let synced = true;
  const told = new Map<string, string>();
  let leaving = false;
  let failed: ServerTrouble | null = null;
  /** Who is connected there. Null: nobody, or a server from before it shared them. */
  let agents: ServerAgents | null = null;
  let waiting: { url: string; state: string; key: DeviceKey; page: string; until: number } | null = null;
  let turn: Promise<unknown> = Promise.resolve();
  let timer: NodeJS.Timeout | undefined;
  let soon: NodeJS.Timeout | undefined;

  /** One at a time: a save, the timer and a sign-in may all ask at once. */
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = turn.then(work, work);
    turn = mine.catch(() => undefined);
    return mine;
  };

  const save = async (next: Kept | null) => {
    if (next) await db.insert(appSettings).values({ key: ROW, value: next }).onConflictDoUpdate({ target: appSettings.key, set: { value: next, updatedAt: new Date() } });
    else await db.delete(appSettings).where(eq(appSettings.key, ROW));
    kept = next;
  };

  /** Asks the server as the person. Never follows a redirect: Access's way of saying the sign-in ran out, and the token stays on this address. */
  const call = async (url: string, as: string, path: string, body?: unknown, method = body === undefined ? "GET" : "PUT"): Promise<unknown> => {
    if (leaving) throw new Error("signing out");
    const answer = await ask(`${url}/api${path}`, {
      method,
      redirect: "manual",
      signal: AbortSignal.timeout(path.startsWith("/sync/") ? PIECE_PATIENCE_MS : PATIENCE_MS),
      headers: { "cf-access-token": as, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch(() => {
      throw new Unreached();
    });
    if ((answer.status >= 300 && answer.status < 400) || answer.status === 401 || answer.status === 403) throw new SignedOut();
    // Gone, a name in use, or one too large to take: an answer about that one thing, not about the server.
    if ([400, 404, 409, 413].includes(answer.status)) return null;
    // Restarting, as after an update: what stands in front of it answers for it.
    if ([502, 503, 504].includes(answer.status) || answer.status >= 520) throw new Unreached();
    if (!answer.ok) throw new Refused(answer.status, path);
    return answer.status === 204 ? {} : answer.json();
  };

  const attempt = async (what: string, work: (was: Kept, as: string) => Promise<void>): Promise<boolean> => {
    if (!kept || !token) return false;
    const before = expired;
    try {
      await work(kept, token);
      // Found to have run out while this was on its way: the later answer is the one that counts.
      if (before) expired = false;
      reached = true;
      told.delete(what);
      return true;
    } catch (err) {
      if (err instanceof SignedOut) expired = true;
      else {
        reached = !(err instanceof Unreached);
        // Once for each reason, not every minute.
        if (told.get(what) !== reason(err)) console.error(`syncing ${what} with your server failed: ${reason(err)}`);
        told.set(what, reason(err));
      }
      return false;
    }
  };

  const syncPerson = () =>
    attempt("your profile", async (was, as) => {
      const there = MeResponse.parse(await call(was.url, as, "/me"));
      if (there.identity.sub !== was.sub) throw new SignedOut();
      const theirs = there.profile ?? {};
      const mine = await profiles.get(LOCAL_IDENTITY.sub);
      const both = joinProfiles(was.base, mine, theirs);
      if (!alike(both, theirs)) await call(was.url, as, "/me/profile", both);
      // Changed here while the server answered: left as it is, for the next turn.
      if (!alike(both, mine) && alike(await profiles.get(LOCAL_IDENTITY.sub), mine)) await profiles.put(LOCAL_IDENTITY.sub, both);
      if (!alike(both, was.base)) await save({ ...was, base: both });
    });

  const syncChoices = async () => {
    if (!choices) return;
    await attempt("your choices", async (was, as) => {
      const mine = await choices.choices(LOCAL_IDENTITY.sub);
      const said = ChoicesResponse.nullable().parse(await call(was.url, as, "/sync/choices", { device: device(was), base: was.choices, mine }));
      // A server from before it shared them.
      if (!said) return;
      // Changed here while the server answered: the change stays, for the next turn.
      await choices.join(LOCAL_IDENTITY.sub, "another device", mine, said.choices);
      if (JSON.stringify(said.choices) !== JSON.stringify(was.choices)) await save({ ...kept!, choices: said.choices });
    });
  };

  const syncAgents = () => attempt("agents", async (was, as) => void (agents = ServerAgents.safeParse(await call(was.url, as, "/sync/agents")).data ?? null));

  const syncWork = () =>
    attempt("projects and chats", async (was, as) => {
      const joined = await joinProjects({ store: projects, sub: LOCAL_IDENTITY.sub, pairs: was.projects, ask: (path, send) => call(was.url, as, path, send?.body, send?.method) });
      if (JSON.stringify(joined) !== JSON.stringify(was.projects)) await save({ ...kept!, projects: joined });
      await joinChats({
        ...chats,
        sub: LOCAL_IDENTITY.sub,
        computer,
        projects: joined,
        pairs: was.chats,
        ask: (path, send) => call(was.url, as, path, send?.body, send?.method),
        keep: async (pairs) => {
          if (JSON.stringify(pairs) !== JSON.stringify(kept!.chats)) await save({ ...kept!, chats: pairs });
        },
      });
    });
  const sync = () =>
    inTurn(async () => {
      if (!(await syncPerson())) return;
      await syncChoices();
      await syncAgents();
      synced = await syncWork();
    });

  /** Is it a Warpcore? Behind Access all it says before a sign-in is where to sign in. */
  const look = async (url: string): Promise<ServerTrouble | null> => {
    const answer = await ask(`${url}/build.json`, { redirect: "manual", signal: AbortSignal.timeout(PATIENCE_MS) }).catch(() => null);
    if (!answer) return "unreachable";
    const to = answer.headers.get("location");
    if (answer.status >= 300 && answer.status < 400 && to && URL.canParse(to) && new URL(to).hostname.endsWith(".cloudflareaccess.com")) return null;
    const said = answer.status === 200 ? ((await answer.json().catch(() => null)) as { build?: unknown } | null) : null;
    return typeof said?.build === "string" ? null : "not-warpcore";
  };

  const status = (): YourServer => {
    if (waiting && waiting.until < now()) {
      waiting = null;
      failed = "sign-in";
    }
    return {
      state: waiting ? "waiting" : !kept ? "off" : expired || !token ? "expired" : "on",
      url: waiting?.url ?? kept?.url ?? null,
      email: kept?.email ?? null,
      code: waiting ? codeFor(waiting.state, waiting.key.publicKey) : null,
      signInUrl: waiting?.page ?? null,
      reached,
      synced,
      failed,
    };
  };

  return {
    status,
    /** What this computer is called. */
    computer,
    /** Which of the server's devices this computer is. */
    device: () => (kept ? device(kept).id : null),
    /** Who the person is on their server, for the line under their name. */
    email: () => kept?.email ?? null,
    start: async () => {
      const row = (await db.select().from(appSettings).where(eq(appSettings.key, ROW)))[0];
      kept = row ? (Kept.safeParse(row.value).data ?? null) : null;
      try {
        token = kept?.token && sealer ? sealer.open(Buffer.from(kept.token, "base64"), BINDING) : null;
      } catch {
        token = null;
      }
      timer = setInterval(() => void sync(), SYNC_MS);
      timer.unref();
      void sync();
    },
    stop: () => {
      clearInterval(timer);
      clearTimeout(soon);
    },
    sync,
    /** One question of the server, as the person. Null when there's none, it's out of reach, or it doesn't know that one. */
    ask: async (path: string, body?: unknown, method?: string): Promise<unknown> => {
      if (!kept || !token) return null;
      try {
        return await call(kept.url, token, path, body, method);
      } catch (err) {
        if (err instanceof SignedOut) expired = true;
        return null;
      }
    },
    /** The agents connected there, while the sign-in lasts. */
    agents: () => (kept && token && !expired && !leaving ? agents : null),
    /** One prompt for them, as the person. The answer comes a line at a time, so only the start has a time limit. */
    askAgent: async (body: AskServerAgent, signal: AbortSignal): Promise<Response> => {
      if (!kept || !token) throw new SignedOut();
      const [late, timer] = lateStart();
      try {
        const answer = await ask(`${kept.url}/api/sync/agents/ask`, {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.any([signal, late.signal]),
          headers: { "cf-access-token": token, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if ((answer.status >= 300 && answer.status < 400) || answer.status === 401 || answer.status === 403) {
          expired = true;
          throw new SignedOut();
        }
        return answer;
      } finally {
        clearTimeout(timer);
      }
    },
    /** Something here changed: the server hears of it in a moment. */
    changed: () => {
      if (!kept) return;
      clearTimeout(soon);
      soon = setTimeout(() => void sync(), SETTLE_MS);
      soon.unref();
    },
    /** Opens the server's own page in the person's browser. Google refuses to sign anyone in inside an app's window. */
    signIn: async (typed: string): Promise<YourServer> => {
      waiting = null;
      failed = null;
      const url = serverAddress(typed);
      failed = url ? await look(url) : "address";
      if (!url || failed) return status();
      const [state, key] = [randomBytes(32).toString("base64url"), makeDeviceKey()];
      waiting = { url, state, key, page: `${url}/api/connect?${new URLSearchParams({ state, key: key.publicKey, port: String(port), name: computer })}`, until: now() + WAIT_MS };
      await open(waiting.page);
      return status();
    },
    cancel: (): YourServer => {
      waiting = null;
      failed = null;
      return status();
    },
    /** What the browser brings back. Works once, for the sign-in this server asked for. */
    finish: async (state: string, sealed: string): Promise<void> => {
      const mine = waiting;
      if (!mine || mine.state !== state || mine.until < now()) throw new Error("not a sign-in we asked for");
      waiting = null;
      failed = "sign-in";
      const as = openWith(mine.key, state, sealed);
      await inTurn(async () => {
        const { identity } = MeResponse.parse(await call(mine.url, as, "/me"));
        const same = kept?.url === mine.url && kept.sub === identity.sub;
        await save({ url: mine.url, email: identity.email, sub: identity.sub, token: sealer ? Buffer.from(sealer.seal(as, BINDING)).toString("base64") : null, base: same ? kept!.base : {}, projects: same ? kept!.projects : [], chats: same ? kept!.chats : [], choices: same ? kept!.choices : {} });
        token = as;
        expired = false;
        failed = null;
        agents = null;
        await syncPerson();
        await syncChoices();
        await syncAgents();
      });
      // The first time can be long. The browser needn't wait for it.
      void sync();
    },
    /** Forgets the server. This computer keeps the name and photo it has. */
    signOut: () => {
      leaving = true;
      return inTurn(async () => {
        leaving = false;
        await save(null);
        [token, waiting, expired, reached, failed, agents] = [null, null, false, true, null, null];
        return status();
      });
    },
  };
}
export type YourServerLink = ReturnType<typeof createYourServer>;
