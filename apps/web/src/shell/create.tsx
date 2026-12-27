import { createContext, useCallback, useContext, useRef, type ReactNode } from "react";
import { DOC_WORDS } from "../canvas/canvases";
import { api, wordsFor } from "../chat/api";
import { docPath, NEW_PATH, type Section } from "../chat/route";
import { markFresh } from "../docs/fresh";
import { navigate, useRoute } from "./navigation";
import { useToast } from "./toasts";

/** What the create button makes. It follows the section: a chat, or a doc. */
export type CreateKind = "chat" | "doc";

export const CREATE_LABEL: Record<CreateKind, string> = { chat: "New chat", doc: "New doc" };

/** On Search, Spend and Settings, which are under no section, it makes a chat. */
export const createKindFor = (section: Section | null): CreateKind => (section === "docs" ? "doc" : "chat");

type OpenCreate = (kind: CreateKind, how?: { replace?: boolean }) => void;

const CreateContext = createContext<OpenCreate>((kind, how) => {
  if (kind === "chat") navigate(NEW_PATH, how);
});

/**
 * Makes things from anywhere. New doc has no form (Sean, 2026-12-22): it opens an empty doc, ready to type in, and its
 * name, kind and chat are set there. Work is asked for in a chat (Sean, 2026-12-26).
 */
export function CreateProvider({ children }: { children: ReactNode }) {
  const route = useRoute();
  const toast = useToast();
  const making = useRef(false);
  // A doc made from inside a chat starts on that chat. From anywhere else the form says.
  const chat = route.kind === "session" ? route.id : undefined;

  const openCreate = useCallback<OpenCreate>((kind, how) => {
    if (kind === "chat") {
      navigate(NEW_PATH, how);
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

  return <CreateContext.Provider value={openCreate}>{children}</CreateContext.Provider>;
}

/**
 * Starts making something, from anywhere. A chat opens at `/new`, and a doc opens empty in the editor.
 */
export function useOpenCreate(): OpenCreate {
  return useContext(CreateContext);
}
