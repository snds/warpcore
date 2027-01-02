import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Icon, IconButton } from "@unicron/ui";
import { navigate, openedFrom } from "../../shell/navigation";
import { useChatTitleMenu } from "../chat-title-menu";
import { Conversation } from "../conversation";
import { ThreadProvider, useConversation } from "../conversation-state";
import { ContextControlsProvider, useContextControls } from "../panel-state";
import { sessionPath } from "../route";
import { UNTITLED_CHAT } from "../title";
import { ChatTasksProvider } from "./data";

/**
 * One of a project's threads, in the panel beside the project's own chat (navigation canvas, A project to a thread and
 * back; Sean, 2027-01-01). Back is the list it came from, and the project's chat stays where it was.
 */
export function ThreadPane({ id, project, onBack }: { id: string; /** The project's own chat. */ project: string; onBack: () => void }) {
  return (
    <ThreadProvider key={id} id={id}>
      <OwnWork id={id}>
        <Thread id={id} project={project} onBack={onBack} />
      </OwnWork>
    </ThreadProvider>
  );
}

/** The thread's own work, and its own way to its changes: the panel around it is the project chat's. */
function OwnWork({ id, children }: { id: string; children: ReactNode }) {
  const { session } = useConversation();
  const controls = useContextControls();
  const own = useMemo(() => ({ ...controls, tab: "threads" as const, showChanges: (task: string) => navigate(sessionPath(id, { kind: "diff", id: task })) }), [controls, id]);
  return (
    <ContextControlsProvider value={own}>
      <ChatTasksProvider sessionId={session?.id ?? null}>{children}</ChatTasksProvider>
    </ContextControlsProvider>
  );
}

function Thread({ id, project, onBack }: { id: string; project: string; onBack: () => void }) {
  const { session, sessions } = useConversation();
  const menu = useChatTitleMenu();
  const heading = useRef<HTMLHeadingElement>(null);
  const title = (sessions.find((it) => it.id === id) ?? session)?.title?.trim() || UNTITLED_CHAT;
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
        {menu && (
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
        )}
        {menu?.layers}
      </div>
      <div className="flex min-h-0 flex-1 flex-col pb-6">
        <Conversation />
      </div>
    </section>
  );
}
