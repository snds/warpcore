import { useCallback } from "react";
import { useConversation } from "../chat/conversation-state";
import { useConversationPanel } from "../chat/panel-state";
import { NEW_PATH, sessionPath, type Section } from "../chat/route";
import { navigate } from "./navigation";

/** What the create button makes. It follows the section: a chat, a doc, a task. */
export type CreateKind = "chat" | "doc" | "task";

export const CREATE_LABEL: Record<CreateKind, string> = { chat: "New chat", doc: "New doc", task: "New task" };

/** On Search, Spend and Settings, which are under no section, it makes a chat. */
export const createKindFor = (section: Section | null): CreateKind => (section === "docs" ? "doc" : section === "tasks" ? "task" : "chat");

/**
 * Starts making something, from anywhere. A chat opens at `/new`. A doc and a task are still made
 * inside a chat, as they always were: this opens the chat that's showing, or the newest one, with
 * its panel on its tasks and canvases. With no chat at all there's nothing to make them in, so it
 * starts one. (The redesign's New doc and New task forms replace the inside of this.)
 */
export function useOpenCreate(): (kind: CreateKind, how?: { replace?: boolean }) => void {
  const { session, sessions } = useConversation();
  const { requestCreate } = useConversationPanel();
  const chat = session?.id ?? sessions[0]?.id ?? null;
  return useCallback(
    (kind: CreateKind, how?: { replace?: boolean }) => {
      if (kind === "chat" || !chat) {
        navigate(NEW_PATH, how);
        return;
      }
      requestCreate(kind);
      navigate(sessionPath(chat), how);
    },
    [chat, requestCreate],
  );
}
