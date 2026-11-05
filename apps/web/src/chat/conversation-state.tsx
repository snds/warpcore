import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AliasInfo, Message, Reply, ReplyEvent, Session, Spend } from "@warpcore/contracts";
import { api, ApiFailure } from "./api";
import { followReply } from "./follow-reply";

const ALIAS_KEY = "warpcore.alias";
const TITLE_LENGTH = 60;
/** How often streamed text reaches the screen. Parsing markdown for every token would be wasted work. */
const PAINT_MS = 50;

const readAlias = () => {
  try {
    return localStorage.getItem(ALIAS_KEY);
  } catch {
    return null;
  }
};

const saveAlias = (alias: string) => {
  try {
    localStorage.setItem(ALIAS_KEY, alias);
  } catch {
    // A private window can refuse storage. The choice just won't be remembered.
  }
};

export type LiveReply = {
  reply: Reply;
  text: string;
  route: Extract<ReplyEvent, { type: "routing" }> | null;
};

export type ConversationState = {
  status: "loading" | "ready" | "signed-out" | "failed";
  sessions: Session[];
  session: Session | null;
  messages: Message[];
  aliases: AliasInfo[];
  alias: string | null;
  spend: Spend | null;
  live: LiveReply | null;
  draft: string;
  /** Why the last thing didn't work, in words for the reader. */
  notice: string | null;
  /** The newest finished message is a person's, with nothing answering it. */
  canRetry: boolean;
  setDraft: (draft: string) => void;
  setAlias: (alias: string) => void;
  send: () => Promise<void>;
  retry: () => Promise<void>;
  stop: () => Promise<void>;
  open: (sessionId: string) => Promise<void>;
  startNew: () => void;
};

const ConversationContext = createContext<ConversationState | null>(null);

export function useConversation() {
  const state = useContext(ConversationContext);
  if (!state) throw new Error("useConversation needs a ConversationProvider");
  return state;
}

const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");

/**
 * One conversation, kept above the slots: a phone switching tabs, or a window resized across a
 * breakpoint, unmounts the conversation slot, and neither should stop a reply or lose a draft.
 */
export function ConversationProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ConversationState["status"]>("loading");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [aliases, setAliases] = useState<AliasInfo[]>([]);
  const [alias, setAliasState] = useState<string | null>(null);
  const [spend, setSpend] = useState<Spend | null>(null);
  const [live, setLive] = useState<LiveReply | null>(null);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const unfollow = useRef<(() => void) | null>(null);
  const openedId = useRef<string | null>(null);

  const stopFollowing = useCallback(() => {
    unfollow.current?.();
    unfollow.current = null;
  }, []);

  const reload = useCallback(async (sessionId: string) => {
    const fresh = await api.session(sessionId);
    const list = await api.messages(fresh);
    if (openedId.current !== sessionId) return;
    setSession(fresh);
    setMessages(list);
  }, []);

  const follow = useCallback(
    (reply: Reply) => {
      stopFollowing();
      setLive({ reply, text: "", route: null });
      let pending = "";
      let paint: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        paint = undefined;
        const text = pending;
        pending = "";
        if (text) setLive((current) => (current?.reply.id === reply.id ? { ...current, text: current.text + text } : current));
      };
      const finish = (message: Message | null) => {
        clearTimeout(paint);
        setLive(null);
        if (message) {
          setMessages((current) => (current.some((m) => m.id === message.id) ? current : [...current, message]));
        }
        void api.sessions().then(setSessions, () => {});
      };

      const stop = followReply({
        url: api.eventsUrl(reply),
        onEvent: (event) => {
          switch (event.type) {
            case "routing":
              setLive((current) => (current?.reply.id === reply.id ? { ...current, route: event } : current));
              break;
            case "token":
              pending += event.text;
              paint ??= setTimeout(flush, PAINT_MS);
              break;
            case "cost":
              if (event.spend) setSpend(event.spend);
              break;
            case "done":
              finish(event.message);
              break;
            case "error":
              setNotice(event.message);
              finish(event.partial);
              break;
            default:
              break;
          }
        },
        // It finished while this device was away, or the API restarted. What's stored is the truth.
        onLost: () => {
          clearTimeout(paint);
          setLive(null);
          void reload(reply.sessionId).catch(() => {});
        },
      });
      unfollow.current = () => {
        clearTimeout(paint);
        stop();
      };
    },
    [reload, stopFollowing],
  );

  const open = useCallback(
    async (sessionId: string) => {
      stopFollowing();
      setLive(null);
      setNotice(null);
      openedId.current = sessionId;
      try {
        await reload(sessionId);
        const running = await api.activeReply(sessionId);
        if (running && openedId.current === sessionId) follow(running);
      } catch (err) {
        setNotice(wordsFor(err));
      }
    },
    [follow, reload, stopFollowing],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [list, available] = await Promise.all([api.sessions(), api.aliases()]);
        if (cancelled) return;
        setSessions(list);
        setAliases(available);
        const remembered = readAlias();
        setAliasState(available.find((a) => a.alias === remembered)?.alias ?? available[0]?.alias ?? null);
        void api.spend().then(setSpend, () => {});
        if (list[0]) await open(list[0].id);
        if (!cancelled) setStatus("ready");
      } catch (err) {
        if (!cancelled) setStatus(err instanceof ApiFailure && err.status === 401 ? "signed-out" : "failed");
      }
    })();
    return () => {
      cancelled = true;
      stopFollowing();
    };
    // Once, when the app starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coming back to the page, another device may have moved the conversation on.
  useEffect(() => {
    const onVisible = () => {
      const id = openedId.current;
      if (document.visibilityState !== "visible" || !id || unfollow.current) return;
      void (async () => {
        await reload(id);
        const running = await api.activeReply(id);
        if (running && openedId.current === id) follow(running);
        setSessions(await api.sessions());
      })().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [follow, reload]);

  const startReply = useCallback(
    async (sessionId: string, chosen: string) => {
      setNotice(null);
      follow(await api.startReply(sessionId, chosen));
    },
    [follow],
  );

  const send = useCallback(async () => {
    const content = draft.trim();
    if (!content || !alias || live) return;
    setDraft("");
    setNotice(null);
    let sent = false;
    try {
      let current = session;
      if (!current) {
        current = await api.createSession(content.slice(0, TITLE_LENGTH));
        openedId.current = current.id;
        setSession(current);
        setMessages([]);
      }
      const message = await api.send(current.id, content, alias);
      sent = true;
      setMessages((list) => [...list, message]);
      await startReply(current.id, alias);
      setSessions(await api.sessions());
    } catch (err) {
      // A message that never reached the server goes back in the box. One that did is on screen, with Try again.
      if (!sent) setDraft((now) => now || content);
      setNotice(wordsFor(err));
    }
  }, [alias, draft, live, session, startReply]);

  const retry = useCallback(async () => {
    if (!session || !alias || live) return;
    try {
      await startReply(session.id, alias);
    } catch (err) {
      setNotice(wordsFor(err));
    }
  }, [alias, live, session, startReply]);

  const stop = useCallback(async () => {
    if (!live) return;
    try {
      await api.cancelReply(live.reply);
    } catch (err) {
      setNotice(wordsFor(err));
    }
  }, [live]);

  const startNew = useCallback(() => {
    stopFollowing();
    openedId.current = null;
    setLive(null);
    setSession(null);
    setMessages([]);
    setNotice(null);
  }, [stopFollowing]);

  const setAlias = useCallback((next: string) => {
    setAliasState(next);
    saveAlias(next);
  }, []);

  const canRetry = !live && messages.filter((m) => m.status === "complete").at(-1)?.role === "user";

  const value = useMemo<ConversationState>(
    () => ({ status, sessions, session, messages, aliases, alias, spend, live, draft, notice, canRetry, setDraft, setAlias, send, retry, stop, open, startNew }),
    [status, sessions, session, messages, aliases, alias, spend, live, draft, notice, canRetry, setAlias, send, retry, stop, open, startNew],
  );

  return <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>;
}
