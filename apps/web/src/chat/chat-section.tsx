import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AppFrameColumn, AppFrameList, Sheet, SheetContent, SheetHeader, SheetTitle, useAppFrame } from "@unicron/ui";
import { navigate, useRoute } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { useReselect } from "../shell/refresh";
import { Conversation } from "./conversation";
import { ChatTasksProvider } from "./context-panel/data";
import { ChatWorkspace } from "./context-panel/workspace";
import { useConversation } from "./conversation-state";
import { useConversationPanel, useListPanel } from "./panel-state";

/**
 * Alone in the content, a column is the reading column: centred, 720 px at most (Unicron's own measure).
 * `useViewport` decides when; `lg:` only keeps a stale answer from showing. Turning an iPad sideways
 * rebuilds the conversation a moment before this component hears of the new width, and the list
 * restores the reader's place as it's rebuilt. Were the column still 720 px wide then, the text
 * would wrap again a moment later and move what they were reading.
 */
const ALONE = "mx-auto w-full max-w-(--c-app-frame-reading) lg:max-w-none";

/**
 * The chat list loads beside the first draw, not in it: on a phone the chat comes first and the list is a
 * screen of its own, and its menus, layers and swipes shouldn't slow the chat's start (the mid-range phone budget).
 */
const ConversationList = lazy(() => import("./conversation-list").then((m) => ({ default: m.ConversationList })));
/** A project's threads, the same way: they bring the Board's rows, which the first draw of a chat doesn't need. */
const ProjectThreads = lazy(() => import("../projects/project-threads").then((m) => ({ default: m.ProjectThreads })));

/** A conversation and what belongs to it. There's no panel without a conversation for it to belong to. */
function ConversationArea() {
  const { session } = useConversation();
  const { setTaskId } = useConversationPanel();
  const sessionId = session?.id ?? null;
  // A task belongs to its conversation, so it doesn't stay open beside another one.
  const [shownFor, setShownFor] = useState(sessionId);
  if (shownFor !== sessionId) {
    setShownFor(sessionId);
    setTaskId(null);
  }
  return (
    <ChatTasksProvider sessionId={sessionId}>
      <ChatWorkspace>
        <section aria-label="Conversation" className="flex h-full min-w-0 flex-1 flex-col bg-surface-slot">
          <h2 className="sr-only">Conversation</h2>
          <Conversation />
        </section>
      </ChatWorkspace>
    </ChatTasksProvider>
  );
}

/**
 * The Chat section: the chat list, the conversation, and its context panel (the chat workspace,
 * Warpcore U-09), laid out by the room there is. A chat in a project has the project's threads in the
 * list's place (the project page, Warpcore canvas): its chat first, then its threads by attention.
 *
 * - From 1024 px: the list in a 270 px column beside the conversation, with Hide chats and Show
 *   chats (and Cmd or Ctrl + backslash). The panel beside the chat: open, a rail, or hidden. Under
 *   1280 px, opening the panel hides the list, and bringing the list back turns the panel to its rail.
 * - 600 to 1023 px: the conversation alone, in the reading column. The list is a screen of its own
 *   at `/chats`, and the panel a sheet from the side.
 * - A phone, a short screen, a book-pose fold: the conversation, with the list in a sheet.
 */
export function ChatSection() {
  const route = useRoute();
  const list = useListPanel();
  const { session } = useConversation();
  // A chat in a project is a thread of it: the column beside it is the project's threads (Warpcore canvas, Project).
  const projectId = route.kind === "session" ? (session?.projectId ?? null) : null;
  const { layout, split } = useAppFrame();
  const phone = layout === "phone" || layout === "rail";
  const { mode, show } = list;
  // With the context panel beside the chat, the column runs the frame's full height, so the panel and the rules
  // reach its top and bottom edges; the chat workspace keeps its content where it was (`EDGE`).
  const { placement } = useConversationPanel();
  const bleed = !phone && placement === "beside";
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
      <Suspense fallback={null}>
        <ConversationList placement="screen" />
      </Suspense>
    );
  }

  return (
    <>
      {/* A phone's list, and the list over a pane open beside the chat (Warpcore 12): Escape or a pick puts it away. */}
      <Sheet open={(mode === "sheet" && list.open) || list.overlay} onOpenChange={(open) => (open ? list.show() : list.dismiss())}>
        <SheetContent side="left" aria-label="Conversation list">
          <SheetHeader>
            <SheetTitle>Chats</SheetTitle>
          </SheetHeader>
          <Suspense fallback={null}>
            <ConversationList placement="sheet" onChosen={list.dismiss} />
          </Suspense>
        </SheetContent>
      </Sheet>

      {/* The sidebar lists the conversations, so the project's threads have their own column wherever two columns fit. */}
      {split && projectId && (
        <AppFrameList size="narrow" role="complementary" aria-label="Project threads">
          <Suspense fallback={null}>
            <ProjectThreads projectId={projectId} route={route} />
          </Suspense>
        </AppFrameList>
      )}
      {mode === "pinned" && list.open && !list.overlay && !projectId && (
        <AppFrameList size="narrow" role="complementary" aria-label="Conversation list">
          {/* The list scrolls inside itself, under its head, so it needs the column's height. */}
          <div className="flex h-full min-h-0 flex-col">
            <Suspense fallback={null}>
              <ConversationList placement="column" onCollapse={list.toggle} />
            </Suspense>
          </div>
        </AppFrameList>
      )}
      <AppFrameColumn bleed={bleed}>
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
