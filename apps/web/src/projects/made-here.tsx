import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Icon, SectionHeader, type IconName } from "@unicron/ui";
import type { MadeItem, Session, TaskView } from "@warpcore/contracts";
import { ArtifactFrame } from "../artifacts/artifact-frame";
import { htmlBlocksIn } from "../artifacts/html-blocks";
import { api } from "../chat/api";
import { docPath, sessionPath } from "../chat/route";
import { usePolling } from "../tasks/tasks-state";

/** How many the row shows before See all. */
const FIRST = 8;
/** As many as fit across the narrowest panel, so See all has more to show. */
const FITS = 2;

const ICONS: Record<MadeItem["kind"], IconName> = { canvas: "document", note: "notebook", page: "code" };
const keyOf = (item: MadeItem) => (item.kind === "page" ? `${item.sessionId}:${item.seq}.${item.n}` : item.id);

/** Where it opens: beside the chat that made it, or at its own address when that chat is gone. */
export function madeHref(item: MadeItem): string {
  if (item.kind === "page") return sessionPath(item.sessionId, { kind: "page", seq: item.seq, n: item.n });
  return item.sessionId ? sessionPath(item.sessionId, { kind: item.kind, id: item.id }) : docPath(item.id);
}

/**
 * The newest thing each thread made. Several tasks can share one chat: the one that changed last has
 * the picture, so it isn't repeated down the list.
 */
export function madeByThread(items: readonly MadeItem[], tasks: readonly TaskView[]) {
  const byChat = new Map<string, MadeItem>();
  for (const item of items) if (item.sessionId && !byChat.has(item.sessionId)) byChat.set(item.sessionId, item);
  const latest = new Map<string, TaskView>();
  for (const task of tasks) {
    if (!task.sessionId) continue;
    const had = latest.get(task.sessionId);
    if (!had || task.updatedAt > had.updatedAt) latest.set(task.sessionId, task);
  }
  const byTask = new Map<string, MadeItem>();
  for (const [chat, task] of latest) {
    const item = byChat.get(chat);
    if (item) byTask.set(task.id, item);
  }
  return { byTask, byChat };
}

const NONE: MadeItem[] = [];

/**
 * What the project made, newest first. Read again when one of its chats changes, and now and then. A read
 * that fails keeps the last answer; with none yet nothing shows, and the threads are still there.
 */
export function useMade(projectId: string, chats: readonly Session[]): MadeItem[] {
  const [read, setRead] = useState<{ for: string; items: MadeItem[] } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const load = useCallback(() => {
    api.made(projectId).then(
      (items) => alive.current && setRead({ for: projectId, items }),
      () => undefined,
    );
  }, [projectId]);
  usePolling(load, 30_000);
  const changed = chats.reduce((last, chat) => (chat.updatedAt > last ? chat.updatedAt : last), "");
  const first = useRef(true);
  useEffect(() => {
    // The first read is the polling's own.
    if (first.current) first.current = false;
    else load();
  }, [changed, load]);
  return read?.for === projectId ? read.items : NONE;
}

/** Pages already read, so a picture that comes back into view draws at once. */
const sources = new Map<string, string | null>();

function usePageSource(item: MadeItem, wanted: boolean): string | null | undefined {
  const key = keyOf(item);
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!wanted || item.kind !== "page" || sources.has(key)) return;
    let current = true;
    api.messageAt(item.sessionId, item.seq).then(
      (message) => {
        sources.set(key, (message && htmlBlocksIn(message.content)[item.n - 1]?.source) ?? null);
        if (current) redraw((n) => n + 1);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [item, key, wanted]);
  return sources.get(key);
}

/** Whether it's on screen or nearly: a page runs only while its picture can be seen. */
function useNear() {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver((entries) => setNear(entries.at(-1)!.isIntersecting), { rootMargin: "100px" });
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, []);
  return { ref, near };
}

/** A small picture of it: a page as it draws, in its sandbox; a canvas or note as a sheet with its first words. */
function MadePicture({ item, size }: { item: MadeItem; size: "tile" | "row" }) {
  const { ref, near } = useNear();
  const source = usePageSource(item, near);
  const kind = (
    <span className="absolute inset-0 grid place-items-center text-muted-foreground">
      <Icon name={ICONS[item.kind]} size="sm" />
    </span>
  );
  return (
    <span ref={ref} aria-hidden="true" inert data-slot="made-picture" data-size={size} className="made-picture rounded-lg bg-background">
      {item.kind !== "page" ? (
        <span data-sheet="" className="flex flex-col gap-3 p-6 text-text-body">
          <span className="type-title">{item.title}</span>
          <span className="type-body whitespace-pre-line">{item.text}</span>
        </span>
      ) : near && source ? (
        <ArtifactPicture source={source} title={item.title} instead={kind} />
      ) : (
        kind
      )}
      <span className="absolute inset-0 rounded-lg rule-box" />
    </span>
  );
}

function ArtifactPicture({ source, title, instead }: { source: string; title: string; instead: ReactNode }) {
  const [drawn, setDrawn] = useState(false);
  return (
    <>
      {!drawn && instead}
      <span data-sheet="" className={drawn ? undefined : "opacity-0"}>
        <ArtifactFrame html={source} title={title} picture={{ instead: null }} onReady={() => setDrawn(true)} />
      </span>
    </>
  );
}

/** A picture that opens what it shows: a tile with its name, or alone at a thread row's end. */
export function MadeLink({ item, size }: { item: MadeItem; size: "tile" | "row" }) {
  const href = madeHref(item);
  if (size === "row")
    return (
      <a href={href} data-made={keyOf(item)} className="hit-area relative inline-flex rounded-lg">
        <span className="sr-only">Open {item.title}</span>
        <MadePicture item={item} size="row" />
      </a>
    );
  return (
    <a href={href} data-made={keyOf(item)} className="made-tile flex shrink-0 flex-col gap-1.5 rounded-lg hover:bg-state-hover active:bg-state-pressed">
      <MadePicture item={item} size="tile" />
      <span className="flex min-w-0 items-center gap-1.5 type-caption text-text-body">
        <span className="flex shrink-0 text-muted-foreground">
          <Icon name={ICONS[item.kind]} size="sm" />
        </span>
        <span className="truncate">{item.title}</span>
      </span>
    </a>
  );
}

/** What the project made, newest first, above its threads. Nothing made, nothing here. */
export function MadeHere({ items }: { items: MadeItem[] }) {
  const [all, setAll] = useState(false);
  const shown = useMemo(() => (all ? items : items.slice(0, FIRST)), [all, items]);
  if (items.length === 0) return null;
  return (
    <section aria-label="Made here" data-slot="made-here" className="flex shrink-0 flex-col gap-1 pb-4 rule-b">
      <SectionHeader
        title="Made here"
        level={3}
        action={
          items.length > FITS ? (
            <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll((on) => !on)}>
              {all ? "Show less" : "See all"}
            </Button>
          ) : undefined
        }
      />
      <div role="list" aria-label="Made here" className={all ? "flex flex-wrap gap-3" : "flex gap-3 overflow-x-auto pointer-fine:pb-1"}>
        {shown.map((item) => (
          <div key={keyOf(item)} role="listitem" className="shrink-0">
            <MadeLink item={item} size="tile" />
          </div>
        ))}
      </div>
    </section>
  );
}
