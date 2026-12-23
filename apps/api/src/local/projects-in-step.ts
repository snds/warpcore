import { z } from "zod";
import { ProjectResponse, ProjectsResponse, type Project, type UpdateProjectRequest } from "@warpcore/contracts";
import { toProject, type ProjectStore } from "../projects/store";

/** What of a project is the same on every device. Its context folder isn't: a path means something on one computer only. */
const Shared = z.object({
  name: z.string(),
  archived: z.boolean(),
  status: z.enum(["active", "planning", "paused"]),
  icon: z.string().nullable(),
  swatch: z.number().nullable(),
  pinned: z.boolean(),
  unread: z.boolean(),
  instructions: z.string(),
  /** The repos and which is the default go together: a default has to be one of them. */
  code: z.object({ repos: z.array(z.object({ remote: z.string(), baseRef: z.string() })), defaultRepo: z.string().nullable() }),
  linear: z.boolean(),
  notify: z.enum(["needs_you", "needs_you_and_done", "nothing"]),
});
type Shared = z.infer<typeof Shared>;
type Field = keyof Shared;
const FIELDS = Object.keys(Shared.shape) as Field[];

/** One project on both sides, and what both last had. A side that's null had it deleted, and it isn't sent there again. */
export const Pair = z.object({ here: z.string().nullable(), there: z.string().nullable(), base: Shared });
export type Pair = z.infer<typeof Pair>;

export const sharedOf = (it: Project): Shared => ({
  name: it.name,
  archived: it.archived,
  status: it.status ?? "active",
  icon: it.icon ?? null,
  swatch: it.swatch ?? null,
  pinned: it.pinned ?? false,
  unread: it.unread ?? false,
  instructions: it.instructions ?? "",
  code: { repos: (it.repos ?? []).map(({ remote, baseRef }) => ({ remote, baseRef })), defaultRepo: it.defaultRepo ?? null },
  linear: it.linear ?? true,
  notify: it.notify ?? "needs_you",
});
/** A project nobody has touched. Met for the first time, a side that set something wins over one that didn't. */
const untouched = (name: string): Shared => sharedOf({ name, archived: false } as Project);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Each field goes the way it changed. Changed on both sides, the server's stands. */
export function joinShared(base: Shared, here: Shared, there: Shared): Shared {
  return Object.fromEntries(FIELDS.map((it) => [it, same(there[it], base[it]) ? here[it] : there[it]])) as Shared;
}
/** What to ask a side to change, or null when it has it all. */
function change(from: Shared, to: Shared): UpdateProjectRequest | null {
  const parts = FIELDS.filter((it) => !same(from[it], to[it])).map((it) => (it === "code" ? to.code : { [it]: to[it] }));
  return parts.length > 0 ? (Object.assign({}, ...parts) as UpdateProjectRequest) : null;
}

/** Asks the server as the person. `null`: it said the thing isn't there, or that a name is taken. */
export type Ask = (path: string, send?: { method: "POST" | "PATCH"; body: unknown }) => Promise<unknown>;

const byName = (name: string) => name.trim().toLowerCase();

/**
 * Brings the projects here and on the person's server together, once. Those with one name are one project.
 *
 * Deleting takes a project's chats with it, for good. So one deleted on one side becomes inactive on the other, where
 * the person can bring it back or delete it too.
 */
export async function joinProjects({ store, sub, ask, pairs }: { store: ProjectStore; sub: string; ask: Ask; pairs: Pair[] }): Promise<Pair[]> {
  const there = ProjectsResponse.parse(await ask("/projects?archived=true")).projects.filter((it) => !it.unsorted);
  const here = (await store.list(sub, { archived: true })).map(toProject).filter((it) => !it.unsorted);
  const [left, right] = [new Map(here.map((it) => [it.id, it])), new Map(there.map((it) => [it.id, it]))];
  const next: Pair[] = [];

  const put = async (id: string, from: Shared, to: Shared) => {
    const wanted = change(from, to);
    if (!wanted) return true;
    const made = await store.update(sub, id, wanted);
    return made !== null && typeof made !== "string";
  };
  const send = async (id: string, from: Shared, to: Shared) => {
    const wanted = change(from, to);
    return !wanted || (await ask(`/projects/${id}`, { method: "PATCH", body: wanted })) !== null;
  };
  /** Both have it. Kept as it was when a side refuses (a name already in use there), to be tried again. */
  const settle = async (a: Project, b: Project, base: Shared) => {
    const [mine, theirs] = [sharedOf(a), sharedOf(b)];
    const both = joinShared(base, mine, theirs);
    const done = (await put(a.id, mine, both)) && (await send(b.id, theirs, both));
    next.push({ here: a.id, there: b.id, base: done ? both : base });
  };

  // None of several left there: a server set up again from nothing, not a person deleting each one.
  const known = pairs.filter((it) => it.here && it.there);
  const again = known.length > 1 && !known.some((it) => right.has(it.there!));
  for (const pair of again ? [] : pairs) {
    const [a, b] = [pair.here && left.get(pair.here), pair.there && right.get(pair.there)];
    if (pair.here) left.delete(pair.here);
    if (pair.there) right.delete(pair.there);
    if (a && b) await settle(a, b, pair.base);
    else if (a) {
      if (pair.there && !a.archived) await store.update(sub, a.id, { archived: true });
      next.push({ ...pair, there: null });
    } else if (b) {
      if (pair.here && !b.archived) await ask(`/projects/${b.id}`, { method: "PATCH", body: { archived: true } });
      next.push({ ...pair, here: null });
    }
  }
  for (const a of left.values()) {
    let b = [...right.values()].find((it) => byName(it.name) === byName(a.name));
    if (b) right.delete(b.id);
    else {
      const made = await ask("/projects", { method: "POST", body: { name: a.name, partition: a.partition } });
      if (made === null) continue;
      b = ProjectResponse.parse(made).project;
    }
    await settle(a, b, untouched(a.name));
  }
  for (const b of right.values()) {
    const made = await store.create(sub, b.name, b.partition);
    if ("taken" in made) continue;
    await settle(toProject(made), b, untouched(b.name));
  }
  return next;
}
