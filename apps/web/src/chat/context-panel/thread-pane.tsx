import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Icon, IconButton } from "@unicron/ui";
import { ThreadMadeProvider } from "../../projects/made-here";
import { navigate, openedFrom, stepOut } from "../../shell/navigation";
import { useChatTitleMenu } from "../chat-title-menu";
import { Conversation } from "../conversation";
import { ThreadProvider, useConversation } from "../conversation-state";
import { ContextControlsProvider, useContextControls, type ChangesAsked } from "../panel-state";
import { sessionPath, type Beside } from "../route";
import { UNTITLED_CHAT } from "../title";
import { ChatTasksProvider } from "./data";

// Over the window, with the first file opened.
const FileLayer = lazy(() => import("./file-layer").then((m) => ({ default: m.FileLayer })));

/**
 * One of a project's threads, in the panel beside the project's own chat (navigation canvas, A project to a thread and
 * back; Sean, 2027-01-01). Back is the list it came from, and the project's chat stays where it was. `beside`: what it
 * made or changed, open large over both.
 */
export function ThreadPane({ id, project, beside, onBack }: { id: string; /** The project's own chat. */ project: string; beside: Beside | null; onBack: () => void }) {
  const at = useCallback((file: Beside) => sessionPath(project, file, id), [id, project]);
  return (
    <ThreadProvider key={id} id={id}>
      <OwnWork id={id} at={at} over={beside !== null}>
        <Thread id={id} project={project} beside={beside} onBack={onBack} />
      </OwnWork>
    </ThreadProvider>
  );
}

/** The thread's own work, and its own way to its changes: the panel around it is the project chat's. */
export function OwnWork({ id, at, over, children }: { id: string; /** Where a file of its own opens large. */ at: (file: Beside) => string; /** Something is open large already. */ over: boolean; children: ReactNode }) {
  const { session, sessions } = useConversation();
  const controls = useContextControls();
  const [changes, setChanges] = useState<ChangesAsked>({ taskId: null, path: null, n: 0 });
  const showChanges = useCallback(
    (task: string, path?: string) => {
      setChanges((was) => ({ taskId: task, path: path ?? null, n: was.n + 1 }));
      navigate(at({ kind: "diff", id: task }), { replace: over });
    },
    [at, over],
  );
  const own = useMemo(() => ({ ...controls, tab: "threads" as const, changes, showChanges }), [changes, controls, showChanges]);
  const thread = session ?? sessions.find((it) => it.id === id) ?? { id, projectId: null, updatedAt: "" };
  return (
    <ContextControlsProvider value={own}>
      <ChatTasksProvider sessionId={session?.id ?? null}>
        <ThreadMadeProvider thread={thread}>{children}</ThreadMadeProvider>
      </ChatTasksProvider>
    </ContextControlsProvider>
  );
}

/** A thread's name and its More menu, for the head over it. */
export function useThreadHead(id: string): { title: string; more: ReactNode; layers: ReactNode } {
  const { session, sessions } = useConversation();
  const menu = useChatTitleMenu();
  return {
    title: (sessions.find((it) => it.id === id) ?? session)?.title?.trim() || UNTITLED_CHAT,
    more: menu && (
      <DropdownMenu>
        <DropdownMenuTrigger render={<IconButton icon="overflow-menu--horizontal" label="More" />} />
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => navigate(sessionPath(id))}>
            <Icon name="maximize" />
            Open full page
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {menu.items}
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    layers: menu?.layers,
  };
}

function Thread({ id, project, beside, onBack }: { id: string; project: string; beside: Beside | null; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { title, more, layers } = useThreadHead(id);
  // Opened from its row, which is gone from view: focus goes on from its name.
  useEffect(() => {
    if (openedFrom(sessionPath(project))) heading.current?.focus({ preventScroll: true });
  }, [project]);
  return (
    <section
      aria-label={title}
      data-thread-chat={id}
      className="flex h-full min-h-0 flex-col bg-surface-slot [--page-gutter:--spacing(2)] [--page-measure:var(--c-app-frame-reading)] [--page-top:--spacing(3)]"
    >
      <div className="flex h-12 shrink-0 items-center gap-1 px-2 rule-b">
        <IconButton icon="arrow--left" label="Back to threads" onClick={onBack} />
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 truncate type-ui-emphasis text-text-body outline-none">
          {title}
        </h2>
        {more}
        {layers}
      </div>
      <div className="flex min-h-0 flex-1 flex-col pb-6">
        <Conversation />
      </div>
      {beside && (
        <Suspense fallback={null}>
          <FileLayer id={id} beside={beside} title={title} menu={more} onClose={() => stepOut(sessionPath(project, null, id))} />
        </Suspense>
      )}
    </section>
  );
}
