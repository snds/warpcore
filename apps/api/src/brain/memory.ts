import { createHash, randomUUID } from "node:crypto";
import { BrainError, lineDiff, type BrainItemId, type BrainItemKind, type BrainNote, type BrainProposal, type BrainProvider, type Citation, type ContextRequest } from "@warpcore/contracts";
import { noteLinks } from "@warpcore/contracts/note-links";
import { renameNote } from "@warpcore/contracts/note-rename";

/**
 * A brain held in memory (T2.2): the reference provider the contract suite runs against, and a stand-in for tests.
 * It names items the way the lightweight workspace will (by project and path, D18), answers by shared words, and
 * keeps every version so Undo is exact. Where the lightweight workspace keeps its files is still to be decided
 * (docs/plan/T2-start.md); this is the behaviour every provider must match, not that decision.
 */
export function createMemoryBrain(clock: () => number = Date.now): BrainProvider {
  type Item = { itemId: BrainItemId; projectId: string | null; path: string; kind: BrainItemKind; versions: string[] };
  const items = new Map<string, Item>();
  const proposals = new Map<string, BrainProposal>();
  const key = (projectId: string | null, path: string) => `${projectId ?? "-"}:${path}`;
  const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
  /** The same project and path always give the same id, as Synapse's index does. */
  const idFor = (projectId: string | null, path: string) => {
    // A note that moved away keeps the id its first path gave it, so a new note there gets the next one.
    for (let n = 1; ; n++) {
      const id = `item:${hash(n === 1 ? key(projectId, path) : `${key(projectId, path)}\0${n}`)}`;
      const holder = byId(id);
      if (!holder || (holder.projectId === projectId && holder.path === path)) return id;
    }
  };
  const kindOf = (path: string): BrainItemKind => (path.startsWith("memory/") ? "memory" : path.startsWith("decisions") ? "decision" : path.startsWith("rules") ? "rule" : "note");
  const toNote = (item: Item): BrainNote => {
    const text = item.versions.at(-1)!;
    return { itemId: item.itemId, projectId: item.projectId, kind: item.kind, path: item.path, text, version: item.versions.length, hash: hash(text) };
  };
  const words = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9$]+/).filter((w) => w.length > 2));
  const byId = (itemId: BrainItemId) => [...items.values()].find((i) => i.itemId === itemId) ?? null;

  const notesOf = (projectId: string | null) => [...items.values()].filter((i) => i.projectId === projectId).map(toNote);
  const linked = (itemId: BrainItemId) => {
    const item = byId(itemId);
    if (!item) throw new BrainError("not_found");
    return { note: toNote(item), scope: noteLinks(notesOf(item.projectId)) };
  };

  /** Makes a rename, or takes it back: every note it touches, or none when one of them changed since. */
  function moved(proposal: BrainProposal, state: "applied" | "undone"): BrainNote {
    const on = state === "applied";
    const [source, target] = on ? [proposal.from!, proposal.path] : [proposal.path, proposal.from!];
    const now = (n: { before: string | null; after: string }) => (on ? n.before! : n.after);
    const next = (n: { before: string | null; after: string }) => (on ? n.after : n.before!);
    const item = items.get(key(proposal.projectId, source));
    const others = (proposal.also ?? []).map((n) => ({ n, item: items.get(key(proposal.projectId, n.path)) }));
    if (item?.versions.at(-1) !== now(proposal) || items.has(key(proposal.projectId, target)) || others.some((o) => o.item?.versions.at(-1) !== now(o.n))) throw new BrainError("changed");
    items.delete(key(proposal.projectId, source));
    items.set(key(proposal.projectId, target), item);
    item.path = target;
    item.versions.push(next(proposal));
    for (const o of others) o.item!.versions.push(next(o.n));
    proposal.state = state;
    return toNote(item);
  }

  return {
    kind: "lite",

    async context(request: ContextRequest) {
      const asked = words(request.question);
      const scoped = [...items.values()].filter((i) => (request.items ? request.items.includes(i.itemId) : request.projectId === null || i.projectId === request.projectId));
      const sources: Citation[] = scoped
        .map((item) => {
          const text = item.versions.at(-1)!;
          const shared = [...words(text)].filter((w) => asked.has(w)).length;
          return { item, text, shared };
        })
        .filter((s) => s.shared > 0)
        .sort((a, b) => b.shared - a.shared)
        .slice(0, request.limit ?? 5)
        .map(({ item, text }) => ({ itemId: item.itemId, projectId: item.projectId, path: item.path, lines: { from: 1, to: Math.max(1, text.split("\n").length) }, text, hash: hash(text) }));
      return { sources, asOf: new Date(clock()).toISOString() };
    },

    async notes(projectId) {
      return notesOf(projectId);
    },

    async links(itemId) {
      const { note, scope } = linked(itemId);
      return scope.links(note);
    },

    async backlinks(itemId) {
      const { note, scope } = linked(itemId);
      return scope.backlinks(note);
    },

    async suggest(projectId, prefix) {
      return noteLinks(notesOf(projectId)).suggest(prefix);
    },

    async nameItem(projectId, path) {
      return items.get(key(projectId, path))?.itemId ?? idFor(projectId, path);
    },

    async resolve(itemId) {
      const item = byId(itemId);
      return item ? toNote(item) : null;
    },

    async propose({ projectId, path, after }) {
      const current = items.get(key(projectId, path));
      const before = current ? current.versions.at(-1)! : null;
      const proposal: BrainProposal = {
        id: randomUUID(), itemId: current?.itemId ?? null, projectId, path, before, after, diff: lineDiff(before, after), state: "waiting", createdAt: new Date(clock()).toISOString(),
      };
      proposals.set(proposal.id, proposal);
      return { ...proposal };
    },

    async renames() {
      return true;
    },

    async rename(itemId, path) {
      const { note } = linked(itemId);
      const plan = renameNote(notesOf(note.projectId), itemId, path);
      const [own, ...also] = plan.notes;
      const proposal: BrainProposal = {
        id: randomUUID(), itemId, projectId: note.projectId, path, from: plan.from, before: own!.before, after: own!.after, diff: own!.diff, also, state: "waiting", createdAt: new Date(clock()).toISOString(),
      };
      proposals.set(proposal.id, proposal);
      return { ...proposal };
    },

    async proposals(projectId) {
      return [...proposals.values()].filter((p) => p.projectId === projectId).reverse().map((p) => ({ ...p }));
    },

    async apply(proposalId) {
      const proposal = proposals.get(proposalId);
      if (!proposal) throw new BrainError("not_found");
      if (proposal.state !== "waiting") throw new BrainError("not_waiting");
      if (proposal.from !== undefined) return moved(proposal, "applied");
      const k = key(proposal.projectId, proposal.path);
      if ((items.get(k)?.versions.at(-1) ?? null) !== proposal.before) throw new BrainError("changed");
      const item = items.get(k) ?? { itemId: idFor(proposal.projectId, proposal.path), projectId: proposal.projectId, path: proposal.path, kind: kindOf(proposal.path), versions: [] };
      item.versions.push(proposal.after);
      items.set(k, item);
      proposal.state = "applied";
      return toNote(item);
    },

    async undo(proposalId) {
      const proposal = proposals.get(proposalId);
      if (proposal?.state !== "applied") return null;
      if (proposal.from !== undefined) return moved(proposal, "undone");
      const k = key(proposal.projectId, proposal.path);
      const item = items.get(k);
      if (!item) return null;
      proposal.state = "undone";
      if (proposal.before === null) {
        items.delete(k);
        return null;
      }
      // A new version with the old text: the history keeps every step, and the text is exactly as it was.
      item.versions.push(proposal.before);
      return toNote(item);
    },
  };
}
