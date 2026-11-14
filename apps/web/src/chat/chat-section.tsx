import { useEffect, useRef, useState } from "react";
import { AppFrameColumn, AppFrameCompanion, AppFrameList, Sheet, SheetContent, SheetHeader, SheetTitle, useAppFrame } from "@unicron/ui";
import { navigate, useRoute } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { useReselect } from "../shell/refresh";
import { Conversation } from "./conversation";
import { ConversationList } from "./conversation-list";
import { ConversationPanel } from "./conversation-panel";
import { useConversation } from "./conversation-state";
import { useConversationPanel, useListPanel } from "./panel-state";

/** How long to look for the panel's own New button after asking for it: a sheet takes a moment to arrive. */
const FOCUS_TRIES = 20;

/**
 * Alone in the content, a column is the reading column: centred, 720 px at most (Unicron's own measure).
 * `useViewport` decides when; `lg:` only keeps a stale answer from showing. Turning an iPad sideways
 * rebuilds the conversation a moment before this component hears of the new width, and the list
 * restores the reader's place as it's rebuilt. Were the column still 720 px wide then, the text
 * would wrap again a moment later and move what they were reading.
 */
const ALONE = "mx-auto w-full max-w-(--c-app-frame-reading) lg:max-w-none";

/** A conversation and what belongs to it. There's no panel without a conversation for it to belong to. */
function ConversationArea() {
  const { session } = useConversation();
  const panel = useConversationPanel();
  const { setDocId, pendingDoc, clearPendingDoc, setTaskId, setOpen, pendingCreate, clearPendingCreate } = panel;
  const sessionId = session?.id ?? null;
  const inPanel = useRef<HTMLDivElement>(null);
  /** The list in the panel whose own New button should take focus, once the panel has drawn it. */
  const [startIn, setStartIn] = useState<string | null>(null);
  // A canvas or task belongs to its conversation, so it doesn't stay open beside another one.
  const [shownFor, setShownFor] = useState(sessionId);
  if (shownFor !== sessionId) {
    setShownFor(sessionId);
    setDocId(null);
    setTaskId(null);
  }
  // Asked for from Docs, and its conversation has now opened.
  useEffect(() => {
    if (!pendingDoc || pendingDoc.sessionId !== sessionId) return;
    setDocId(pendingDoc.docId);
    setOpen(true);
    clearPendingDoc();
  }, [clearPendingDoc, pendingDoc, sessionId, setDocId, setOpen]);
  // New doc or New task, from the top bar: the panel opens on this conversation's own lists, where
  // each is made today, with focus on the button that starts one.
  useEffect(() => {
    if (!pendingCreate || !sessionId) return;
    setDocId(null);
    setTaskId(null);
    setOpen(true);
    setStartIn(pendingCreate === "task" ? "Tasks" : "Canvases");
    clearPendingCreate();
  }, [clearPendingCreate, pendingCreate, sessionId, setDocId, setOpen, setTaskId]);
  useEffect(() => {
    if (!startIn) return;
    let tries = 0;
    let frame = requestAnimationFrame(function look() {
      const start = inPanel.current?.querySelector<HTMLElement>(`section[aria-label="${startIn}"] button`);
      if (start) {
        start.scrollIntoView({ block: "nearest" });
        start.focus({ preventScroll: true });
        setStartIn(null);
      } else if (++tries < FOCUS_TRIES) frame = requestAnimationFrame(look);
      else setStartIn(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [startIn]);
  // Left before its conversation opened: the request doesn't wait around for the next visit.
  useEffect(() => clearPendingCreate, [clearPendingCreate]);
  return (
    <AppFrameCompanion
      open={panel.open && session !== null}
      onOpenChange={panel.setOpen}
      title="Conversation panel"
      id="warpcore.panel"
      detail={
        <div ref={inPanel} className="contents">
          <ConversationPanel />
        </div>
      }
    >
      <section aria-label="Conversation" className="flex h-full min-w-0 flex-1 flex-col bg-surface-slot">
        <h2 className="sr-only">Conversation</h2>
        <Conversation />
      </section>
    </AppFrameCompanion>
  );
}

/**
 * The Chat section: the chat list, the conversation, and its panel. Today's three parts, laid out by
 * the room there is. (The chat workspace of the redesign replaces the inside of this.)
 *
 * - From 1024 px: the list in a column beside the conversation. Under 1280 px, opening the panel
 *   hides the list, since the three don't fit.
 * - 600 to 1023 px: the conversation alone, in the reading column. The list is a screen of its own
 *   at `/chats`, and the panel a sheet from the side.
 * - A phone, a short screen, a book-pose fold: the conversation, with the list in a sheet.
 */
export function ChatSection({ viewer }: { viewer: string | null | undefined }) {
  const route = useRoute();
  const list = useListPanel();
  const { layout } = useAppFrame();
  const phone = layout === "phone" || layout === "rail";
  const { mode, show } = list;
  const listScreen = route.kind === "chats";
  // A second press on the Chat tab (decisions §8): a chat's root is the end of it, so it goes to the newest message.
  const sectionRef = useRef<HTMLDivElement>(null);
  useReselect("chat", () => {
    const messages = sectionRef.current?.querySelector<HTMLElement>('[role="group"][aria-label="Messages"]');
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    messages?.scrollTo({ top: messages.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  });

  // `/chats` is a screen only where the list has no column. Anywhere else it's the chat, with its list showing.
  useEffect(() => {
    if (!listScreen || mode === "pushed") return;
    navigate("/", { replace: true });
    show();
  }, [listScreen, mode, show]);

  if (listScreen && mode === "pushed") {
    return (
      <AppFrameColumn aria-label="Chats">
        <div className={`${ALONE} flex h-full min-h-0 min-w-0 flex-col`}>
          <ShellNotices />
          <ConversationList viewer={viewer} />
        </div>
      </AppFrameColumn>
    );
  }

  return (
    <>
      <Sheet open={mode === "sheet" && list.open} onOpenChange={(open) => (open ? list.show() : list.dismiss())}>
        <SheetContent side="left" aria-label="Conversation list">
          <SheetHeader>
            <SheetTitle>Chats</SheetTitle>
          </SheetHeader>
          <ConversationList viewer={viewer} onChosen={list.dismiss} />
        </SheetContent>
      </Sheet>

      {mode === "pinned" && list.open && (
        <AppFrameList size="narrow" role="complementary" aria-label="Conversation list">
          {/* The list scrolls inside itself, with who's signed in held at its foot, so it needs the column's height. */}
          <div className="flex h-full min-h-0 flex-col">
            <ConversationList viewer={viewer} onCollapse={list.toggle} />
          </div>
        </AppFrameList>
      )}
      <AppFrameColumn>
        {/*
          A tabletop fold measures up from what sits under the content, and 1.0's frame no longer says what that is.
          On a phone the column is the frame's scroller, but the chat is a fixed screen whose one scroller is the
          message list: the clip keeps anything that hangs past the screen from giving the column a scroll, so
          dragging on the composer never moves the conversation.
        */}
        <div ref={sectionRef} className={`flex h-full min-h-0 min-w-0 flex-col ${mode === "pushed" ? ALONE : ""} ${phone ? "overflow-clip [--app-frame-below:var(--app-frame-bottom-clear)]" : "[--app-frame-below:--spacing(6)]"}`}>
          <ShellNotices />
          <div className="flex min-h-0 min-w-0 flex-1">
            <ConversationArea />
          </div>
        </div>
      </AppFrameColumn>
    </>
  );
}
