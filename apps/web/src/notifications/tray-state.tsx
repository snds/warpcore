import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAppFrame } from "@unicron/ui";
import { NotificationsResponse, TONE_ORDER, type AppNotification, type NotificationAction, type NotificationTone } from "@warpcore/contracts/notifications";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { useAppStatus } from "../chat/conversation-state";
import { NOTIFICATIONS_PATH } from "../chat/route";
import { navigate } from "../shell/navigation";
import { useTooOld } from "../shell/new-version";
import { useToast } from "../shell/toasts";
import { usePolling } from "../tasks/tasks-state";

/** The server keeps its own answers for a minute, so asking sooner says nothing new. */
const LOOK_MS = 60_000;
const None = z.undefined();
export const TOO_OLD = "too-old";

/** The server's notifications, and the one only this copy of the app can know: that it's too old. */
export type TrayItem = Omit<AppNotification, "action"> & { action: NotificationAction | { kind: "reload" } | null };

/** Where an action stands, kept above the tray so it goes on while the tray is shut. */
export type RowState = { busy: string } | { failed: string } | { done: { title: string; body: string }; item: TrayItem; index: number };

type Tray = {
  /** Null until the first answer. */
  items: TrayItem[] | null;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Reads the tray again. `now` asks everything afresh. Null when there was no answer. */
  look: (now?: boolean) => Promise<TrayItem[] | null>;
  mark: (ids: string[], read: boolean) => void;
  /** Away until then, or back now. False when it didn't go through. */
  snooze: (id: string, until: Date | null) => Promise<boolean>;
  states: Readonly<Record<string, RowState>>;
  setState: (id: string, state: RowState | null) => void;
  /** The tray is on screen: the bell's mark goes. */
  seen: () => void;
};

const TrayContext = createContext<Tray | null>(null);

export function useTray(): Tray {
  const tray = useContext(TrayContext);
  if (!tray) throw new Error("useTray needs a NotificationsProvider.");
  return tray;
}

export type BellMark = { count: number; tone: NotificationTone; said: string };

/** What the bell says: how many came since the tray was last opened, in the most serious one's colour. Never a number drawn. */
export function bellMark(items: readonly TrayItem[] | null): BellMark | null {
  const fresh = (items ?? []).filter((it) => it.fresh && it.unread && !it.snoozedUntil);
  if (!fresh.length) return null;
  const tone = TONE_ORDER.find((t) => fresh.some((it) => it.tone === t))!;
  return { count: fresh.length, tone, said: `${fresh.length} new${tone === "stopped" ? ", something stopped" : ""}` };
}

/** The tray's tones on Unicron's severities. */
export const SEVERITY = { info: "default", soon: "concerning", stopped: "urgent" } as const;

/** Above every page: what's in the tray, read once a minute, and a toast the moment something stops working. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { status } = useAppStatus();
  const { phone } = useAppFrame();
  const toast = useToast();
  const [server, setServer] = useState<TrayItem[] | null>(null);
  const [open, setOpen] = useState(false);
  const [states, setStates] = useState<Record<string, RowState>>({});
  const tooOld = useTooOld();
  const [tooOldRead, setTooOldRead] = useState(false);
  const [tooOldAt] = useState(() => new Date().toISOString());
  // A read that left before a change would undo it on screen, so it's dropped.
  const changes = useRef(0);

  const look = useCallback(async (now = false) => {
    const at = changes.current;
    try {
      const { notifications } = await apiRequest(NotificationsResponse, `/notifications${now ? "?look=now" : ""}`);
      if (at === changes.current) setServer(notifications);
      return notifications;
    } catch {
      // Offline is normal, and an older server has no tray. What's shown stays.
      return null;
    }
  }, []);
  usePolling(() => void look(), status === "ready" ? LOOK_MS : null);

  const change = useCallback(
    async (next: (items: TrayItem[]) => TrayItem[], path: string, body: unknown): Promise<boolean> => {
      changes.current += 1;
      setServer((items) => items && next(items));
      const went = await apiRequest(None, path, body).then(
        () => true,
        () => false,
      );
      changes.current += 1;
      if (!went) void look();
      return went;
    },
    [look],
  );

  const mark = useCallback(
    (ids: string[], read: boolean) => {
      if (ids.includes(TOO_OLD)) setTooOldRead(read);
      const mine = ids.filter((id) => id !== TOO_OLD);
      if (mine.length) void change((items) => items.map((it) => (mine.includes(it.id) ? { ...it, unread: !read } : it)), "/notifications/read", { ids: mine, read });
    },
    [change],
  );
  const snooze = useCallback(
    (id: string, until: Date | null) => {
      const at = until?.toISOString() ?? null;
      return change((items) => items.map((it) => (it.id === id ? { ...it, unread: true, fresh: false, snoozedUntil: at } : it)), `/notifications/${id}/snooze`, { until: at });
    },
    [change],
  );
  const { seen: tooOldSeen } = tooOld;
  const seen = useCallback(() => {
    tooOldSeen();
    void change((items) => items.map((it) => ({ ...it, fresh: false })), "/notifications/opened", {});
  }, [change, tooOldSeen]);
  const setState = useCallback(
    (id: string, state: RowState | null) =>
      setStates((all) => {
        const { [id]: _, ...rest } = all;
        return state ? { ...rest, [id]: state } : rest;
      }),
    [],
  );

  const items = useMemo<TrayItem[] | null>(() => {
    if (!tooOld.old) return server;
    const reload: TrayItem = {
      id: TOO_OLD,
      kind: "update",
      tone: "soon",
      title: "This copy of Warpcore is out of date",
      body: "Reload to get the new one.",
      at: tooOldAt,
      dueAt: null,
      unread: !tooOldRead,
      fresh: tooOld.fresh,
      snoozedUntil: null,
      canSnooze: false,
      action: { kind: "reload" },
    };
    return [reload, ...(server ?? [])];
  }, [server, tooOld.fresh, tooOld.old, tooOldAt, tooOldRead]);

  // Something stopped working while the app was open. What had stopped before is the bell's to say.
  const told = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!server) return;
    const stopped = server.filter((it) => it.tone === "stopped" && it.fresh && it.unread && !it.snoozedUntil);
    const before = told.current;
    told.current = new Set([...(before ?? []), ...stopped.map((it) => `${it.id}:${it.at}`)]);
    if (!before || open) return;
    const [news, ...more] = stopped.filter((it) => !before.has(`${it.id}:${it.at}`));
    if (!news) return;
    toast(more.length ? `${news.title}, and ${more.length} more` : news.title, {
      description: news.body || undefined,
      action: { label: "Show", onClick: () => (phone ? navigate(NOTIFICATIONS_PATH) : setOpen(true)) },
    });
  }, [open, phone, server, toast]);

  const value = useMemo<Tray>(() => ({ items, open, setOpen, look, mark, snooze, states, setState, seen }), [items, look, mark, open, seen, setState, snooze, states]);
  return <TrayContext.Provider value={value}>{children}</TrayContext.Provider>;
}
