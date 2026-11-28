import { createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AppFrameBottomRow, AppFrameTopRow, TopBar } from "@unicron/ui";

/**
 * The phone's chrome for a pushed screen (a task, its review, a doc, Spend, Settings), for every
 * lane. Mount one anywhere in the screen; while it's mounted the tab rows step aside.
 *
 * - The top row is a `TopBar`: back, a small centred title, up to two actions.
 * - The bottom row is the frame's detail form, and only when there's something for it: up to two
 *   neutral float buttons at the start, one primary at the end. A button that approves, allows or
 *   spends shows its word (`FloatButton extended`), and so do Stop and Cancel task, which can't be
 *   undone (cross-app decisions §10; Warpcore 4.0).
 * - On a short screen the frame stands the bottom row's buttons in its trailing column, where the
 *   tab bar was. The top bar stays at the top of the content.
 * - From 600 px it draws nothing: the top bar's own Back holds the way back there.
 *
 * Two mounted at once (a screen inside a screen): the newest draws, and the one before comes back
 * when it goes.
 */
export type DetailChromeProps = {
  /**
   * The small centred title. Leave it out while the screen's own page head shows the title: the
   * frame puts that head's title here once it has scrolled away.
   */
  title?: ReactNode;
  /** The title's element: `p` while a page head below is the `h1`, `h1` for a screen with no head of its own (a chat thread). */
  titleAs?: "p" | "h1";
  /** The way back. A function, or one with its name ("Back to Tasks"). The default name is "Back". */
  back?: (() => void) | { onBack: () => void; label?: string };
  /** Something else in the back button's place: a close button on a full-screen form. */
  leading?: ReactNode;
  /** Up to two neutral `FloatButton`s (size `l`) at the top row's end: edit, more. */
  actions?: ReactNode;
  /** Up to two neutral `FloatButton`s (size `l`) at the bottom row's start: Pause, Reject. */
  start?: ReactNode;
  /** One primary `FloatButton` (size `l`) at the bottom row's end; `extended` for a word. */
  end?: ReactNode;
  /**
   * Keep the shell's tab bar at the foot (a chat thread, as Claude's phone app does: the composer
   * stands just above the tabs, and both step aside for the keyboard). No bottom row of its own then.
   */
  keepTabs?: boolean;
};

type Stack = { ids: string[]; tabs: string[]; push: (id: string, keepTabs?: boolean) => void; pop: (id: string) => void; host: HTMLElement | null; setHost: (el: HTMLElement | null) => void };

const DetailChromeContext = createContext<Stack | null>(null);

/** In the shell, above every section. */
export function DetailChromeProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<string[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const push = useCallback((id: string, keepTabs?: boolean) => {
    setIds((now) => [...now.filter((x) => x !== id), id]);
    setTabs((now) => (keepTabs ? [...now.filter((x) => x !== id), id] : now.filter((x) => x !== id)));
  }, []);
  const pop = useCallback((id: string) => {
    setIds((now) => now.filter((x) => x !== id));
    setTabs((now) => now.filter((x) => x !== id));
  }, []);
  const value = useMemo(() => ({ ids, tabs, push, pop, host, setHost }), [host, ids, tabs, pop, push]);
  return <DetailChromeContext.Provider value={value}>{children}</DetailChromeContext.Provider>;
}

/**
 * Where a pushed screen's rows stand: beside the frame's main area, where the tab rows stand, never
 * inside the screen's own scrolling column. Inside it, the rows (absolutely placed) scrolled away with
 * the content, and focus on a bottom-row button scrolled the column to show it: the top bar left the
 * screen and the bottom row floated mid-screen over a review's diff.
 */
export function DetailChromeHost() {
  const stack = useContext(DetailChromeContext);
  return <div ref={stack?.setHost} data-detail-chrome-host="" className="contents" />;
}

/** Whether a pushed screen holds the phone's chrome now. The shell's tab rows step aside while it does. */
export function useDetailChromeShown(): boolean {
  return (useContext(DetailChromeContext)?.ids.length ?? 0) > 0;
}

/** Whether the pushed screen showing now keeps the shell's tab bar at the foot (a chat thread). */
export function useDetailChromeKeepsTabs(): boolean {
  const stack = useContext(DetailChromeContext);
  const top = stack?.ids.at(-1);
  return top !== undefined && (stack?.tabs.includes(top) ?? false);
}

export function DetailChrome({ title, titleAs, back, leading, actions, start, end, keepTabs = false }: DetailChromeProps) {
  const stack = useContext(DetailChromeContext);
  const id = useId();
  const push = stack?.push;
  const pop = stack?.pop;
  useLayoutEffect(() => {
    if (!push || !pop) return;
    push(id, keepTabs);
    return () => pop(id);
  }, [id, keepTabs, pop, push]);
  // Outside the shell (a test of one screen) it draws as it is.
  if (stack && stack.ids.at(-1) !== id) return null;

  const onBack = typeof back === "function" ? back : back?.onBack;
  const backLabel = typeof back === "function" ? undefined : back?.label;
  const rows = (
    <>
      <AppFrameTopRow>
        <TopBar title={title} titleAs={titleAs} onBack={onBack} backLabel={backLabel} start={leading} actions={actions} />
      </AppFrameTopRow>
      {!keepTabs && (start || end) ? <AppFrameBottomRow variant="detail" start={start} end={end} /> : null}
    </>
  );
  return stack?.host ? createPortal(rows, stack.host) : rows;
}
