import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { resetClock } from "../spend/reset";
import { createPortal } from "react-dom";
import { Accessory, AppFrameAccessory, AppFrameInset, Banner, Button, useAppFrame, useViewport, type AccessoryProps } from "@unicron/ui";
import { isTaskEnded, type ConnectorView, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useAppStatus, useConversation } from "../chat/conversation-state";
import { usd } from "../chat/provenance";
import { SPEND_PATH, taskPath, type Route, type Section } from "../chat/route";
import { UNTITLED } from "../chat/title";
import { MonitorNotice, useMonitorShowing } from "../monitor/monitor-banner";
import { reload } from "./focus-frame";
import { clockTime, count, meta, runMinutes } from "./format";
import { DeskToasts, screenTaskOf, useNeedsYouStrip, useNow } from "./needs-you";
import { usePagePrimaryClaimed } from "./primary";
import { navigate, useRoute, useSection } from "./navigation";
import { useTooOld } from "./new-version";
import { expiryWords, useConnectorExpiry } from "./connector-expiry";
import { useRunningTasks } from "./running";
import { useToastsPending } from "./toasts";

/**
 * The shell's notices (Warpcore U-04; cross-app decisions §1, five channels), as slots in the shell:
 *
 * - **Banners**, at the top of whichever section shows, one at a time: the expired sign-in, then
 *   the Monitor, then a copy too old to read its server, then a connector sign-in (`pickBanner`). A section's own failed list
 *   is its own banner (convention 4.0).
 * - **Needs you** on a desktop and at medium width: the one `NeedsYou` block under the banner, on
 *   every screen (./needs-you.tsx).
 * - **The phone's status strip**, one at a time, by `pickStrip`'s order.
 * - Toasts are ./toasts.tsx; the top bar's status (spend, Offline) is the shell's.
 *
 * The banners and the block are drawn once, into a box of their own, and each section's
 * `ShellNotices` takes that box in. So going from one section to another moves them and never
 * rebuilds them: a notice the person put away stays away.
 */

/* ── Which strip, which banner: pure, so the order is tested (notices.test.ts) ─────────────────── */

export type StripKind = "needs-you" | "offline" | "spend-near-cap" | "new-activity" | "finished" | "running" | "chat-context";

/** One strip shows on a phone, the first of these that applies (U-04, "Strip priority on a phone"). */
// No "needs-you": what waits is a row in Home's Needs you, with the mark on the Home tab, not an amber strip on every
// screen (page review, shared fix 10).
export const STRIP_ORDER: readonly StripKind[] = ["offline", "spend-near-cap", "new-activity", "finished", "running", "chat-context"];

/** Only these can be put away. A waiting task, being offline and a running task stay until they end. */
export const DISMISSABLE_STRIPS: ReadonlySet<StripKind> = new Set(["spend-near-cap", "new-activity", "finished"]);

/** Which strips apply now, and whether a keyboard is up (no strip shows then). */
export type StripState = Partial<Record<StripKind, boolean>> & { keyboard?: boolean };

export function pickStrip(state: StripState): StripKind | null {
  if (state.keyboard) return null;
  return STRIP_ORDER.find((kind) => state[kind]) ?? null;
}

export type BannerKind = "sign-in" | "spend-paused" | "monitor" | "too-old" | "connector";

/**
 * One banner at a time, in this order. With the keyboard up only the sign-in banner stays. Paid models paused is
 * a phone's banner: a desktop's top bar says it in its critical status. It was a critical strip until Unicron 1.1,
 * where a strip is never critical: something broken the person can fix is a critical Banner (Unicron 62, 67).
 */
export const BANNER_ORDER: readonly BannerKind[] = ["sign-in", "spend-paused", "monitor", "too-old", "connector"];

export type BannerState = Partial<Record<BannerKind, boolean>> & { keyboard?: boolean };

export function pickBanner(state: BannerState): BannerKind | null {
  if (state.keyboard) return state["sign-in"] ? "sign-in" : null;
  return BANNER_ORDER.find((kind) => state[kind]) ?? null;
}

/* ── The strips' contents ───────────────────────────────────────────────────────────────────── */

type Strip = AccessoryProps;

/** A strip that only says where it opens: its action repeats the press on the strip. */
const opens = (label: string, go: () => void): Pick<Strip, "action" | "onOpen" | "openLabel"> => ({ action: { label, onClick: go }, onOpen: go, openLabel: label === "Open" ? undefined : label });

/** The running task this screen is not about, the one that has run longest first. */
function useRunningStrip(running: Running | null, route: Route): Strip | null {
  const { minimized } = useAppFrame();
  const own = screenTaskOf(route);
  const tasks = useMemo(
    () => (running?.tasks ?? []).filter((t) => t.id !== own && !(route.kind === "session" && route.id === t.sessionId)).sort((a, b) => (b.elapsedMs ?? -1) - (a.elapsedMs ?? -1)),
    [own, route, running],
  );
  const task = tasks[0];
  const now = useNow(task !== undefined && task.elapsedMs !== null);
  if (!task || !running) return null;
  // Minutes in words, never a mono clock (page review, shared fix 9): "Running 4 min · 1 more".
  const clock = task.elapsedMs !== null ? runMinutes(task.elapsedMs + Math.max(0, now - running.at)) : null;
  const more = tasks.length - 1;
  const open = () => navigate(taskPath(task.id));
  return {
    tone: "live",
    meta: minimized ? meta("Tasks", `${count(tasks.length)} running`) : meta("Running", clock, more > 0 && `${more} more`),
    title: task.title,
    ...opens("Open", open),
    openLabel: "Open the task",
    announce: more > 0 ? `${task.title} and ${more} more are running.` : `${task.title} is running.`,
  };
}

/**
 * A task of the chat on screen ended while this device watched it run: `Ended 14:26 · $0.61`.
 * It goes once opened or put away.
 */
function useFinishedStrip(running: Running | null, route: Route): Strip | null {
  const chat = route.kind === "session" ? route.id : null;
  const seen = useRef<Map<string, TaskView>>(new Map());
  const [ended, setEnded] = useState<TaskView | null>(null);
  useEffect(() => {
    if (!running) return;
    const now = new Map(running.tasks.map((t) => [t.id, t]));
    const gone = [...seen.current.values()].filter((t) => !now.has(t.id) && t.sessionId === chat);
    seen.current = now;
    for (const task of gone) {
      api.task(task.id).then(
        (r) => {
          if (isTaskEnded(r.task.state)) setEnded(r.task);
        },
        () => undefined,
      );
    }
  }, [chat, running]);
  // Another chat: what ended in the last one is no news here.
  useEffect(() => setEnded((task) => (task && task.sessionId === chat ? task : null)), [chat]);
  if (!ended || ended.sessionId !== chat) return null;
  // "Ended", never "Done" or "Finished": a run ending is not proof it worked (pi-desktop). Review says whether it did.
  const word = ended.state === "done" ? "Ended" : ended.state === "failed" ? "Failed" : "Stopped";
  const at = clockTime(ended.updatedAt);
  const open = () => {
    setEnded(null);
    navigate(taskPath(ended.id));
  };
  return {
    tone: "live",
    meta: meta(`${word} ${at}`, ended.spentUsd !== null && usd(ended.spentUsd)),
    title: ended.title,
    ...opens("Open task", open),
    onDismiss: () => setEnded(null),
    announce: `${ended.title}: ${word.toLowerCase()}.`,
  };
}

/** Today's spend near the cap, put away until the next reply moves it. Paused is a banner (`SpendPaused`), not a strip. */
function useSpendStrips(): { nearCap: Strip | null } {
  const { spend } = useAppStatus();
  const [awayAt, setAwayAt] = useState<number | null>(null);
  if (!spend || spend.state === "paused") return { nearCap: null };
  const toSpend = () => navigate(SPEND_PATH);
  if (!spend.warning || awayAt === spend.todayUsd) return { nearCap: null };
  return {
    nearCap: {
      tone: "neutral",
      meta: `Spend · ${usd(spend.todayUsd)} of ${usd(spend.capUsd)}`,
      title: "Near today's cap",
      ...opens("Open", toSpend),
      openLabel: "Open Spend",
      onDismiss: () => setAwayAt(spend.todayUsd),
    },
  };
}

type Running = { tasks: TaskView[]; at: number };

/** Every strip that applies now, and the one that shows (`kind`). */
function useStrips(running: Running | null, route: Route, section: Section | null) {
  const { online, elsewhere, dismissElsewhere } = useAppStatus();
  const { open } = useConversation();
  const { keyboardOpen } = useViewport();
  const needsYou = useNeedsYouStrip();
  const spend = useSpendStrips();
  const finished = useFinishedStrip(running, route);
  const runningStrip = useRunningStrip(running, route);
  const strips: Partial<Record<StripKind, Strip | null>> = {
    "needs-you": needsYou,
    offline: online ? null : { tone: "neutral", meta: "Offline", title: "Drafts are kept. Messages send when you're back.", announce: OFFLINE_SAID },
    // On the Spend page the page itself says it: no strip repeats it under it.
    "spend-near-cap": route.kind === "spend" ? null : spend.nearCap,
    "new-activity": elsewhere
      ? {
          tone: "neutral",
          meta: "New activity",
          title: elsewhere.title ?? UNTITLED,
          ...opens("Open", () => void open(elsewhere.id)),
          openLabel: "Open that chat",
          onDismiss: dismissElsewhere,
          dismissLabel: "Not now",
          announce: `New activity in ${elsewhere.title ?? UNTITLED}.`,
        }
      : null,
    finished,
    // A chat ends in its composer, so its strips are the chat's own (lane B): the running strip shows elsewhere.
    running: section === "chat" ? null : runningStrip,
  };
  const kind = pickStrip({ ...Object.fromEntries(Object.entries(strips).map(([k, v]) => [k, v !== null])), keyboard: keyboardOpen });
  const strip = kind ? strips[kind] ?? null : null;
  return { kind, strip: strip && kind && !DISMISSABLE_STRIPS.has(kind) ? { ...strip, onDismiss: undefined } : strip };
}

/* ── The provider, the slot, and what goes in it ────────────────────────────────────────────── */

type Notices = { kind: StripKind | null; strip: Strip | null; reloadRunning: () => Promise<void> };

const HostContext = createContext<HTMLElement | null>(null);
const NoticesContext = createContext<Notices>({ kind: null, strip: null, reloadRunning: async () => {} });

/** The strip a phone shows now, and the read of what's running, for the shell's refresh. */
export const useShellNotices = () => useContext(NoticesContext);

/** What a screen reader hears on going offline: the status and the strip say it as they show. */
export const OFFLINE_SAID = "You're offline. Your draft is kept.";

/**
 * Says out loud coming back online. Going offline is said by the phone's strip when it's the one
 * showing; anywhere else it's said here (the sidebar's foot shows it, but isn't a live region).
 */
function ConnectionAnnouncer({ kind }: { kind: StripKind | null }) {
  const { online } = useAppStatus();
  const { phone } = useAppFrame();
  // A phone's strip says Offline when it's the one showing.
  const shown = phone && kind === "offline";
  const was = useRef(online);
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (was.current === online) return;
    was.current = online;
    setSaid(online ? "Back online." : shown ? "" : OFFLINE_SAID);
  }, [online, shown]);
  return (
    <p className="sr-only" role="status">
      {said}
    </p>
  );
}

function SignInExpired({ compact }: { compact: boolean }) {
  return (
    <Banner
      tone="critical"
      size={compact ? "compact" : "default"}
      title="Your sign-in has expired."
      body="Your draft is saved."
      action={
        <Button variant="secondary" size="sm" onClick={reload}>
          Sign in
        </Button>
      }
    />
  );
}

/** Paid models paused, on a phone: critical, with no close, until the cap resets or is raised. Open Spend is the fix. */
function SpendPaused({ compact }: { compact: boolean }) {
  return (
    <Banner
      tone="critical"
      size={compact ? "compact" : "default"}
      title="Today's spend cap is reached."
      body={`Paid models wait until ${resetClock()}.`}
      action={
        <Button variant="secondary" size="sm" onClick={() => navigate(SPEND_PATH)}>
          Open Spend
        </Button>
      }
    />
  );
}

function OutOfDate({ compact, notNow }: { compact: boolean; notNow: () => void }) {
  return (
    <Banner
      tone="info"
      size={compact ? "compact" : "default"}
      title="This copy of Warpcore is out of date."
      action={
        <Button variant="secondary" size="sm" onClick={reload}>
          Reload app
        </Button>
      }
      onDismiss={notNow}
      dismissLabel="Not now"
    />
  );
}

/** Audit G1: a connector's sign-in running out (warning, Not now for the day) or run out (critical). */
function ConnectorExpiry({ compact, connector, notNow }: { compact: boolean; connector: ConnectorView; notNow: () => void }) {
  const lapsed = connector.state === "needs_signin";
  return (
    <Banner
      tone={lapsed ? "critical" : "warning"}
      size={compact ? "compact" : "default"}
      title={expiryWords(connector)}
      body="Run its sign-in again on the Synapse computer."
      onDismiss={lapsed ? undefined : notNow}
      dismissLabel={lapsed ? undefined : "Not now"}
    />
  );
}

/** What stands at the top of a section: one banner, then (on a desktop) the one needs-you block, or (a phone in a chat) its strip. */
function TopOfSection({ strip, kind }: { strip: Strip | null; kind: StripKind | null }) {
  const { signInExpired, spend } = useAppStatus();
  const { short, keyboardOpen } = useViewport();
  const { phone } = useAppFrame();
  const section = useSection();
  const monitor = useMonitorShowing();
  const tooOld = useTooOld();
  const expiry = useConnectorExpiry(!signInExpired);
  const route = useRoute();
  // A phone's only word on paid models paused: a desktop's top bar says it, and the Spend page is about it.
  const paused = phone && spend?.state === "paused" && route.kind !== "spend";
  const banner = pickBanner({ "sign-in": signInExpired, "spend-paused": paused, monitor, "too-old": tooOld.show, connector: expiry.connector !== null, keyboard: keyboardOpen });
  // A chat ends in its composer: a strip at its foot would be a third bar there, so a phone shows it at the top (lane B moves it into the row).
  const chatStrip = phone && section === "chat" && strip && kind !== "running" && !keyboardOpen;
  // TH.12: notices never move the page. Off a phone, what waits is a Home row, the dot, and a corner toast as it begins.
  const toasts = !phone;
  return (
    <AppFrameInset data-shell-notices="">
      <div className="flex flex-col gap-4 pb-6 empty:hidden">
        {banner === "sign-in" && <SignInExpired compact={short} />}
        {banner === "spend-paused" && <SpendPaused compact={short} />}
        {banner === "monitor" && <MonitorNotice compact={short} />}
        {banner === "too-old" && <OutOfDate compact={short} notNow={tooOld.notNow} />}
        {banner === "connector" && expiry.connector && <ConnectorExpiry compact={short} connector={expiry.connector} notNow={expiry.notNow} />}
        {toasts && <DeskToasts />}
        {chatStrip && (
          <Accessory
            role="status"
            tone={strip.tone}
            meta={strip.meta}
            countdown={strip.countdown}
            announceAt={strip.announceAt}
            title={strip.title}
            action={strip.action}
            onOpen={strip.onOpen}
            openLabel={strip.openLabel}
            onDismiss={strip.onDismiss}
            dismissLabel={strip.dismissLabel}
            announce={strip.announce}
          />
        )}
      </div>
    </AppFrameInset>
  );
}

/**
 * Above every section: the notices' box, the strip a phone shows, and the screen reader's word on the
 * connection. `phone` says whether the phone's chrome shows, so what's running is only asked for then,
 * and only once the app's start is done.
 */
export function ShellNoticesProvider({ phone, children }: { phone: boolean; children: ReactNode }) {
  const route = useRoute();
  const section = useSection();
  // Not before the app's start is done: on a slow phone link these three reads held up the open chat's own.
  const { status } = useAppStatus();
  const { running, reload: reloadRunning } = useRunningTasks(phone && status === "ready");
  const { kind, strip } = useStrips(running, route, section);
  const [host] = useState(() => {
    const el = document.createElement("div");
    el.className = "contents";
    return el;
  });
  const value = useMemo(() => ({ kind, strip, reloadRunning }), [kind, strip, reloadRunning]);
  return (
    <HostContext.Provider value={host}>
      <NoticesContext.Provider value={value}>
        {createPortal(<TopOfSection strip={strip} kind={kind} />, host)}
        <ConnectionAnnouncer kind={kind} />
        {children}
      </NoticesContext.Provider>
    </HostContext.Provider>
  );
}

/**
 * Where the notices show in a section: first in its main column. A page whose content keeps to the reading column
 * passes `column="reading"`, so a desktop's needs-you block and banners keep to it rather than span the page
 * (Warpcore 8: Docs, whose list fills the page while it is empty, and Settings).
 */
export function ShellNotices({ column }: { column?: "reading" } = {}) {
  const host = useContext(HostContext);
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = slot.current;
    if (!el || !host) return;
    el.appendChild(host);
    return () => {
      if (host.parentNode === el) el.removeChild(host);
    };
  }, [host]);
  return <div ref={slot} className={column === "reading" ? "w-full max-w-(--c-app-frame-reading)" : "contents"} />;
}

/**
 * The phone's one status strip, above the bottom row (or in it, scrolled). Not in a chat, whose
 * strip stands at the top for now. While a toast is up or waiting, a strip whose action only repeats
 * a press on it sets the action aside, so the toast can take the strip's slot (Unicron C6).
 */
export function ShellStrip() {
  const { kind, strip } = useShellNotices();
  const section = useSection();
  const toasts = useToastsPending();
  const { status } = useAppStatus();
  const route = useRoute();
  // A screen whose bottom row holds its own primary (a plan's Start, New task from this one): the strip keeps no
  // solid button next to it (rules §13); a tap on the strip still opens what waits.
  const pagePrimary = usePagePrimaryClaimed();
  // While the app loads, the page's head and skeleton rows are the screen (States 04): the strip comes after.
  // A full-screen form (a phone's New task) ends in its own fields, as M09 draws it: no strip over them.
  // Search docks its field where the strip would stand, above the tab bar, as a chat's box does (visual QA, 2026-11-29).
  if (!strip || !kind || section === "chat" || route.kind === "task-new" || route.kind === "search" || status !== "ready") return null;
  const yields = toasts && strip.tone !== "needs-you" && strip.tone !== "critical";
  return (
    <AppFrameAccessory
      role="status"
      tone={strip.tone}
      meta={strip.meta}
      countdown={strip.countdown}
      announceAt={strip.announceAt}
      title={strip.title}
      action={yields || (pagePrimary && strip.tone === "needs-you") ? undefined : strip.action}
      onOpen={strip.onOpen}
      openLabel={strip.openLabel}
      onDismiss={strip.onDismiss}
      dismissLabel={strip.dismissLabel}
      announce={strip.announce}
    />
  );
}
