import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AliasInfo, Message, Reply, ReplyEvent, Session, Spend } from "@warpcore/contracts";
import { api, ApiFailure } from "./api";
import { AUTO, autoAlias, currentAlias } from "./auto-alias";
import { clearDraftIfUnchanged, NEW_DRAFT, readDraft, saveDraft } from "./drafts";
import { followReply } from "./follow-reply";
import { goTo, NEW_PATH, routeFor, sessionPath } from "./route";

// A new key, because anything under the old one pinned an alias, and Auto is the default now.
const ALIAS_KEY = "warpcore.aliasChoice";
const TITLE_LENGTH = 60;
/** How often streamed text reaches the screen. Parsing markdown for every token would be wasted work. */
const PAINT_MS = 50;
/** How often an open window looks for what other devices have done. */
const CHECK_MS = 15_000;
/** Returning fires several events at once: visible, focus, pageshow. One look is enough. */
const RETURN_THROTTLE_MS = 2_000;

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
  /** What the person picked, which may be Auto. */
  aliasChoice: string;
  /** The alias that choice means for this conversation, right now. */
  alias: string | null;
  spend: Spend | null;
  live: LiveReply | null;
  draft: string;
  /** Why the last thing didn't work, in words for the reader. */
  notice: string | null;
  /** The notice is about an expired sign-in, which a reload puts right. */
  signInNeeded: boolean;
  /** A conversation that moved on elsewhere, offered rather than opened because something's in the way here. */
  elsewhere: Session | null;
  dismissElsewhere: () => void;
  /** The newest finished message is a person's, with nothing answering it. */
  canRetry: boolean;
  setDraft: (draft: string) => void;
  setAlias: (alias: string) => void;
  send: () => Promise<void>;
  retry: () => Promise<void>;
  stop: () => Promise<void>;
  open: (sessionId: string) => Promise<void>;
  startNew: () => void;
  /** Connecting or removing a provider changes where an alias falls back to. */
  refreshAliases: () => Promise<void>;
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
  const [aliasChoice, setAliasChoice] = useState<string>(() => readAlias() ?? AUTO);
  const [spend, setSpend] = useState<Spend | null>(null);
  const [live, setLive] = useState<LiveReply | null>(null);
  const [draft, setDraftState] = useState(() => {
    const route = routeFor(window.location.pathname);
    return route.kind === "session" ? readDraft(route.id) : route.kind === "new" ? readDraft(NEW_DRAFT) : "";
  });
  const [failure, setFailure] = useState<{ message: string; signIn: boolean } | null>(null);
  const [elsewhere, setElsewhere] = useState<Session | null>(null);

  const unfollow = useRef<(() => void) | null>(null);
  const openedId = useRef<string | null>(null);
  /** The newest conversation as last seen, by the server's own clock, so a phone's clock can't confuse this. */
  const seenNewest = useRef<{ id: string; updatedAt: string } | null>(null);
  const typed = useRef(draft);
  typed.current = draft;

  const remember = useCallback((list: Session[]) => {
    setSessions(list);
    seenNewest.current = list[0] ? { id: list[0].id, updatedAt: list[0].updatedAt } : null;
  }, []);

  const setNotice = useCallback((message: string | null) => setFailure(message ? { message, signIn: false } : null), []);
  const fail = useCallback((err: unknown) => setFailure({ message: wordsFor(err), signIn: err instanceof ApiFailure && err.status === 401 }), []);

  const setDraft = useCallback((text: string) => {
    setDraftState(text);
    saveDraft(openedId.current ?? NEW_DRAFT, text);
  }, []);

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
        // Nothing's being followed now. Left set, it read as "still following" and stopped every later refresh.
        unfollow.current = null;
        setLive(null);
        if (message) {
          setMessages((current) => (current.some((m) => m.id === message.id) ? current : [...current, message]));
        }
        void api.sessions().then(remember, () => {});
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
          unfollow.current = null;
          setLive(null);
          void reload(reply.sessionId).catch(() => {});
        },
      });
      unfollow.current = () => {
        clearTimeout(paint);
        stop();
      };
    },
    [reload, remember, setNotice, stopFollowing],
  );

  const showNew = useCallback(() => {
    stopFollowing();
    openedId.current = null;
    setLive(null);
    setSession(null);
    setMessages([]);
    setNotice(null);
    setElsewhere(null);
    setDraftState(readDraft(NEW_DRAFT));
  }, [setNotice, stopFollowing]);

  const show = useCallback(
    async (sessionId: string) => {
      stopFollowing();
      setLive(null);
      setNotice(null);
      openedId.current = sessionId;
      setElsewhere(null);
      setDraftState(readDraft(sessionId));
      try {
        await reload(sessionId);
        const running = await api.activeReply(sessionId);
        if (running && openedId.current === sessionId) follow(running);
      } catch (err) {
        if (err instanceof ApiFailure && err.status === 404) {
          // An old link, or one from before it was deleted. Say so, rather than an empty screen.
          showNew();
          goTo(NEW_PATH, "replace");
          setNotice("That conversation isn't here any more.");
        } else {
          fail(err);
        }
      }
    },
    [fail, follow, reload, setNotice, showNew, stopFollowing],
  );

  const open = useCallback(
    async (sessionId: string) => {
      goTo(sessionPath(sessionId), "push");
      await show(sessionId);
    },
    [show],
  );

  /** What the address bar asks for. The bare address opens the newest conversation, as an app's icon should. */
  const showRoute = useCallback(
    async (list: Session[]) => {
      const route = routeFor(window.location.pathname);
      const id = route.kind === "session" ? route.id : route.kind === "home" ? list[0]?.id : undefined;
      if (id) {
        goTo(sessionPath(id), "replace");
        await show(id);
      } else {
        goTo(NEW_PATH, "replace");
        showNew();
      }
    },
    [show, showNew],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [list, available] = await Promise.all([api.sessions(), api.aliases()]);
        if (cancelled) return;
        remember(list);
        setAliases(available);
        // A choice that's no longer offered goes back to Auto.
        setAliasChoice((choice) => (choice === AUTO || available.some((a) => a.alias === choice) ? choice : AUTO));
        void api.spend().then(setSpend, () => {});
        await showRoute(list);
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

  // The back and forward buttons, and a swipe in an installed app.
  useEffect(() => {
    const onPop = () => void showRoute(sessions);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [sessions, showRoute]);

  /**
   * Catches up with what other devices did. `returned` is someone coming back to the app: a phone may
   * have frozen it, killing any connection without saying so. Otherwise it's the regular look.
   */
  const catchUp = useCallback(
    async (returned: boolean) => {
      // Mid-reply, on a screen in view, the stream is already the news.
      if (!returned && unfollow.current) return;
      const list = await api.sessions();
      const newest = list[0];
      const previous = seenNewest.current;
      const movedOn = Boolean(newest && newest.id !== openedId.current && (newest.id !== previous?.id || newest.updatedAt !== previous.updatedAt));
      remember(list);

      if (movedOn && newest) {
        // Coming back to something that moved on elsewhere: go there, unless that would interrupt
        // something. Back returns to where they were.
        if (returned && !typed.current.trim() && !unfollow.current) {
          goTo(sessionPath(newest.id), "push");
          await show(newest.id);
          return;
        }
        setElsewhere(newest);
      }

      const id = openedId.current;
      if (!id) return;
      await reload(id);
      const running = await api.activeReply(id);
      if (openedId.current !== id) return;
      if (running) {
        // Following again replays what's been said, so a connection that died in the background costs nothing.
        if (returned || !unfollow.current) follow(running);
      } else if (unfollow.current) {
        // It finished while this device wasn't listening. What was just loaded is the truth.
        stopFollowing();
        setLive(null);
      }
    },
    [follow, reload, remember, show, stopFollowing],
  );

  useEffect(() => {
    let last = 0;
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < RETURN_THROTTLE_MS) return;
      last = now;
      void catchUp(true).catch((err: unknown) => {
        // Offline is normal here, and the next look will do. An expired sign-in needs saying.
        if (err instanceof ApiFailure && err.status === 401) fail(err);
      });
    };
    // A frozen home-screen app doesn't always report coming back the same way, so listen for all of them.
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pageshow", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("online", onReturn);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void catchUp(false).catch(() => {});
    }, CHECK_MS);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("online", onReturn);
      clearInterval(timer);
    };
  }, [catchUp, fail]);

  const startReply = useCallback(
    async (sessionId: string, chosen: string) => {
      setNotice(null);
      follow(await api.startReply(sessionId, chosen));
    },
    [follow, setNotice],
  );

  const alias = useMemo(() => {
    const available = aliases.map((a) => a.alias);
    if (aliasChoice !== AUTO) return available.includes(aliasChoice) ? aliasChoice : null;
    // Auto decides once. A conversation under way keeps what it's been using.
    const used = [...messages].reverse().find((m) => m.role === "user" && m.alias)?.alias;
    const kept = used ? currentAlias(used) : null;
    if (kept && available.includes(kept)) return kept;
    return autoAlias(draft, available);
  }, [aliasChoice, aliases, draft, messages]);

  const send = useCallback(async () => {
    const typed = draft;
    const content = typed.trim();
    if (!content || !alias || live) return;
    // The box empties now, but what's saved stays until the server has it: a reload mid-send loses nothing.
    setDraftState("");
    setNotice(null);
    let sent = false;
    let draftKey = openedId.current ?? NEW_DRAFT;
    try {
      let current = session;
      if (!current) {
        current = await api.createSession(content.slice(0, TITLE_LENGTH));
        openedId.current = current.id;
        goTo(sessionPath(current.id), "replace");
        setSession(current);
        setMessages([]);
        // It has a home now, so its draft moves there.
        clearDraftIfUnchanged(NEW_DRAFT, typed);
        saveDraft(current.id, typed);
        draftKey = current.id;
      }
      const message = await api.send(current.id, content, alias);
      sent = true;
      clearDraftIfUnchanged(draftKey, typed);
      setMessages((list) => [...list, message]);
      await startReply(current.id, alias);
      remember(await api.sessions());
    } catch (err) {
      // A message that never reached the server goes back in the box. One that did is on screen, with Try again.
      if (!sent) setDraftState((now) => now || readDraft(draftKey) || typed);
      fail(err);
    }
  }, [alias, draft, fail, live, remember, session, setNotice, startReply]);

  const retry = useCallback(async () => {
    if (!session || !alias || live) return;
    try {
      await startReply(session.id, alias);
    } catch (err) {
      fail(err);
    }
  }, [alias, fail, live, session, startReply]);

  const stop = useCallback(async () => {
    if (!live) return;
    try {
      await api.cancelReply(live.reply);
    } catch (err) {
      fail(err);
    }
  }, [fail, live]);

  const startNew = useCallback(() => {
    goTo(NEW_PATH, "push");
    showNew();
  }, [showNew]);

  const setAlias = useCallback((next: string) => {
    setAliasChoice(next);
    saveAlias(next);
  }, []);

  const refreshAliases = useCallback(async () => {
    setAliases(await api.aliases().catch(() => aliases));
  }, [aliases]);

  const dismissElsewhere = useCallback(() => setElsewhere(null), []);

  const canRetry = !live && messages.filter((m) => m.status === "complete").at(-1)?.role === "user";

  const notice = failure?.message ?? null;
  const signInNeeded = failure?.signIn ?? false;
  const value = useMemo<ConversationState>(
    () => ({ status, sessions, session, messages, aliases, aliasChoice, alias, spend, live, draft, notice, signInNeeded, elsewhere, dismissElsewhere, canRetry, setDraft, setAlias, send, retry, stop, open, startNew, refreshAliases }),
    [status, sessions, session, messages, aliases, aliasChoice, alias, spend, live, draft, notice, signInNeeded, elsewhere, dismissElsewhere, canRetry, setDraft, setAlias, send, retry, stop, open, startNew, refreshAliases],
  );

  return <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>;
}
