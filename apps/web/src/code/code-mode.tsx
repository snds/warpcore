import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  Progress,
  ResizableHandle,
  ResizablePane,
  ResizablePanes,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useResizablePanesLayout,
} from "@unicron/ui";
import { apiRequest } from "../chat/api";
import { DesktopWindowControls, windowControls } from "../shell/desktop-window";
import { modKey } from "../shell/keys";
import { repoName } from "../tasks/repo-picker";
import { OfferSetup } from "./bring-setup";
import type { CodeAt } from "./code-button";
import { CodeLink } from "./code-link";
import "./code-mode.css";
import { Editor, Opened, size } from "./editor";
import { Finish } from "./finish";
import { FinishFolder } from "./finish-folder";

const ASK_MS = 500;
/** Long past what VS Code takes to show, on a slow computer the first time too. */
const SLOW_MS = 60_000;

type At = { is: "getting"; share: number | null } | { is: "opening"; url: string | null } | { is: "ready"; url: string } | { is: "no-space"; short: number } | { is: "failed" };

/** Closed for this long, code mode lets go of its window, and the next one opens afresh. */
const KEEP_MS = 5 * 60_000;
/** Narrower, and the controls under the message don't fit. */
const CHAT_MIN = 360;
const CHAT_KEY = "warpcore.code.chat";

/** Gets VS Code if it isn't here, then opens the folder. Pressed again, it starts over from what's already there. */
function useEditor(repo: string, task?: string) {
  const [at, setAt] = useState<At>({ is: "opening", url: null });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    const wait = () => new Promise((done) => setTimeout(done, ASK_MS));
    const go = async () => {
      let now = await apiRequest(Editor, "/this-computer/editor");
      if (now.state !== "ready") now = await apiRequest(Editor, "/this-computer/editor/get", {});
      while (live && now.state === "getting") {
        setAt({ is: "getting", share: now.got < now.size ? (100 * now.got) / now.size : null });
        await wait();
        now = await apiRequest(Editor, "/this-computer/editor");
      }
      if (!live) return;
      if (now.state === "no-space") return setAt({ is: "no-space", short: now.short });
      if (now.state !== "ready") return setAt({ is: "failed" });
      setAt({ is: "opening", url: null });
      const { url } = await apiRequest(Opened, "/this-computer/editor/open", { ...(task ? { task } : { repo }), dark: document.documentElement.classList.contains("dark") });
      if (live) setAt({ is: "opening", url });
    };
    go().catch(() => live && setAt({ is: "failed" }));
    return () => void (live = false);
  }, [repo, round, task]);
  useEffect(() => {
    if (at.is !== "opening") return;
    const timer = setTimeout(() => setAt({ is: "failed" }), SLOW_MS);
    return () => clearTimeout(timer);
  }, [at.is]);
  const ready = useCallback(() => setAt((now) => (now.is === "opening" && now.url ? { is: "ready", url: now.url } : now)), []);
  return { at, ready, again: () => (setAt({ is: "opening", url: null }), setRound((n) => n + 1)) };
}

/** Control Command H on a Mac, Ctrl Alt H elsewhere (Sean, 2026-12-29): the app's one key that works in a mode. */
const mac = () => modKey() === "Cmd";
const goesBack = (event: KeyboardEvent) => event.code === "KeyH" && event.ctrlKey && !event.shiftKey && (mac() ? event.metaKey && !event.altKey : event.altKey && !event.metaKey);

/**
 * Puts the chat in the room code mode keeps for it. It's the chat that's already on the page, only drawn somewhere
 * else (code-mode.css), so a draft, a reply being written, and the place in the messages all carry over.
 */
function useChatHere(shown: boolean, chat: boolean) {
  const [room, setRoom] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!shown) return;
    const page = document.documentElement;
    page.dataset.code = chat ? "chat" : "alone";
    return () => void delete page.dataset.code;
  }, [chat, shown]);
  useLayoutEffect(() => {
    if (!shown || !room) return;
    const page = document.documentElement;
    const fit = () => {
      const { left, top, width, height } = room.getBoundingClientRect();
      for (const [side, px] of Object.entries({ left, top, width, height })) page.style.setProperty(`--code-chat-${side}`, `${px}px`);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(room);
    // The room can move without changing size.
    window.addEventListener("resize", fit);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [room, shown]);
  return setRoom;
}

/**
 * Code mode: VS Code over the whole window, on the person's own folder for a repo or a chat's own copy, with the chat
 * at its right. While it's open the app's shortcuts wait. Away from it the page stays as it was, so coming back is
 * where they left off.
 */
export function CodeMode({ at: { remote, task, title }, shown, onLeave, onGone }: { at: CodeAt; shown: boolean; onLeave: () => void; onGone: () => void }) {
  const repo = repoName(remote);
  const { at, ready, again } = useEditor(repo, task);
  const [chat, setChat] = useState(() => localStorage.getItem(CHAT_KEY) !== "hidden");
  const room = useChatHere(shown, chat);
  const layout = useResizablePanesLayout({ id: "warpcore.code", panelIds: chat ? ["code-files", "code-chat"] : ["code-files"] });
  const frame = useRef<HTMLIFrameElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const gone = useRef(onGone);
  gone.current = onGone;
  const url = "url" in at ? at.url : null;
  const name = repo.split("/").at(-1)!;

  useEffect(() => {
    if (shown) return;
    const timer = setTimeout(() => gone.current(), KEEP_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  useEffect(() => {
    if (!url) return;
    const hear = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== new URL(url).origin) return;
      const said = (event.data as { warpcore?: unknown } | null)?.warpcore;
      if (said === "ready") ready();
      else if (said === "chat-mode") leave.current();
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [ready, url]);

  // The rest of the app is there but out of sight and reach (code-mode.css), and gets its focus back after.
  useEffect(() => {
    if (!shown) return;
    const from = document.activeElement;
    back.current?.focus();
    const goBack = (event: KeyboardEvent) => {
      if (!goesBack(event)) return;
      event.preventDefault();
      event.stopPropagation();
      leave.current();
    };
    // The app's shortcuts listen on the window, so a key stops just short of it: the chat and its menus still hear it.
    const keep = (event: KeyboardEvent) => event.stopPropagation();
    window.addEventListener("keydown", goBack, true);
    document.addEventListener("keydown", keep);
    return () => {
      window.removeEventListener("keydown", goBack, true);
      document.removeEventListener("keydown", keep);
      // Someone writing in the chat goes on writing.
      if (from instanceof HTMLElement && !document.activeElement?.closest("[data-conversation]")) from.focus();
    };
  }, [shown]);
  useEffect(() => {
    if (shown && at.is === "ready") frame.current?.focus();
  }, [at.is, shown]);

  // While the line beside the chat is dragged, a quick pull would land in the frame, which keeps the pointer to itself.
  useEffect(() => {
    if (!shown) return;
    const hold = (event: PointerEvent) => void (frame.current && (frame.current.style.pointerEvents = event.type === "pointerdown" ? "none" : ""));
    const kinds = ["pointerdown", "pointerup", "pointercancel"] as const;
    for (const kind of kinds) window.addEventListener(kind, hold, true);
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, hold, true);
    };
  }, [shown]);

  const buttons = windowControls();
  return createPortal(
    <section aria-label="Code mode" data-code-mode={at.is} hidden={!shown} className="fixed inset-0 z-48 flex flex-col bg-surface-sunken text-text-body [&[hidden]]:hidden">
      <header data-slot="title-row" className="flex h-12 shrink-0 items-center gap-2 px-2">
        {buttons === "mac" ? <span aria-hidden="true" className="w-16 shrink-0" /> : null}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button ref={back} variant="ghost" size="sm" onClick={onLeave}>
                <Icon name="chevron--left" size="sm" />
                Chat mode
              </Button>
            }
          />
          <TooltipContent side="bottom">{mac() ? "⌃⌘H" : "Ctrl Alt H"}</TooltipContent>
        </Tooltip>
        <span className="shrink-0 text-body font-medium">{name}</span>
        {title ? <span className="min-w-0 truncate text-body text-text-muted">{title}</span> : null}
        <span className="ms-auto flex shrink-0 items-center gap-2">
          {at.is === "ready" ? task ? <Finish taskId={task} /> : <FinishFolder repo={repo} shown={shown} /> : null}
          <IconButton
            icon={chat ? "open-panel--filled--right" : "open-panel--right"}
            size="icon-sm"
            label={chat ? "Hide chat" : "Show chat"}
            onClick={() => {
              localStorage.setItem(CHAT_KEY, chat ? "hidden" : "shown");
              setChat(!chat);
            }}
          />
          <DesktopWindowControls />
        </span>
      </header>
      <div className="min-h-0 flex-1">
        <ResizablePanes defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged}>
          <ResizablePane id="code-files" minSize="40%">
            <div className="relative h-full min-h-0">
              {url && task && at.is === "ready" ? <CodeLink frame={frame} origin={new URL(url).origin} taskId={task} /> : null}
              {url ? <iframe ref={frame} title={`${name} in VS Code`} src={url} allow="clipboard-read; clipboard-write" className={`absolute inset-0 size-full border-0 ${at.is === "ready" ? "" : "invisible"}`} /> : null}
              {at.is === "ready" && shown ? <OfferSetup onBrought={again} /> : null}
              {at.is === "ready" ? null : (
                <div className="absolute inset-0 grid place-items-center p-6">
                  {at.is === "getting" || at.is === "opening" ? (
                    <div className="flex w-60 flex-col gap-3 text-center text-body">
                      <Progress aria-label={at.is === "getting" ? "Getting VS Code" : "Opening"} value={at.is === "getting" ? at.share : null} />
                      <span aria-hidden="true">{at.is === "getting" ? "Getting VS Code" : `Opening ${name}`}</span>
                    </div>
                  ) : (
                    <EmptyState
                      tone="critical"
                      title={at.is === "no-space" ? `Free up ${size(at.short)} to set up code mode` : "Code mode didn't open"}
                      action={<Button onClick={again}>Try again</Button>}
                    />
                  )}
                </div>
              )}
            </div>
          </ResizablePane>
          {chat ? <ResizableHandle label="Resize the chat" withGrip /> : null}
          {chat ? (
            <ResizablePane id="code-chat" defaultSize="28%" minSize={`${CHAT_MIN}px`}>
              {/* The room before it is the line's, or the chat, which is over it, would take the drag. */}
              <div className="h-full py-1 ps-2 pe-1">
                <div ref={room} className="h-full" />
              </div>
            </ResizablePane>
          ) : null}
        </ResizablePanes>
      </div>
    </section>,
    document.body,
  );
}
