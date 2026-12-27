import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ChatHeadsResponse, ChatMarksResponse, ChatMessagesResponse, type ChatHead, type ChatMessage } from "@warpcore/contracts/sync";
import type { ChatCopies } from "../sessions/copies";
import type { SessionStore } from "../sessions/store";
import type { Pair as ProjectPair } from "./projects-in-step";

/** What of a chat can change without a word said in it. `project` is by its id here. */
const About = z.object({ title: z.string().nullable(), namedBy: z.enum(["person", "auto"]).nullable(), project: z.string().nullable(), pinned: z.boolean(), archived: z.boolean() });
type About = z.infer<typeof About>;

/** One chat, the same id on both sides, as both last had it. `gone`: one side is without it, and stays so. */
export const ChatPair = z.object({ id: z.string(), updatedAt: z.string(), about: About, gone: z.boolean().optional() });
export type ChatPair = z.infer<typeof ChatPair>;

/** Asks the server as the person. Null: it isn't there, or it changed meanwhile. */
export type AskChats = (path: string, send?: { method: "PUT" | "DELETE"; body?: unknown }) => Promise<unknown>;

type Side = {
  marks: (id: string) => Promise<{ id: string; seq: number }[] | null>;
  read: (id: string, after: number) => Promise<{ messages: ChatMessage[]; more: boolean } | null>;
  put: (body: { chat: ChatHead; after: number; messages: ChatMessage[]; more: boolean; expect: string | null }) => Promise<boolean>;
};

const SAVE_EVERY = 20;

/**
 * Brings the chats here and on the person's server together, once. Messages are only added, so the side that said
 * more is copied to the other. Said on both while apart, neither is mixed: the one from here becomes a chat of its own.
 *
 * `keep` saves how far it got, so a long first time goes on where it stopped.
 */
export async function joinChats({ copies, store, sub, ask, pairs, projects, busy, computer, keep }: {
  copies: ChatCopies;
  store: Pick<SessionStore, "remove">;
  sub: string;
  ask: AskChats;
  pairs: ChatPair[];
  projects: ProjectPair[];
  busy: (id: string) => boolean;
  computer: string;
  keep: (pairs: ChatPair[]) => Promise<void>;
}): Promise<void> {
  const said = await ask("/sync/chats");
  // A server from before this: its chats wait until it's updated.
  if (said === null) return;
  const there = new Map(ChatHeadsResponse.parse(said).chats.map((it) => [it.id, it]));
  const here = new Map((await copies.heads(sub)).map((it) => [it.id, it]));
  const toHere = new Map(projects.filter((it) => it.there).map((it) => [it.there!, it.here]));
  const toThere = new Map(projects.filter((it) => it.here).map((it) => [it.here!, it.there]));

  const hereSide: Side = { marks: (id) => copies.marks(sub, id), read: (id, after) => copies.messages(sub, id, after), put: (body) => (busy(body.chat.id) ? Promise.resolve(false) : copies.put(sub, body)) };
  const thereSide: Side = {
    marks: async (id) => ChatMarksResponse.nullable().parse(await ask(`/sync/chats/${id}/marks`))?.marks ?? null,
    read: async (id, after) => ChatMessagesResponse.nullable().parse(await ask(`/sync/chats/${id}/messages?after=${after}`)),
    put: async (body) => (await ask(`/sync/chats/${body.chat.id}`, { method: "PUT", body })) !== null,
  };

  const next = new Map(pairs.map((it) => [it.id, it]));
  // None left there, or none of several: a server set up again from nothing, not a person deleting each one.
  const known = pairs.filter((it) => !it.gone && here.has(it.id));
  if (there.size === 0 || (known.length > 1 && !known.some((it) => there.has(it.id)))) next.clear();

  /** Undefined: its project isn't on the other side, so the chat has no place there either. */
  const place = (map: Map<string, string | null>, id: string | null) => (id === null ? null : (map.get(id) ?? undefined));
  const about = (it: ChatHead, project: string | null): About => ({ title: it.title, namedBy: it.namedBy, project, pinned: it.pinned, archived: it.archived });
  const headFor = (it: ChatHead, said: About, project: string | null): ChatHead => ({ ...it, title: said.title, namedBy: said.namedBy, pinned: said.pinned, archived: said.archived, projectId: project });

  /** Copies what `from` has after `after`. The first piece says when the other side last changed, and the rest that nobody else wrote. */
  const copy = async (from: Side, to: Side, chat: ChatHead, after: number, had: ChatHead | undefined) => {
    for (let at = after, first = true; ; first = false) {
      const some = await from.read(chat.id, at);
      if (!some) return false;
      if (!(await to.put({ chat, after: at, ...some, expect: had ? had.updatedAt : first ? null : chat.createdAt }))) return false;
      if (!some.more) return true;
      at = some.messages.at(-1)!.seq;
    }
  };

  let since = 0;
  const done = async (pair: ChatPair) => {
    next.set(pair.id, pair);
    if (++since % SAVE_EVERY === 0) await keep([...next.values()]);
  };

  // The server's first: its project chats take their place here before any from here is sent.
  for (const id of new Set([...there.keys(), ...here.keys(), ...next.keys()])) {
    const [a, b, was] = [here.get(id), there.get(id), next.get(id)];
    if (!a && !b) {
      next.delete(id);
      continue;
    }
    if (was?.gone || b?.busy || busy(id)) continue;

    if (a && b) {
      const [mine, theirs] = [about(a, a.projectId), about(b, place(toHere, b.projectId) ?? (b.projectId === null ? null : (was?.about.project ?? a.projectId)))];
      const base = was?.about ?? theirs;
      const both = Object.fromEntries((["title", "namedBy", "project", "pinned", "archived"] as const).map((it) => [it, theirs[it] === base[it] ? mine[it] : theirs[it]])) as About;
      // A name and who gave it go together.
      both.namedBy = (theirs.title === base.title ? mine : theirs).namedBy;
      const [saidHere, saidThere] = [a.updatedAt !== was?.updatedAt, b.updatedAt !== was?.updatedAt];
      const projectThere = both.project === theirs.project ? b.projectId : place(toThere, both.project);
      // Moved into a project the other side is without: it waits, as it was.
      if (projectThere === undefined) continue;
      const [forHere, forThere] = [(it: ChatHead) => headFor(it, both, both.project), (it: ChatHead) => headFor(it, both, projectThere)];
      const same = JSON.stringify([mine, theirs]) === JSON.stringify([both, both]);
      if (!saidHere && !saidThere && same) continue;

      if (a.updatedAt === b.updatedAt || (!saidHere && !saidThere)) {
        // Nothing new said: only what's about it.
        const ok = (JSON.stringify(mine) === JSON.stringify(both) || (await copies.put(sub, { chat: forHere(a), after: a.lastSeq, messages: [], more: false, expect: a.updatedAt }))) && (JSON.stringify(theirs) === JSON.stringify(both) || (await thereSide.put({ chat: forThere(b), after: b.lastSeq, messages: [], more: false, expect: b.updatedAt })));
        if (ok) await done({ id, updatedAt: a.updatedAt, about: both });
        continue;
      }
      const [left, right] = [await hereSide.marks(id), await thereSide.marks(id)];
      if (!left || !right) continue;
      const agree = left.findIndex((it, i) => right[i]?.id !== it.id);
      const length = agree < 0 ? left.length : agree;
      const common = left[length - 1]?.seq ?? 0;
      const [moreHere, moreThere] = [left.length > length, right.length > length];
      let fromHere = saidHere && !saidThere;
      if (saidHere && saidThere) {
        fromHere = moreHere && !moreThere;
        if (moreHere && moreThere) {
          // Said on both sides while apart: what was said here goes on as its own chat, whole.
          const other = randomUUID();
          const ids = new Map(left.map((it) => [it.id, randomUUID() as string]));
          const twin: ChatHead = { ...a, id: other, kind: "conversation", title: `${(a.title ?? "Chat").slice(0, 150)} (from ${computer})`, namedBy: "person", imported: null };
          const renamed: Side = { ...hereSide, read: async (_, after) => hereSide.read(id, after).then((some) => some && { ...some, messages: some.messages.map((it) => ({ ...it, id: ids.get(it.id) ?? randomUUID(), replyToId: it.replyToId ? (ids.get(it.replyToId) ?? null) : null })) }) };
          if (!(await copy(renamed, hereSide, twin, 0, undefined))) continue;
        }
      }
      const moved = fromHere ? await copy(hereSide, thereSide, forThere(a), common, b) : await copy(thereSide, hereSide, forHere(b), common, a);
      if (!moved) continue;
      // The side it came from may still need the other's name for it.
      const source = fromHere ? a : b;
      const settled = fromHere
        ? JSON.stringify(mine) === JSON.stringify(both) || (await copies.put(sub, { chat: forHere(a), after: a.lastSeq, messages: [], more: false, expect: a.updatedAt }))
        : JSON.stringify(theirs) === JSON.stringify(both) || (await thereSide.put({ chat: forThere(b), after: b.lastSeq, messages: [], more: false, expect: b.updatedAt }));
      if (settled) await done({ id, updatedAt: source.updatedAt, about: both });
      continue;
    }

    const only = (a ?? b)!;
    const project = place(a ? toThere : toHere, only.projectId);
    if (was) {
      // Deleted with its project: the project is only inactive on this side, and keeps its chats.
      if (project === undefined) await done({ ...was, gone: true });
      // Deleted by itself. If nothing was said since, it goes here too; if something was, it comes back.
      else if (only.updatedAt === was.updatedAt) {
        if (a) await store.remove(sub, id);
        else await ask(`/sessions/${id}`, { method: "DELETE" });
        next.delete(id);
        continue;
      }
      if (project === undefined) continue;
    }
    // Nothing said yet, or its project isn't there.
    if (only.lastSeq === 0 || project === undefined) continue;
    if (b && b.kind === "project_chat" && project) await copies.stepAside(sub, project, id, `${(b.title ?? "Project chat").slice(0, 150)} (from ${computer})`);
    if (await copy(a ? hereSide : thereSide, a ? thereSide : hereSide, { ...only, projectId: project }, 0, undefined)) await done({ id, updatedAt: only.updatedAt, about: about(only, a ? only.projectId : project) });
  }
  await keep([...next.values()]);
}
