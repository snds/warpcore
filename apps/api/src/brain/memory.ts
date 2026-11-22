import { createHash, randomUUID } from "node:crypto";
import type { BrainItemId, BrainItemKind, BrainNote, BrainProposal, BrainProvider, Citation, ContextRequest } from "@warpcore/contracts";

/**
 * A brain held in memory (T2.2): the reference provider the contract suite runs against, and a stand-in for tests.
 * It names items the way the lightweight workspace will (by project and path, D18), answers by shared words, and
 * keeps every version so Undo is exact. Where the lightweight workspace keeps its files is still to be decided
 * (docs/plan/T2-start.md); this is the behaviour every provider must match, not that decision.
 */
export function createMemoryBrain(clock: () => number = Date.now): BrainProvider {
  type Item = { itemId: BrainItemId; projectId: string | null; path: string; kind: BrainItemKind; versions: string[] };
  const items = new Map<string, Item>();
  const proposals = new Map<string, BrainProposal & { applied: boolean; previous: string | null }>();
  const key = (projectId: string | null, path: string) => `${projectId ?? "-"}:${path}`;
  const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
  /** The same project and path always give the same id, as Synapse's index does. */
  const idFor = (projectId: string | null, path: string) => `item:${hash(key(projectId, path))}`;
  const kindOf = (path: string): BrainItemKind => (path.startsWith("memory/") ? "memory" : path.startsWith("decisions") ? "decision" : path.startsWith("rules") ? "rule" : "note");
  const toNote = (item: Item): BrainNote => {
    const text = item.versions.at(-1)!;
    return { itemId: item.itemId, projectId: item.projectId, kind: item.kind, path: item.path, text, version: item.versions.length, hash: hash(text) };
  };
  const words = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9$]+/).filter((w) => w.length > 2));
  const byId = (itemId: BrainItemId) => [...items.values()].find((i) => i.itemId === itemId) ?? null;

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
      return [...items.values()].filter((i) => i.projectId === projectId).map(toNote);
    },

    async nameItem(projectId, path) {
      return idFor(projectId, path);
    },

    async resolve(itemId) {
      const item = byId(itemId);
      return item ? toNote(item) : null;
    },

    async propose({ projectId, path, after }) {
      const current = items.get(key(projectId, path));
      const before = current ? current.versions.at(-1)! : null;
      const diff = [...(before ?? "").split("\n").map((l) => `-${l}`), ...after.split("\n").map((l) => `+${l}`)].join("\n");
      const proposal = { id: randomUUID(), itemId: current?.itemId ?? null, projectId, path, before, after, diff, applied: false, previous: before };
      proposals.set(proposal.id, proposal);
      const { applied: _a, previous: _p, ...shown } = proposal;
      return shown;
    },

    async apply(proposalId) {
      const proposal = proposals.get(proposalId);
      if (!proposal || proposal.applied) throw new Error("no such proposal waiting");
      const k = key(proposal.projectId, proposal.path);
      const item = items.get(k) ?? { itemId: idFor(proposal.projectId, proposal.path), projectId: proposal.projectId, path: proposal.path, kind: kindOf(proposal.path), versions: [] };
      item.versions.push(proposal.after);
      items.set(k, item);
      proposal.applied = true;
      return toNote(item);
    },

    async undo(proposalId) {
      const proposal = proposals.get(proposalId);
      if (!proposal?.applied) return null;
      const k = key(proposal.projectId, proposal.path);
      const item = items.get(k);
      if (!item) return null;
      if (proposal.previous === null) {
        items.delete(k);
        proposal.applied = false;
        return null;
      }
      // A new version with the old text: the history keeps every step, and the text is exactly as it was.
      item.versions.push(proposal.previous);
      proposal.applied = false;
      return toNote(item);
    },
  };
}
