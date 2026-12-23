import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AdaptiveDialog, AdaptiveMenu, AdaptiveMenuItem, Button, EmptyState, FilterChip, FilterChipGroup, Icon, NotificationRow, TextField, useAppFrame, type IconName } from "@unicron/ui";
import { ConnectorsResponse } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";
import { settingsPath } from "../chat/route";
import { rowTime } from "../shell/format";
import { navigate } from "../shell/navigation";
import { actionLabel, useTrayActions } from "./actions";
import { dueWords, laterWords, snoozeOptions } from "./snooze";
import { SEVERITY, useTray, type RowState, type TrayItem } from "./tray-state";

const ConnectLinear = lazy(() => import("../settings/connector-settings").then((m) => ({ default: m.ConnectLinear })));

const ICON: Record<TrayItem["kind"], IconName> = {
  signin: "plug",
  models: "plug",
  automation: "timer",
  spending: "warning--alt",
  update: "download",
  task: "task",
  import: "document--import",
  monitor: "security",
  workspace: "chart--relationship",
};

type Show = "now" | "snoozed";
type Undo = { words: string; undo: (() => void) | null };

const titleOf = (item: TrayItem) => (item.dueAt ? `${item.title} ${dueWords(item.dueAt)}` : item.title);

/** A `datetime-local` value, on the device's own clock. */
const localValue = (at: Date) => new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function PickTime({ item, onPick, onClose }: { item: TrayItem; onPick: (at: Date) => void; onClose: () => void }) {
  const formId = useId();
  const [value, setValue] = useState(() => localValue(snoozeOptions(item)[0]?.at ?? new Date(Date.now() + 15 * 60_000)));
  const at = new Date(value);
  const due = item.dueAt ? new Date(item.dueAt) : null;
  const error = !value || Number.isNaN(at.getTime()) ? "Pick a time." : at <= new Date() ? "Pick a time that's still ahead." : due && at > due ? `Pick a time before ${laterWords(due)}.` : undefined;
  return (
    <AdaptiveDialog
      open
      size="question"
      title="Snooze until"
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={!!error}>
            Snooze
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (!error) onPick(at);
        }}
      >
        <TextField label="When" type="datetime-local" autoFocus value={value} min={localValue(new Date())} max={due ? localValue(due) : undefined} invalid={!!error} error={error} onChange={(event) => setValue(event.target.value)} />
      </form>
    </AdaptiveDialog>
  );
}

function SnoozeMenu({ item, size, onPick }: { item: TrayItem; size: "sm" | "lg"; onPick: (at: Date) => void }) {
  const [picking, setPicking] = useState(false);
  return (
    <>
      <AdaptiveMenu
        title="Snooze"
        align="start"
        trigger={
          <Button variant="ghost" size={size} aria-label={`Snooze: ${titleOf(item)}`}>
            <Icon name="snooze" size="sm" />
            Snooze
          </Button>
        }
      >
        {snoozeOptions(item).map((option) => (
          <AdaptiveMenuItem key={option.label} onSelect={() => onPick(option.at)}>
            {option.label}
            <span className="ms-auto ps-6 type-caption text-text-label">{laterWords(option.at)}</span>
          </AdaptiveMenuItem>
        ))}
        <AdaptiveMenuItem onSelect={() => setPicking(true)}>Pick a time</AdaptiveMenuItem>
      </AdaptiveMenu>
      {picking && (
        <PickTime
          item={item}
          onClose={() => setPicking(false)}
          onPick={(at) => {
            setPicking(false);
            onPick(at);
          }}
        />
      )}
    </>
  );
}

/** The list with what just finished put back where it was: the server has already cleared it. */
export function withResults(items: readonly TrayItem[], states: Readonly<Record<string, RowState>>): TrayItem[] {
  const out = [...items];
  for (const [id, state] of Object.entries(states)) {
    if (!("done" in state)) continue;
    const at = out.findIndex((it) => it.id === id);
    const row: TrayItem = { ...state.item, title: state.done.title, body: state.done.body, dueAt: null, snoozedUntil: null, canSnooze: false, action: null };
    if (at >= 0) out[at] = { ...row, unread: out[at]!.unread };
    else out.splice(Math.min(Math.max(state.index, 0), out.length), 0, { ...row, unread: false });
  }
  return out;
}

/**
 * The notifications tray (approved 2026-12-22): new ones, then the ones already read under Earlier, or the ones snoozed.
 * Everything is done in its row. In the bell's popover on a computer, and a screen of its own on a phone.
 */
export function TrayPanel({ onLeave = () => {}, page = false, head }: { onLeave?: () => void; page?: boolean; head?: (all: { markAll: (() => void) | null }) => ReactNode }) {
  const { items, look, mark, snooze, seen, states, setState } = useTray();
  const { phone } = useAppFrame();
  const [show, setShow] = useState<Show>("now");
  const [undo, setUndo] = useState<Undo | null>(null);
  const [reconnecting, setReconnecting] = useState<TrayItem | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const size = phone ? "lg" : "sm";

  // On screen: read it again, and what's new here is no longer the bell's to mark.
  const fresh = items?.some((it) => it.fresh) ?? false;
  useEffect(() => void look(), [look]);
  useEffect(() => {
    if (fresh) seen();
  }, [fresh, seen]);
  // How the last visit's actions went has been read: this one starts clean, and keeps what still runs.
  const ended = useRef(states);
  useEffect(() => {
    for (const [id, state] of Object.entries(ended.current)) if (!("busy" in state) && !("done" in state)) setState(id, null);
    return () => {
      for (const id of finished.current) setState(id, null);
    };
  }, [setState]);
  const finished = useRef<string[]>([]);
  finished.current = Object.entries(states).flatMap(([id, state]) => ("done" in state ? [id] : []));

  const all = withResults(items ?? [], states);
  const now = all.filter((it) => !it.snoozedUntil);
  const unread = now.filter((it) => it.unread);
  const read = now.filter((it) => !it.unread);
  const away = all.filter((it) => it.snoozedUntil).sort((a, b) => a.snoozedUntil!.localeCompare(b.snoozedUntil!));

  const act = useTrayActions({
    index: (id) => all.findIndex((it) => it.id === id),
    leave: onLeave,
    reconnect: (item) => {
      // Someone who can't sign it in here is shown where it's kept.
      setState(item.id, { busy: "Opening" });
      void apiRequest(ConnectorsResponse, "/connectors").then(
        ({ connectors }) => {
          setState(item.id, null);
          if (item.action?.kind === "reconnect" && item.action.connector === "linear" && connectors.find((c) => c.id === "linear")?.canConnect) return setReconnecting(item);
          mark([item.id], true);
          onLeave();
          navigate(settingsPath("connectors"));
        },
        () => setState(item.id, { failed: "That didn't go through. Check your connection." }),
      );
    },
  });

  const markAll = () => {
    const ids = unread.map((it) => it.id);
    mark(ids, true);
    setUndo({ words: "All marked as read", undo: () => mark(ids, false) });
  };
  const putAway = async (item: TrayItem, at: Date) => {
    setUndo({ words: `Snoozed until ${laterWords(at)}`, undo: () => void snooze(item.id, null) });
    if (!(await snooze(item.id, at))) setUndo({ words: "That wasn't snoozed.", undo: null });
  };
  // A row moves between New and Earlier as it's read, which would drop the keyboard's place: it follows the row.
  const flip = (item: TrayItem, next: boolean) => {
    const held = root.current?.contains(document.activeElement);
    mark([item.id], !next);
    if (held) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-notification="${item.id}"] button`)?.focus());
  };

  const row = (item: TrayItem, level: 3 | 4) => {
    const state = states[item.id];
    const failed = state && "failed" in state ? state.failed : null;
    const { action } = item;
    const label = action && (failed ? "Try again" : actionLabel(action, phone));
    const snoozed = item.snoozedUntil;
    return (
      <NotificationRow
        key={item.id}
        data-notification={item.id}
        data-tone={item.tone}
        icon={ICON[item.kind]}
        title={titleOf(item)}
        body={failed ?? item.body}
        time={snoozed ? `Back ${laterWords(snoozed)}` : rowTime(item.at)}
        dateTime={snoozed ?? item.at}
        headingLevel={level}
        unread={item.unread && !snoozed}
        severity={SEVERITY[item.tone]}
        onUnreadChange={snoozed ? undefined : (next) => flip(item, next)}
        busy={state && "busy" in state ? state.busy : undefined}
        actions={
          snoozed ? (
            <Button variant="secondary" size={size} aria-label={`Bring back: ${titleOf(item)}`} onClick={() => {
                setUndo(null);
                void snooze(item.id, null);
              }}>
              Bring back
            </Button>
          ) : action || item.canSnooze ? (
            <>
              {action && (
                <Button variant="secondary" size={size} aria-label={`${label}: ${titleOf(item)}`} onClick={() => void act(item)}>
                  {label}
                </Button>
              )}
              {item.canSnooze && <SnoozeMenu item={item} size={size} onPick={(at) => void putAway(item, at)} />}
            </>
          ) : undefined
        }
      />
    );
  };

  const list = "flex flex-col";
  return (
    <div ref={root} data-slot="tray" className="flex min-h-0 flex-1 flex-col">
      {head ? (
        head({ markAll: unread.length ? markAll : null })
      ) : (
        <div className="flex h-12 shrink-0 items-center gap-2 ps-4 pe-2">
          <h2 className="min-w-0 flex-1 type-subtitle">Notifications</h2>
          {unread.length > 0 && show === "now" && (
            <Button variant="ghost" size="sm" onClick={markAll}>
              Mark all as read
            </Button>
          )}
        </div>
      )}
      <div className={page ? "shrink-0 pb-3" : "shrink-0 px-4 pb-3"}>
        <FilterChipGroup
          label="Show"
          value={show}
          onValueChange={(next) => {
            setShow(next as Show);
            setUndo(null);
          }}
        >
          <FilterChip value="now">Now</FilterChip>
          <FilterChip value="snoozed">Snoozed</FilterChip>
        </FilterChipGroup>
      </div>
      <div className={page ? "flex flex-col" : "flex max-h-140 min-h-0 flex-col overflow-y-auto rule-t pointer-fine:fade-y"}>
        {show === "snoozed" ? (
          away.length ? (
            <ul aria-label="Snoozed" className={list}>
              {away.map((item) => row(item, 3))}
            </ul>
          ) : (
            <EmptyState size="sm" title="Nothing snoozed" body="Snoozed ones wait here until their time." />
          )
        ) : items === null ? null : now.length === 0 ? (
          <EmptyState size="sm" title="You're all caught up" body="New ones show here." />
        ) : (
          <>
            {unread.length > 0 && (
              <ul aria-label="New" className={list}>
                {unread.map((item) => row(item, 3))}
              </ul>
            )}
            {read.length > 0 && (
              <section aria-label="Earlier" className={unread.length ? "rule-t" : undefined}>
                <h3 className="px-4 pt-3 type-caption text-text-label">Earlier</h3>
                <ul className={list}>{read.map((item) => row(item, 4))}</ul>
              </section>
            )}
          </>
        )}
      </div>
      <div role="status" className={undo ? "flex shrink-0 items-center gap-2 py-2 ps-4 pe-2 rule-t type-caption" : "sr-only"}>
        {undo && (
          <>
            <span className="min-w-0 flex-1">{undo.words}</span>
            {undo.undo && (
              <Button
                variant="ghost"
                size={size}
                onClick={() => {
                  undo.undo!();
                  setUndo(null);
                }}
              >
                Undo
              </Button>
            )}
          </>
        )}
      </div>
      {reconnecting && (
        <Suspense fallback={null}>
          <ConnectLinear
            onClose={() => setReconnecting(null)}
            onDone={() => {
              setState(reconnecting.id, { done: { title: "Linear is connected", body: "Task status shows in Linear again." }, item: reconnecting, index: all.findIndex((it) => it.id === reconnecting.id) });
              setReconnecting(null);
              void look(true);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
