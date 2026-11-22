# T2 phase start: one brain, three providers

Item [T2.1](../../IMPLEMENTATION_PLAN.md#t2--brain-provider-and-the-lightweight-workspace), written
2026-11-21 before the providers. T2 gives Warpcore one brain interface, so it works without
Synapse, with Synapse, or with the person's own system ([D15](../../DECISIONS.md#d15),
[D16](../../DECISIONS.md#d16), [D18](../../DECISIONS.md#d18)).

## What's built, and what waits

| Item | State | Why |
|---|---|---|
| T2.2 the interface and its contract suite | Built | `packages/contracts/src/brain.ts`: context with citations and an "as of" time, notes, stable item ids, proposals with diff, apply and undo. `BRAIN_CONTRACT` is the suite every provider passes; `apps/api/src/brain/memory.ts` is the reference provider it runs against |
| T2.8 the context chip | Built | It shows a state and what to do, never a reason or Synapse's name |
| T2.3 the lightweight provider | Built, not yet wired in | `apps/api/src/brain/lite.ts` passes `BRAIN_CONTRACT`. Files laid out as Synapse's blank workspace ([D18](../../DECISIONS.md#d18)): the person's own in `workspace/`, each project's notes in its own folder ([D19](../../DECISIONS.md#d19)). Ids are Synapse's: `n-` and 8 letters in each file's frontmatter, minted with BLAKE3 from the seed and the path Synapse would use (`07-projects/<folder>/…`). Still to do: the server copy that syncs the folders, and the routes that use it (T2.6, T2.7) |
| T2.4 the Synapse provider | Waits on Synapse L8.2–L8.5 | Synapse's brain API v2 isn't built yet |
| T2.5 "your own" provider | Waits on the TRD open question (decide by 2026-12-05) | How someone's own system plugs in |
| T2.6, T2.7, T2.9 | Wait on T2.3 or T2.4 | They show what a provider answers |

## The question this phase found (K5)

D18 makes the lightweight workspace Synapse's blank workspace, which is a set of files. D17 puts each
project in a folder on each computer. But today only the server runs Warpcore's code, and it can't
read a Mac's folders until the desktop shell and coordinator exist (T4, T5). So where the
lightweight workspace's files live decides what T2.3 builds. It's asked as [K5](../../ASKS.md#k5).

## Assumptions

| # | Assumption | Undo cost |
|---|---|---|
| A1 | Item ids are made from the project and the item's path inside the blank workspace's layout, the way Synapse's index makes them, so a person who adds Synapse keeps their ids and their locks (D18) | Low |
| A2 | A citation carries the item's content hash when it was read; a later change makes it stale (TS24) | None |
| A3 | Undo writes a new version with the old text, so the history keeps every step and the text is exact | None |
