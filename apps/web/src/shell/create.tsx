import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { DOC_WORDS } from "../canvas/canvases";
import { api, wordsFor } from "../chat/api";
import { docPath, NEW_PATH, type Section } from "../chat/route";
import { markFresh } from "../docs/fresh";
import { navigate, useRoute } from "./navigation";
import { useToast } from "./toasts";

// The form loads when it is first asked for, not with the app.
const NewTaskLayer = lazy(() => import("../tasks/new-task").then((m) => ({ default: m.NewTaskLayer })));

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
 * Makes things from anywhere. New task is a form over whatever is on screen, so opening it adds no step to go back
 * through; it stays mounted once it has opened, which keeps a half-typed task for the session. New doc has no form
 * (Sean, 2026-12-22): it opens an empty doc, ready to type in, and its name, kind and chat are set there.
 */
export function CreateProvider({ children }: { children: ReactNode }) {
  const route = useRoute();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  const making = useRef(false);
  // A task or a doc made from inside a chat starts on that chat. From anywhere else the form says.
  const chat = route.kind === "session" ? route.id : undefined;

  const openCreate = useCallback<OpenCreate>((kind, how) => {
    if (kind === "chat") {
      navigate(NEW_PATH, how);
      return;
    }
    if (kind === "task") {
      setUsed(true);
      setOpen(true);
      return;
    }
    // A second press while the first is on its way makes no second doc.
    if (making.current) return;
    making.current = true;
    api
      .createDoc(chat ?? null, DOC_WORDS.canvas.title, "canvas")
      .then(
        (doc) => {
          markFresh(doc.id);
          navigate(docPath(doc.id));
        },
        (err: unknown) => toast("Couldn't make a doc", { description: wordsFor(err) }),
      )
      .finally(() => {
        making.current = false;
      });
  }, [chat, toast]);
  const layers = useMemo(
    () => (
      <Suspense fallback={null}>
        {used && <NewTaskLayer open={open} onOpenChange={setOpen} sessionId={chat} />}
      </Suspense>
    ),
    [chat, open, used],
  );

  return (
    <CreateContext.Provider value={openCreate}>
      {children}
      {layers}
    </CreateContext.Provider>
  );
}

/**
 * Starts making something, from anywhere. A chat opens at `/new`, a doc opens empty in the editor, and a task opens
 * its form, as a layer over what's on screen.
 */
export function useOpenCreate(): OpenCreate {
  return useContext(CreateContext);
}
