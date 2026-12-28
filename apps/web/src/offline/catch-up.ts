import { MeResponse, ProjectsResponse, type Message, type Session } from "@warpcore/contracts";
import { api, ApiFailure, apiRequest, OPEN_PAGE } from "../chat/api";
import { backend, forget, inTurn, joined, keepNewest, KEPT_CONVERSATIONS, markOf, offline, trim, wipes, type Index } from "../chat/offline-store";
import { notesApi } from "../notes/notes-api";
import { KEPT_NOTES } from "../notes/offline-notes";
import { keepsOffline, keptNow, sayKept } from "./setting";

/**
 * Brings everything this device keeps up to date (./setting.ts): chats that changed since, then every
 * project's notes and the app's own files. One pass at a time, while the app is open: iPhones give web
 * apps no time in the background. A pass that's cut off carries on where it was at the next one.
 */

/** Notes come whole, with no way to ask what changed, so they're read this often at most. */
export const NOTES_EVERY_MS = 30 * 60 * 1000;
/** Chats asked for at the same time. */
const AT_ONCE = 3;
/** As in public/sw.js. */
const ASSETS = "warpcore-assets-v1";

let running = false;
let waiting: Session[] | null = null;
/** Turned on just now: everything's due. */
let asked = false;
/** Who's signed in has been checked since the app opened, and the browser asked to hold on to what's saved. */
let checked = false;
/** Out of room, so not tried again until then. */
let fullUntil = 0;
/** Chats the server wouldn't give, by the version it wouldn't: one bad chat doesn't hold up the rest, or get asked for all day. */
const refused = new Map<string, string>();

/** Turned off, or signed out, since the pass began. */
class Stopped extends Error {}
class Full extends Error {}

const outOfRoom = (err: unknown) => err instanceof DOMException && err.name === "QuotaExceededError";

export async function catchUp(list: Session[], now = false) {
  if (now) {
    asked = true;
    fullUntil = 0;
  }
  if (Date.now() < fullUntil) return;
  if (running) {
    waiting = list;
    return;
  }
  running = true;
  try {
    await pass(list);
  } catch (err) {
    // Anything else is a lost connection or an expired sign-in, each with its own mark on screen. The next list tries again.
    if (err instanceof Full || outOfRoom(err)) {
      fullUntil = Date.now() + NOTES_EVERY_MS;
      sayKept({ state: "full" });
    } else if (err instanceof Stopped || keptNow().state === "saving") sayKept({ state: "idle" });
  } finally {
    running = false;
  }
  const next = waiting;
  waiting = null;
  if (next && keepsOffline()) await catchUp(next);
}

async function pass(list: Session[]) {
  const began = wipes();
  const goOn = () => {
    if (!keepsOffline() || wipes() !== began) throw new Stopped();
  };
  /** Checked again in turn, so nothing lands after everything was forgotten. */
  const keep = (work: () => Promise<void>) =>
    inTurn(async () => {
      goOn();
      await work();
    });

  if (!checked) await sameOwner();
  checked = true;
  goOn();
  const due = asked || Date.now() - ((await backend.get<number>("notes-at")) ?? 0) >= NOTES_EVERY_MS;
  asked = false;

  const index = (await backend.get<Index>("index")) ?? { ids: [] };
  // One being answered changes again when it's done.
  const stale = list.filter((s) => index.marks?.[s.id] !== markOf(s) && refused.get(s.id) !== markOf(s) && !s.replyState);
  const total = stale.length;
  let done = 0;
  // One chat that moved on is no news. A first save, or many, is worth a count.
  const say = () => total > AT_ONCE && sayKept({ state: "saving", done, total });
  say();
  const queue = [...stale];
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        goOn();
        await keepChat(s, keep);
        done += 1;
        say();
      }
    }),
  );

  await keepApp(keep);
  if (due) {
    await dropGone(list, index);
    await keepNotes(goOn, keep);
    await keep(() => backend.set("notes-at", Date.now()));
  }
  if (total === 0 && !due && keptNow().state === "saved") return;
  // Phones clear what a site saved when space runs low, unless it asked them not to.
  await navigator.storage?.persist?.().catch(() => false);
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  goOn();
  sayKept({ state: "saved", bytes: estimate?.usage ?? null });
}

type Keep = (work: () => Promise<void>) => Promise<void>;

/** The person's own notes and every active project's, with the list of projects that leads to them. */
async function keepNotes(goOn: () => void, keep: Keep) {
  const { projects } = await apiRequest(ProjectsResponse, "/projects");
  await keep(() => backend.set("projects:false", projects));
  for (const [id, name] of [["me", null] as const, ...projects.map((p) => [p.id, p.name] as const)]) {
    goOn();
    try {
      const read = await notesApi.notes(id);
      await keep(() => keepNewest("notes:", "notes-index", KEPT_NOTES, id, { read, name }, { opened: false }));
    } catch (err) {
      // A project this person can't read, or one with trouble of its own. The rest still count.
      if (!(err instanceof ApiFailure) || err.status === 401) throw err;
      if (err.status === 403 || err.status === 404) await keep(() => forget("notes:", "notes-index", id));
    }
  }
  const known = new Set(["me", ...projects.map((p) => p.id)]);
  const index = await backend.get<Index>("notes-index");
  for (const id of index?.ids ?? []) if (!known.has(id)) await keep(() => forget("notes:", "notes-index", id));
}

/** Someone else signed in on this device since: what's here isn't theirs to read. */
async function sameOwner() {
  const { identity } = await apiRequest(MeResponse, "/me");
  const owner = await backend.get<string>("owner");
  if (owner !== undefined && owner !== identity.sub) {
    await offline.forgetAll();
    await backend.set("owner", identity.sub);
    throw new Stopped();
  }
  await backend.set("owner", identity.sub);
}

async function keepChat(s: Session, keep: Keep) {
  try {
    let messages = await api.newestMessages(s.id);
    let more = messages.length === OPEN_PAGE;
    while (more) {
      const before = await offline.conversation(s.id);
      const older = before?.whole ? joined(before.messages, messages) : null;
      if (older) {
        messages = [...older, ...messages];
        break;
      }
      const page: Message[] = await api.earlierMessages(s.id, messages[0]!.seq, OPEN_PAGE);
      messages = [...page, ...messages];
      more = page.length === OPEN_PAGE;
    }
    await keep(() => keepNewest("conversation:", "index", KEPT_CONVERSATIONS, s.id, { session: s, messages, keptAt: Date.now(), whole: true }, { opened: false, mark: markOf(s) }));
  } catch (err) {
    if (!(err instanceof ApiFailure) || err.status === 401) throw err;
    // Deleted since the list was read.
    if (err.status === 404) await offline.forgetConversation(s.id);
    else refused.set(s.id, markOf(s));
  }
}

/** Kept, but not in the list: deleted elsewhere, or old or archived. The deleted go, and so do all but the last few opened. */
async function dropGone(list: Session[], index: Index) {
  const listed = new Set(list.map((s) => s.id));
  const others = index.ids.filter((id) => !listed.has(id));
  for (const [at, id] of others.entries()) {
    const gone = at >= KEPT_CONVERSATIONS || (await api.session(id).then(() => false, (err: unknown) => {
      if (err instanceof ApiFailure && err.status === 404) return true;
      throw err;
    }));
    if (gone) await offline.forgetConversation(id);
  }
}

/** Every file of the build that's open, so a screen never visited still opens. The service worker answers with them. */
async function keepApp(keep: Keep) {
  const build = document.querySelector<HTMLMetaElement>('meta[name="warpcore-build"]')?.content;
  if (!build || !("caches" in window) || !navigator.serviceWorker?.controller) return;
  if ((await backend.get<string>("app")) === build) return;
  const answer = await fetch(`/assets/files-${build}.json`);
  // The server has moved to a newer build. The reload for it comes back here.
  if (!answer.ok) return;
  const files = ((await answer.json()) as string[]).filter((path) => /^\/assets\/[\w.-]+$/.test(path));
  const assets = await caches.open(ASSETS);
  const queue = [...files];
  let missed = false;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        if (await assets.match(path, { ignoreVary: true })) continue;
        try {
          await assets.add(path);
        } catch (err) {
          if (outOfRoom(err)) throw new Full();
          missed = true;
        }
      }
    }),
  );
  if (!missed) await keep(() => backend.set("app", build));
}

/** Turned off: back to the last few opened. */
export async function letGo() {
  await Promise.all([trim("conversation:", "index", KEPT_CONVERSATIONS), trim("notes:", "notes-index", KEPT_NOTES)]).catch(() => {});
}

/** For tests. */
export function resetCatchUp() {
  running = false;
  waiting = null;
  asked = false;
  checked = false;
  fullUntil = 0;
  refused.clear();
}
