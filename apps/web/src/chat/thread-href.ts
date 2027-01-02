import { useRoute } from "../shell/navigation";
import { useConversation } from "./conversation-state";
import { useConversationPanel } from "./panel-state";
import { sessionPath, type Beside } from "./route";

/**
 * Where a chat's link goes: one of this project's threads opens in the panel beside the project's own chat, where the
 * panel stands beside it. Anywhere else, and any other chat, it's the chat's own address. `beside`: something it made.
 */
export function useThreadHref(): (id: string, beside?: Beside | null) => string {
  const route = useRoute();
  const { placement } = useConversationPanel();
  const { sessions } = useConversation();
  const home = route.kind === "session" && placement === "beside" ? sessions.find((it) => it.id === route.id && it.kind === "project_chat") : undefined;
  return (id, beside = null) => {
    const inPanel = home?.projectId && id !== home.id && sessions.some((it) => it.id === id && it.projectId === home.projectId);
    return inPanel ? sessionPath(home.id, beside, id) : sessionPath(id, beside);
  };
}
