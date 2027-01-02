import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge, Icon, IconButton, SectionHeader, type IconName } from "@unicron/ui";
import { isTaskEnded, type MadeItem, type Session, type TaskView } from "@warpcore/contracts";
import { ArtifactFrame } from "../artifacts/artifact-frame";
import { htmlBlocksIn } from "../artifacts/html-blocks";
import { api } from "../chat/api";
import { docPath, sessionPath, type Beside } from "../chat/route";
import { useThreadHref } from "../chat/thread-href";
import { useRoute } from "../shell/navigation";
import { When } from "../shell/when";
import { usePolling } from "../tasks/tasks-state";
import "./made-here.css";

/** How many a thread shows under itself; the rest are in the row above the threads. */
const PER_THREAD = 8;

const ICONS: Record<MadeItem["kind"], IconName> = { canvas: "document", note: "notebook", page: "code" };
export const keyOf = (item: MadeItem) => (item.kind === "page" ? `${item.sessionId}:${item.seq}.${item.n}` : item.id);

/** It, as what an address opens next to its chat. */
export const besideOf = (item: MadeItem): Beside => (item.kind === "page" ? { kind: "page", seq: item.seq, n: item.n } : { kind: item.kind, id: item.id });

/** Where it opens: with the chat that made it (`chatHref` says where that is), or at its own address when that chat is gone. */
export function madeHref(item: MadeItem, chatHref: (id: string, beside: Beside) => string = sessionPath): string {
  if (item.kind !== "page" && !item.sessionId) return docPath(item.id);
  return chatHref(item.sessionId!, besideOf(item));
}

/** The same, as a link's parts. With a file already large over the thread, the next one takes its place. */
function useMadeLink(): (item: MadeItem) => { href: string; "data-instead"?: string } {
  const chatHref = useThreadHref();
  const route = useRoute();
  const instead = route.kind === "session" && route.thread !== undefined && route.beside !== null;
  return (item) => ({ href: madeHref(item, chatHref), ...(instead && { "data-instead": "" }) });
}

/**
 * What each thread made, newest first. Several tasks can share one chat: the open one that changed last
 * has the pictures, so they aren't repeated down the list. A thread that's done shows none.
 */
export function madeByThread(items: readonly MadeItem[], tasks: readonly TaskView[]) {
  const byChat = new Map<string, MadeItem[]>();
  for (const item of items) {
    if (!item.sessionId) continue;
    const had = byChat.get(item.sessionId);
    if (!had) byChat.set(item.sessionId, [item]);
    else if (had.length < PER_THREAD) had.push(item);
  }
  const latest = new Map<string, TaskView>();
  for (const task of tasks) {
    if (!task.sessionId || isTaskEnded(task.state)) continue;
    const had = latest.get(task.sessionId);
    if (!had || task.updatedAt > had.updatedAt) latest.set(task.sessionId, task);
  }
  const byTask = new Map<string, MadeItem[]>();
  for (const [chat, task] of latest) {
    const made = byChat.get(chat);
    if (made) byTask.set(task.id, made);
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
function MadePicture({ item, size }: { item: MadeItem; size: "card" | "thread" }) {
  const { ref, near } = useNear();
  const source = usePageSource(item, near);
  // Until it can be drawn: its kind, and its name where nothing else says it.
  const instead =
    size === "card" ? (
      <span className="absolute inset-0 grid place-items-center text-muted-foreground">
        <Icon name={ICONS[item.kind]} size="sm" />
      </span>
    ) : (
      <span className="absolute inset-0 flex flex-col gap-1 p-2.5 type-caption text-text-secondary">
        <Icon name={ICONS[item.kind]} size="sm" />
        <span className="line-clamp-3">{item.title}</span>
      </span>
    );
  return (
    <span ref={ref} aria-hidden="true" inert data-slot="made-picture" data-size={size} className="made-picture bg-background">
      {item.kind !== "page" ? (
        <span data-sheet="" className="flex flex-col gap-3 p-6 text-text-body">
          <span className="type-title">{item.title}</span>
          <span className="type-body whitespace-pre-line">{item.text}</span>
        </span>
      ) : near && source ? (
        <ArtifactPicture source={source} title={item.title} instead={instead} />
      ) : (
        instead
      )}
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

const CARD = "group/made relative block shrink-0 overflow-hidden rounded-xl bg-surface-raised";
/** The hairline and the hover wash, over the picture: under it, the page would cover them. */
const EDGE = <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-xl rule-box group-hover/made:bg-state-hover group-active/made:bg-state-pressed" />;

/** A picture that opens what it shows, with its name and when it was made inside the card. */
function MadeCard({ item, fresh }: { item: MadeItem; fresh: boolean }) {
  const link = useMadeLink();
  return (
    <a {...link(item)} data-made={keyOf(item)} className={`made-card ${CARD}`}>
      <span className="made-stage bg-surface-sunken">
        <MadePicture item={item} size="card" />
      </span>
      {fresh && (
        <span className="absolute start-2 top-2 flex">
          <Badge tone="live">New</Badge>
        </span>
      )}
      <span className="flex items-baseline gap-2 px-3 py-2 type-caption">
        <span className="min-w-0 flex-1 truncate text-text-body">{item.title}</span>{" "}
        <span className="shrink-0 text-text-label">
          <When at={item.at} />
        </span>
      </span>
      {EDGE}
    </a>
  );
}

/**
 * One line of cards that runs on sideways. With a mouse, an arrow at the edge moves it along; a finger
 * swipes it, and Tab brings each card into view, so the arrows are for the mouse alone.
 */
function Strip({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState({ before: false, after: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const before = el.scrollLeft > 1;
    const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setHidden((was) => (was.before === before && was.after === after ? was : { before, after }));
  }, []);
  useEffect(measure);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const sized = new ResizeObserver(measure);
    sized.observe(ref.current);
    return () => sized.disconnect();
  }, [measure]);
  const move = (by: 1 | -1) => {
    const el = ref.current;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollBy({ left: by * el.clientWidth * 0.8, behavior: still ? "auto" : "smooth" });
  };
  return (
    <div className="relative min-w-0">
      <div ref={ref} role="list" aria-label={label} onScroll={measure} data-before={hidden.before ? "" : undefined} data-after={hidden.after ? "" : undefined} className="made-strip no-scrollbar flex gap-3 overflow-x-auto">
        {children}
      </div>
      {hidden.before && (
        <span aria-hidden="true" className="absolute inset-y-0 start-0 flex items-center pointer-coarse:hidden">
          <IconButton icon="chevron--left" label="Back" size="icon-sm" tabIndex={-1} onClick={() => move(-1)} />
        </span>
      )}
      {hidden.after && (
        <span aria-hidden="true" className="absolute inset-y-0 end-0 flex items-center pointer-coarse:hidden">
          <IconButton icon="chevron--right" label="More" size="icon-sm" tabIndex={-1} onClick={() => move(1)} />
        </span>
      )}
    </div>
  );
}

/** What one thread made, under it: the pictures alone, since the thread says what they're for. */
export function MadeInThread({ items, thread }: { items: readonly MadeItem[]; thread: string }) {
  const link = useMadeLink();
  return (
    <Strip label={`Made in ${thread}`}>
      {items.map((item) => (
        <div key={keyOf(item)} role="listitem" className="shrink-0">
          <a {...link(item)} data-made={keyOf(item)} className={CARD}>
            <span className="sr-only">Open {item.title}</span>
            <MadePicture item={item} size="thread" />
            {EDGE}
          </a>
        </div>
      ))}
    </Strip>
  );
}

/** What one thread made, newest first, read once for everything that shows it. */
const ThreadMadeContext = createContext<MadeItem[] | null>(null);
export const useThreadMade = (): MadeItem[] => useContext(ThreadMadeContext) ?? NONE;

export function ThreadMadeProvider({ thread, children }: { thread: Pick<Session, "id" | "projectId" | "updatedAt">; children: ReactNode }) {
  const chats = useMemo(() => [thread as Session], [thread]);
  const made = useMade(thread.projectId ?? "", chats);
  const items = useMemo(() => made.filter((item) => item.sessionId === thread.id), [made, thread.id]);
  return <ThreadMadeContext.Provider value={items}>{children}</ThreadMadeContext.Provider>;
}

/** At the end of a thread's own messages: the files it made. */
export function MadeAtEnd({ thread, title }: { thread: Pick<Session, "id" | "projectId" | "updatedAt">; title: string }) {
  // Beside its project's chat they're read already, for the arrows between them too.
  return useContext(ThreadMadeContext) ? (
    <MadeStrip title={title} />
  ) : (
    <ThreadMadeProvider thread={thread}>
      <MadeStrip title={title} />
    </ThreadMadeProvider>
  );
}
function MadeStrip({ title }: { title: string }) {
  const items = useThreadMade();
  return items.length > 0 ? <MadeInThread items={items} thread={title} /> : null;
}

const SEEN_KEY = "warpcore.madeSeen";

function readSeen(): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
    return kept && typeof kept === "object" ? (kept as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** When the person last looked at this project's Threads on this device. On the first look, nothing is new. */
function useLastLook(projectId: string): string {
  const [last] = useState(() => readSeen()[projectId] ?? new Date().toISOString());
  useEffect(() => {
    const keep = () => {
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify({ ...readSeen(), [projectId]: new Date().toISOString() }));
      } catch {
        // Not kept: nothing is new next time.
      }
    };
    keep();
    return keep;
  }, [projectId]);
  return last;
}

/** What the project made, newest first, above its threads. Nothing made, nothing here. Give it the project as its key. */
export function MadeHere({ projectId, items, open, onOpenChange }: { projectId: string; items: MadeItem[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const last = useLastLook(projectId);
  if (items.length === 0) return null;
  return (
    <section aria-label="Made here" data-slot="made-here" className="shrink-0">
      <SectionHeader title="Made here" level={3} collapsible open={open} onOpenChange={onOpenChange}>
        <div className="pt-1">
          <Strip label="Made here">
            {items.map((item) => (
              <div key={keyOf(item)} role="listitem" className="shrink-0">
                <MadeCard item={item} fresh={item.at > last} />
              </div>
            ))}
          </Strip>
        </div>
      </SectionHeader>
    </section>
  );
}
