import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { NEW_PATH, type Section } from "../chat/route";
import { navigate, useRoute } from "./navigation";

// The forms load when one is first asked for, not with the app.
const NewTaskLayer = lazy(() => import("../tasks/new-task").then((m) => ({ default: m.NewTaskLayer })));
const NewDocLayer = lazy(() => import("../docs/new-doc").then((m) => ({ default: m.NewDocLayer })));

/** What the create button makes. It follows the section: a chat, a doc, a task. */
export type CreateKind = "chat" | "doc" | "task";

export const CREATE_LABEL: Record<CreateKind, string> = { chat: "New chat", doc: "New doc", task: "New task" };

/** On Search, Spend and Settings, which are under no section, it makes a chat. */
export const createKindFor = (section: Section | null): CreateKind => (section === "docs" ? "doc" : section === "tasks" ? "task" : "chat");

type OpenCreate = (kind: CreateKind, how?: { replace?: boolean }) => void;

const CreateContext = createContext<OpenCreate>((kind, how) => {
  if (kind === "chat") navigate(NEW_PATH, how);
});

/**
 * Holds the two forms that make things from anywhere: New task and New doc. Each is a layer over
 * whatever is on screen, so opening one adds no step to go back through. A form stays mounted once
 * it has opened, which is what keeps a half-typed task or title for the session.
 */
export function CreateProvider({ children }: { children: ReactNode }) {
  const route = useRoute();
  const [open, setOpen] = useState<"doc" | "task" | null>(null);
  const [used, setUsed] = useState({ doc: false, task: false });
  // A task or a doc made from inside a chat starts on that chat. From anywhere else the form says.
  const chat = route.kind === "session" ? route.id : undefined;

  const openCreate = useCallback<OpenCreate>((kind, how) => {
    if (kind === "chat") {
      navigate(NEW_PATH, how);
      return;
    }
    setUsed((now) => (now[kind] ? now : { ...now, [kind]: true }));
    setOpen(kind);
  }, []);
  const close = useCallback((next: boolean) => {
    if (!next) setOpen(null);
  }, []);
  const layers = useMemo(
    () => (
      <Suspense fallback={null}>
        {used.task && <NewTaskLayer open={open === "task"} onOpenChange={close} sessionId={chat} />}
        {used.doc && <NewDocLayer open={open === "doc"} onOpenChange={close} />}
      </Suspense>
    ),
    [chat, close, open, used.doc, used.task],
  );

  return (
    <CreateContext.Provider value={openCreate}>
      {children}
      {layers}
    </CreateContext.Provider>
  );
}

/**
 * Starts making something, from anywhere. A chat opens at `/new`. A doc and a task each open their
 * form, as a layer over what's on screen: New doc, New task.
 */
export function useOpenCreate(): OpenCreate {
  return useContext(CreateContext);
}
