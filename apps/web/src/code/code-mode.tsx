import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, EmptyState, Icon, Progress, Tooltip, TooltipContent, TooltipTrigger } from "@unicron/ui";
import { apiRequest } from "../chat/api";
import { DesktopWindowControls, windowControls } from "../shell/desktop-window";
import { modKey } from "../shell/keys";
import { Editor, Opened, size } from "./editor";

const ASK_MS = 500;
/** Long past what VS Code takes to show, on a slow computer the first time too. */
const SLOW_MS = 60_000;

type At = { is: "getting"; share: number | null } | { is: "opening"; url: string | null } | { is: "ready"; url: string } | { is: "no-space"; short: number } | { is: "failed" };

/** What it opens: the person's own folder for a repo, or the copy a chat's work is in, by that work's id. */
export type Place = { repo: string; task?: string };

/** Gets VS Code if it isn't here, then opens the folder. Pressed again, it starts over from what's already there. */
function useEditor({ repo, task }: Place) {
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
 * Code mode: VS Code over the whole window, on the person's own folder for a repo or a chat's own copy. While it's open the keyboard is its
 * own, and the app's shortcuts wait. Away from it the page stays as it was, so coming back is where they left off.
 */
export function CodeMode({ place, title, shown, onLeave }: { place: Place; title?: string; shown: boolean; onLeave: () => void }) {
  const { at, ready, again } = useEditor(place);
  const frame = useRef<HTMLIFrameElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const url = "url" in at ? at.url : null;
  const name = place.repo.split("/").at(-1)!;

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

  // The rest of the app is there but out of reach, and gets its focus back after.
  useEffect(() => {
    if (!shown) return;
    const app = document.getElementById("root");
    const from = document.activeElement;
    app?.setAttribute("inert", "");
    back.current?.focus();
    const keep = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (!goesBack(event)) return;
      event.preventDefault();
      leave.current();
    };
    window.addEventListener("keydown", keep, true);
    return () => {
      window.removeEventListener("keydown", keep, true);
      app?.removeAttribute("inert");
      if (from instanceof HTMLElement) from.focus();
    };
  }, [shown]);
  useEffect(() => {
    if (shown && at.is === "ready") frame.current?.focus();
  }, [at.is, shown]);

  const buttons = windowControls();
  return createPortal(
    <section aria-label="Code mode" data-code-mode={at.is} hidden={!shown} className="fixed inset-0 z-50 flex flex-col bg-surface-sunken text-text-body [&[hidden]]:hidden">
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
        <span className="ms-auto">
          <DesktopWindowControls />
        </span>
      </header>
      <div className="relative min-h-0 flex-1">
        {url ? <iframe ref={frame} title={`${name} in VS Code`} src={url} allow="clipboard-read; clipboard-write" className={`absolute inset-0 size-full border-0 ${at.is === "ready" ? "" : "invisible"}`} /> : null}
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
    </section>,
    document.body,
  );
}
