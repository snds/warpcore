import { useMemo } from "react";
import { ListRow, SectionHeader, Sheet, SheetBody, SheetContent, SheetHeader, SheetOverline, SheetTitle } from "@unicron/ui";
import type { Session } from "@warpcore/contracts";
import { count } from "../shell/format";
import { navigate } from "../shell/navigation";
import { ChatRow, ChatRowHostProvider } from "./chat-row";
import { useConversation } from "./conversation-state";
import { useListPanel } from "./panel-state";
import { useContextReach } from "./context-panel/workspace";
import type { ContextTab } from "./context-panel/state";
import { choiceLabel } from "./model-picker";
import { CHATS_PATH, sessionPath } from "./route";
import { UNTITLED_CHAT } from "./title";

/** How many recent chats the sheet lists after the pinned ones (Warpcore U-07). */
export const RECENT_CHATS = 5;

/**
 * The chats the sheet offers: pinned first, then the five most recently updated, never the open
 * one, never an archived one. Pure, so the order is tested.
 */
export function sheetChats(sessions: readonly Session[], openId: string | null, recent = RECENT_CHATS): Session[] {
  // As the Chats screen: a project's own chat that nothing was said in yet isn't a chat to list.
  const others = sessions.filter((s) => s.id !== openId && !s.archivedAt && !(s.kind === "project_chat" && s.lastSeq === 0));
  const byUpdate = (a: Session, b: Session) => b.updatedAt.localeCompare(a.updatedAt);
  const pinned = others.filter((s) => s.pinnedAt).sort(byUpdate);
  const rest = others.filter((s) => !s.pinnedAt).sort(byUpdate).slice(0, recent);
  return [...pinned, ...rest];
}

const ROWS: { tab: ContextTab; label: string }[] = [
  { tab: "tasks", label: "Tasks" },
  { tab: "artifacts", label: "Artifacts" },
  { tab: "envs", label: "Envs" },
  { tab: "files", label: "Files" },
];

/**
 * The Chat sheet (Warpcore U-07; decisions §8: a section's places open from its page head): what the
 * phone's chat head opens. "This chat": who answers, then the four context tabs with their counts,
 * each opening the context sheet on that tab. "Chats": pinned ones, then the five most recent, then
 * All chats.
 */
export function ChatSheet({ open, onOpenChange, onWhoAnswers }: { open: boolean; onOpenChange: (open: boolean) => void; onWhoAnswers: () => void }) {
  const { session, sessions, aliases, aliasChoice, alias } = useConversation();
  const { tabs, openOn } = useContextReach();
  const list = useListPanel();
  const chats = useMemo(() => sheetChats(sessions, session?.id ?? null), [session?.id, sessions]);
  const host = useMemo(() => ({ onChosen: () => onOpenChange(false) }), [onOpenChange]);
  const toTab = (tab: ContextTab) => {
    onOpenChange(false);
    openOn(tab);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" height="full" data-chat-sheet="">
        <SheetHeader>
          <SheetOverline>Chat</SheetOverline>
          <SheetTitle>{session ? (session.title ?? UNTITLED_CHAT) : "New chat"}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-6">
            <section aria-label="This chat" className="flex flex-col gap-2">
              <SectionHeader title="This chat" level={2} />
              <div role="list" aria-label="This chat" className="flex flex-col">
                <ListRow role="listitem" data-row="who-answers" title="Who answers" status={choiceLabel(aliasChoice, alias)} disabled={aliases.length === 0} disabledReason={aliases.length === 0 ? "No models connected." : undefined} onClick={onWhoAnswers} />
                {session &&
                  ROWS.map(({ tab, label }) => {
                    const shown = tabs.find((t) => t.value === tab)?.count;
                    return <ListRow key={tab} role="listitem" data-row={tab} title={label} status={shown === undefined ? undefined : count(shown)} onClick={() => toTab(tab)} />;
                  })}
              </div>
            </section>
            <section aria-label="Chats" className="flex flex-col gap-2">
              <SectionHeader title="Chats" level={2} />
              <ChatRowHostProvider value={host}>
                <div role="list" aria-label="Chats" className="flex flex-col">
                  {chats.map((chat) => (
                    <ChatRow key={chat.id} session={chat} href={sessionPath(chat.id)} />
                  ))}
                  <ListRow
                    role="listitem"
                    data-row="all-chats"
                    title="All chats"
                    href={CHATS_PATH}
                    onClick={(event) => {
                      event.preventDefault();
                      onOpenChange(false);
                      // Where the list is a sheet, it comes up over the chat: no step to go back through. Else its screen.
                      if (list.mode === "sheet") list.show();
                      else navigate(CHATS_PATH);
                    }}
                  />
                </div>
              </ChatRowHostProvider>
            </section>
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Chat details in a thread on a phone (coverage canvas, decision 4): the info button's list of this
 * chat's panes, each with what it holds. A pane then opens full screen.
 */
export function ChatDetailsSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { session } = useConversation();
  const { tabs, openOn } = useContextReach();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" data-chat-details="">
        <SheetHeader>
          <SheetOverline>Chat details</SheetOverline>
          <SheetTitle>{session ? (session.title ?? UNTITLED_CHAT) : "New chat"}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div role="list" aria-label="Panes" className="flex flex-col">
            {tabs.map((tab) => (
              <ListRow
                key={tab.value}
                role="listitem"
                data-row={tab.value}
                title={tab.label}
                status={tab.count === undefined ? undefined : count(tab.count)}
                onClick={() => {
                  onOpenChange(false);
                  openOn(tab.value as ContextTab);
                }}
              />
            ))}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
