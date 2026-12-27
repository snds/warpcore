import { BRAIN_WIRE, BrainAbout, BrainError, BrainWireError, type BrainNote, type BrainProvider, type BrainWireCall } from "@warpcore/contracts";
import { noteLinks } from "@warpcore/contracts/note-links";
import type { z } from "zod";
import type { LiteProject } from "./lite";

export type RemoteBrainOptions = {
  /** The service's base address, such as `http://my-notes:7600`. Calls go to `<url>/v1/<call>`. */
  url: string;
  token: string;
  /** Whose brain: an opaque id, never an email (createBrains hashes the Access subject). */
  person: string;
  /** The person's projects, so each call can carry the project's folder beside its id (D17). */
  projects: () => Promise<LiteProject[]>;
  fetch?: typeof fetch;
  /** Per call. A service that takes longer counts as unavailable. */
  timeoutMs?: number;
};

/**
 * "Your own" brain (T2.5, D20): a client for someone's own workspace system, run as a small web service that answers
 * the brain calls (packages/contracts/src/brain-wire.ts, docs/brain/your-own.md).
 *
 * Every answer is checked against the wire schema before it's used. A refusal the contract knows becomes that
 * `BrainError`; anything else (a 5xx, a timeout, a body that doesn't match) becomes `unavailable`, so a service that
 * misbehaves can never put an unchecked note in front of a person or an agent. The token never leaves this module.
 */
export function createRemoteBrain(options: RemoteBrainOptions): BrainProvider & { about(): Promise<BrainAbout> } {
  const base = options.url.replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  let about: Promise<BrainAbout> | null = null;

  const send = async (path: string, init: RequestInit): Promise<{ status: number; body: unknown }> => {
    const response = await doFetch(`${base}${path}`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${options.token}`, accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    }).catch(() => {
      throw new BrainError("unavailable");
    });
    const body = await response.json().catch(() => undefined);
    return { status: response.status, body };
  };

  const getAbout = () => {
    about ??= send("/v1/about", { method: "GET" }).then(({ status, body }) => {
      const parsed = BrainAbout.safeParse(body);
      if (status !== 200 || !parsed.success) throw new BrainError("unavailable");
      return parsed.data;
    });
    // A failed look isn't remembered, so the service can come back.
    about.catch(() => (about = null));
    return about;
  };

  const folderOf = async (projectId: string | null) =>
    projectId === null ? null : ((await options.projects()).find((p) => p.id === projectId)?.folder ?? null);

  async function call<K extends BrainWireCall>(name: K, request: Omit<z.input<(typeof BRAIN_WIRE)[K]["request"]>, "person">): Promise<z.infer<(typeof BRAIN_WIRE)[K]["response"]>> {
    const { status, body } = await send(`/v1/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...request, person: options.person }),
    });
    if (status === 200) {
      const parsed = BRAIN_WIRE[name].response.safeParse(body);
      if (parsed.success) return parsed.data as z.infer<(typeof BRAIN_WIRE)[K]["response"]>;
      throw new BrainError("unavailable");
    }
    const refusal = status >= 400 && status < 500 ? BrainWireError.safeParse(body) : null;
    throw new BrainError(refusal?.success ? refusal.data.error.code : "unavailable");
  }

  const writable = async () => {
    if (!(await getAbout()).writes) throw new BrainError("read_only");
  };

  async function notes(projectId: string | null): Promise<BrainNote[]> {
    const found = await call("notes", { projectId, projectFolder: await folderOf(projectId) });
    return found.notes.filter((n) => n.projectId === projectId);
  }
  const resolve = async (itemId: string) => (await call("resolve", { itemId })).note;

  /** Services written before the link calls don't say `links`, so their links are worked out from their notes. */
  const answersLinks = async () => (await getAbout()).links === true;
  async function linked(itemId: string) {
    const note = await resolve(itemId);
    if (!note) throw new BrainError("not_found");
    return note;
  }

  return {
    kind: "own",
    about: getAbout,
    async context(request) {
      const answer = await call("context", { ...request, projectFolder: await folderOf(request.projectId) });
      // TX11 holds even if the service gets it wrong: a source from outside the scope is dropped.
      return { ...answer, sources: answer.sources.filter((s) => s.projectId === request.projectId) };
    },
    notes,
    async nameItem(projectId, path) {
      return (await call("nameItem", { projectId, projectFolder: await folderOf(projectId), path })).itemId;
    },
    resolve,
    async links(itemId) {
      const note = await linked(itemId);
      if (!(await answersLinks())) return noteLinks(await notes(note.projectId)).links(note);
      const { links } = await call("links", { itemId });
      // TX11: a link never reaches a note outside its own scope, whatever the service says.
      return links.map((l) => ({ ...l, to: l.to.filter((t) => t.projectId === note.projectId) }));
    },
    async backlinks(itemId) {
      const note = await linked(itemId);
      if (!(await answersLinks())) return noteLinks(await notes(note.projectId)).backlinks(note);
      return (await call("backlinks", { itemId })).backlinks.filter((b) => b.projectId === note.projectId);
    },
    async suggest(projectId, prefix) {
      if (!(await answersLinks())) return noteLinks(await notes(projectId)).suggest(prefix);
      const { suggestions } = await call("suggest", { projectId, projectFolder: await folderOf(projectId), prefix });
      return suggestions.filter((s) => s.projectId === projectId);
    },
    async propose(change) {
      await writable();
      return (await call("propose", { ...change, projectFolder: await folderOf(change.projectId) })).proposal;
    },
    async renames() {
      const { writes, rename } = await getAbout();
      return writes && rename === true;
    },
    async rename(itemId, path) {
      if (!(await this.renames())) throw new BrainError("read_only");
      const note = await linked(itemId);
      const { proposal } = await call("rename", { itemId, path });
      // TX11: a rename stays in the note's own scope, whatever the service says.
      if (proposal.projectId !== note.projectId) throw new BrainError("unavailable");
      return proposal;
    },
    async proposals(projectId) {
      if (!(await getAbout()).writes) return [];
      const { proposals } = await call("proposals", { projectId, projectFolder: await folderOf(projectId) });
      return proposals.filter((p) => p.projectId === projectId);
    },
    async apply(proposalId) {
      await writable();
      return (await call("apply", { proposalId })).note;
    },
    async undo(proposalId) {
      await writable();
      return (await call("undo", { proposalId })).note;
    },
  };
}
