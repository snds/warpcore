import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { staysHere, type AddedTool, type AliasInfo, type ChecklistItem, type LineNote, type Message, type QueuedMessage, type Partition, type Reply, type ReplyEvent, type Session, type Spend, type TaskRepo, type ToolCall, type UpdateSessionRequest, DEFAULT_TASK_ALIAS } from "@warpcore/contracts";
import type { AnswerQuestionRequest } from "@warpcore/contracts/question";
import { starterMessage, starterOf, type Starter } from "@warpcore/contracts/starters";
import { api, ApiFailure, EARLIER_PAGE, Offline, onApiTrouble, OPEN_PAGE } from "./api";
import { isOnline, onConnection, useOnline } from "./connection";
import { AUTO, autoAlias, currentAlias } from "./auto-alias";
import { holdReload, useReloadHold } from "../shell/can-reload";
import { clearDraftIfUnchanged, NEW_DRAFT, readDraft, saveDraft, takeAsk } from "./drafts";
import { followReply } from "./follow-reply";
import { chatsArrived } from "../offline/setting";
import { offline } from "./offline-store";
import { isUnread, readPositions, savePositions, seen, type ReadPositions } from "./read-position";
import { outgoing, type Quote } from "./reply-quote";
import { endOpen, stepEnded, stepStarted, type ReplyStep } from "./reply-steps";
import { currentRoute, forgetLastChat, goTo, isChatRoute, NEW_PATH, onRouteChange, sessionPath } from "./route";
import { tasksChanged } from "../tasks/tasks-state";

// A new key, because anything under the old one pinned an alias, and Auto is the default now.
const ALIAS_KEY = "warpcore.aliasChoice";
const TITLE_LENGTH = 60;
const NONE_ADDED: readonly AddedTool[] = [];
/** How often streamed text reaches the screen. Parsing markdown for every token would be wasted work. */
const PAINT_MS = 50;
/** How often an open window looks for what other devices have done. */
const CHECK_MS = 15_000;
/** While the server is still finding out who can answer. */
const LOOKING_MS = 1_000;
/** With a thread of its own at work, a project's chat is about to be told something. */
const CHECK_THREADS_MS = 4_000;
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
  /** What it has done and is doing, step by step (TH.9). */
  steps: ReplyStep[];
  /** Who it brought in, by the call that did, and how far each is. */
  crews: ToolCall[];
  /** A quiet stretch the server named, and since when (pi-desktop: every wait has a name). Words or a tool end it. */
  wait: { phase: ReplyWait; attempt: number | null; since: number } | null;
  /** What it wants to do in another app, until the person answers. */
  ask: ReplyAsk | null;
};

export type ReplyAsk = { toolCallId: string; app: string; action: string; sends: string };

export type ReplyWait = Extract<ReplyEvent, { type: "phase" }>["phase"];

export type ConversationState = {
  /** The chat this one stays on, whatever the address names: a thread beside its project's chat. Null: the address decides. */
  keptId: string | null;
  /** Where the reader was, kept while the room around the messages is drawn again. */
  reading: { session: string | undefined; top: number; pinned: boolean };
  status: "loading" | "ready" | "signed-out" | "failed";
  sessions: Session[];
  session: Session | null;
  messages: Message[];
  aliases: AliasInfo[];
  /** Whether this conversation, or the new one about to start, is for work. */
  partition: Partition;
  setPartition: (partition: Partition) => void;
  /** The project this conversation is in, or the one the new chat about to start will be filed in (composer chip). */
  projectId: string | null;
  /** Files the open conversation in a project (or none), or picks one for the new chat before its first message. */
  setProjectId: (projectId: string | null) => Promise<void>;
  /** The repo this chat works in, or the one the new chat about to start will. Null: it only talks. */
  repo: TaskRepo | null;
  /** Picks it, from the composer's repo chip. */
  setRepo: (repo: TaskRepo | null) => Promise<void>;
  /** The limit picked for this chat, or for the new one about to start: whose agent answers. Null: the first in order. */
  budgetId: string | null;
  setBudgetId: (budgetId: string | null) => Promise<void>;
  /** The expert picked for the new chat about to start. Null: nobody in particular. A chat that's begun has its own. */
  newExpert: string | null;
  setNewExpert: (expert: string | null) => void;
  /** Tools and skills this chat has besides its project's. A new chat keeps them until its first message makes it. */
  added: readonly AddedTool[];
  addTool: (tool: Pick<AddedTool, "kind" | "id" | "name">) => Promise<void>;
  takeOutTool: (tool: Pick<AddedTool, "kind" | "id">) => Promise<void>;
  /** Opens a new chat with these words in its box and this repo picked. Nothing is sent. */
  draftNew: (words: string, repo: TaskRepo | null) => void;
  /** The repo a new chat starts with until the person picks: its project's own. */
  offerRepo: (repo: TaskRepo | null) => void;
  /** An agent took this chat's newest message, so no reply is on its way here. */
  handedOver: boolean;
  /** Reads the open chat's messages again: an agent working for it has said something. */
  refreshMessages: () => void;
  /** Conversations with something this device hasn't shown yet. */
  unread: ReadonlySet<string>;
  /** TH.9: how far this chat had been read when it opened, if more came since: the "New" divider goes after it. */
  newAfter: number | null;
  /** What the person picked, which may be Auto. */
  aliasChoice: string;
  /** The alias that choice means for this conversation, right now. */
  alias: string | null;
  spend: Spend | null;
  /** Asks the server for today's spend again: after the caps change, and on coming back to the app. */
  refreshSpend: () => void;
  live: LiveReply | null;
  draft: string;
  /** Why the last thing didn't work, in words for the reader. */
  notice: string | null;
  /** The notice is about an expired sign-in, which a reload puts right. */
  signInNeeded: boolean;
  /**
   * The sign-in ran out after the app had loaded: this conversation's notice said so, or any other
   * request was answered 401 (Warpcore U-04). Every section needs it, so the shell says it once.
   */
  signInExpired: boolean;
  /** An answer from the server failed this copy's schema: with a newer build on offer, this copy is too old. */
  unreadable: boolean;
  /** Every model the server offers, whichever kind of chat is open: none means nothing can answer yet. */
  modelCount: number;
  /** None yet, but the app has just opened and is still finding out who's signed in. */
  findingModels: boolean;
  /** A conversation that moved on elsewhere, offered rather than opened because something's in the way here. */
  elsewhere: Session | null;
  /** The address names a chat the server doesn't have (deleted, or a bad link): its id, shown as "This chat isn't here." */
  missing: string | null;
  dismissElsewhere: () => void;
  /** Send was pressed while offline. It goes when the server's back, with whatever the box holds then. */
  waitingToSend: boolean;
  cancelWaiting: () => void;
  /** Takes the person's newest message and its reply back into the box, stopping the reply if it's running. */
  editLast: () => Promise<void>;
  /** The question the box's words will answer: one picked with Something else, or the open one once typing starts. */
  answering: Answering | null;
  /** Points the box at a question, or with null, back at the chat. */
  setAnswering: (to: Answering | null) => void;
  /** Answers a chat's question, this one's or a thread's. Whether it went. */
  answerQuestion: (sessionId: string, given: AnswerQuestionRequest) => Promise<boolean>;
  /** Answers given here to other chats' questions, by the question. */
  given: Record<string, { how: "chose" | "said"; words: string }>;
  /** An edit is on its way: a reply being written is stopping. */
  takingBack: boolean;
  /** Goes up each time something's put back in the box, so the box can take focus. */
  putBack: number;
  /** The newest finished message is a person's, with nothing answering it. */
  canRetry: boolean;
  /**
   * The newest message is a reply that was cut off or stopped with words in it: Continue carries on from
   * them, keeping that work, where Try again would write it all again (pi-desktop's single Continue).
   */
  canContinue: boolean;
  /** Whether there's more to read further back, and whether it's on its way. */
  earlier: "more" | "loading" | "none";
  loadEarlier: () => Promise<void>;
  setDraft: (draft: string) => void;
  /** Reply (TH.8): the quote over the composer, sent ahead of the next message. */
  replyTo: Quote | null;
  setReplyTo: (quote: Quote | null) => void;
  setAlias: (alias: string) => void;
  send: () => Promise<void>;
  /** A chip above the box: starts the chat with its words, and anything already typed. */
  start: (starter: Starter) => Promise<void>;
  /** Sends these words as the person's message, whatever is in the box: an ask form's answers, or a word about a line of code. `comments`: the notes it sends. Whether it went. */
  answer: (words: string, about?: LineNote, comments?: string[]) => Promise<boolean>;
  /** Opens a new chat and sends these words in it. Offline, or with no model to answer, they wait in its box. */
  askNew: (words: string) => void;
  /** pi-desktop's agent checklist: the plan this chat's model keeps, newest first from a reply in progress. */
  checklist: ChecklistItem[] | null;
  /** pi-desktop's follow-up queue: what was sent while a reply was written, in the order it runs. */
  queue: QueuedMessage[];
  /** Queues the box's words to send after this reply, or with `steer`, into it now. The box empties. */
  queueDraft: (how?: { steer?: boolean }) => Promise<void>;
  removeQueued: (id: string) => Promise<void>;
  /** Send now: first in line, and read by the reply at its next step (or sent at once if nothing's answering). */
  sendQueuedNow: (id: string) => Promise<void>;
  /** Answers the person's newest message again; with `resume`, continues the cut-off reply instead. */
  /** Again, or with another job group the person picked (`alias`), which the chat then keeps. */
  retry: (how?: { resume?: boolean; alias?: string; /** Goes on with this agent, this once. */ budgetId?: string }) => Promise<void>;
  /**
   * Stops the reply. Stopped before a word or a step arrived, the message comes back into the box to
   * change, as if it had never been sent (pi-desktop's smart Stop).
   */
  stop: () => Promise<void>;
  open: (sessionId: string) => Promise<void>;
  startNew: () => void;
  /** These two throw when they fail, because the list has the place to say so. */
  /**
   * Changes a chat. Archiving the open one opens a new chat in its place; with `stay`, without going there
   * (the list on its own screen stays where it is, Warpcore 17).
   */
  changeSession: (sessionId: string, change: UpdateSessionRequest, options?: { stay?: boolean }) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  /** Asks for the list of chats again (Check again, Warpcore U-06). It throws when that fails, so the list can say so. */
  refreshSessions: () => Promise<void>;
  /** Connecting or removing a provider changes where an alias falls back to. */
  refreshAliases: () => Promise<void>;
};

/** `sessionId` null: an agent at work in this chat asked, and it hears what's said here. */
export type Answering = { sessionId: string | null; callId: string; question: string };

const ConversationContext = createContext<ConversationState | null>(null);

export function useConversation() {
  const state = useContext(ConversationContext);
  if (!state) throw new Error("useConversation needs a ConversationProvider");
  return state;
}

/** The thread this is drawn in, when it is one beside its project's chat (`keptId`). */
export const useKeptChat = () => useContext(ConversationContext)?.keptId ?? null;

const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : err instanceof Offline ? "You're offline. Try again when you're back." : "That didn't go through. Check your connection and try again.");

/**
 * One conversation, kept above the layout: a rotation or a window resized across a breakpoint rebuilds
 * what's on screen, and neither should stop a reply or lose a draft.
 */
/** An update_checklist call's items, as the model wrote them; null when they don't read as a list. */
export function checklistFrom(args: string): ChecklistItem[] | null {
  try {
    const parsed = JSON.parse(args) as { items?: unknown };
    if (!Array.isArray(parsed.items)) return null;
    return parsed.items
      .filter((i): i is { text: string; done?: boolean } => typeof i === "object" && i !== null && typeof (i as { text?: unknown }).text === "string")
      .slice(0, 20)
      .map((i) => ({ text: i.text.trim().slice(0, 200), done: i.done === true }))
      .filter((i) => i.text);
  } catch {
    return null;
  }
}

/** A chat and its newest messages, from the server, asked for together: one after the other costs a slow link a round trip. */
async function readConversation(sessionId: string): Promise<[Session, Message[]]> {
  const newest = api.newestMessages(sessionId);
  // The chat's own answer comes first: one that's gone says so, whatever went wrong with its messages.
  newest.catch(() => {});
  const session = await api.session(sessionId);
  const list = await newest;
  // One written between the two answers is counted but not here: read again, so nothing said goes missing.
  return [session, (list.at(-1)?.seq ?? 0) < session.lastSeq ? await api.messages(session) : list];
}

/** What every chat on screen shares: the list of them, who can answer, what has been read, and today's cost. */
function useShared() {
  const [status, setStatus] = useState<ConversationState["status"]>("loading");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [aliases, setAliases] = useState<AliasInfo[]>([]);
  /** The server is still finding out who can answer. */
  const [looking, setLooking] = useState(false);
  const [positions, setPositions] = useState<ReadPositions | null>(readPositions);
  const [aliasChoice, setAliasChoice] = useState<string>(() => readAlias() ?? AUTO);
  const [spend, setSpend] = useState<Spend | null>(null);
  const [given, setGiven] = useState<ConversationState["given"]>({});
  const [expired, setExpired] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  /** The list of chats has arrived. Until then there's nothing to open, and the start shows the address itself. */
  const loaded = useRef(false);
  /** The newest conversation as last seen, by the server's own clock, so a phone's clock can't confuse this. */
  const seenNewest = useRef<{ id: string; updatedAt: string } | null>(null);

  // Any request answered 401 once the app is open: the sign-in ran out (U-04). Before that, the start
  // itself says so, as the signed-out screen. A reply this copy can't read is said as it happens.
  useEffect(
    () =>
      onApiTrouble((trouble) => {
        if (trouble === "unreadable") setUnreadable(true);
        else if (loaded.current) setExpired(true);
      }),
    [],
  );

  const remember = useCallback((list: Session[], fromServer = true) => {
    if (fromServer) {
      void offline.keepSessions(list);
      chatsArrived(list);
    }
    setSessions(list);
    setPositions((current) => seen(list, current));
    seenNewest.current = list[0] ? { id: list[0].id, updatedAt: list[0].updatedAt } : null;
  }, []);

  useEffect(() => {
    if (positions) savePositions(positions);
  }, [positions]);

  const refreshSpend = useCallback(() => {
    // Quiet when it fails: offline is normal, and the last figure stands until the next look.
    void api.spend().then(setSpend, () => {});
  }, []);

  const refreshAliases = useCallback(async () => {
    const now = await api.aliases().catch(() => null);
    if (!now) return;
    setAliases(now.aliases);
    setLooking(now.looking ?? false);
    if (!now.looking) void offline.keepAliases(now.aliases);
  }, []);
  // Asked again until it has finished looking: the app often opens before each agent has said it's signed in.
  useEffect(() => {
    if (!looking) return;
    const timer = setInterval(() => void refreshAliases(), LOOKING_MS);
    return () => clearInterval(timer);
  }, [looking, refreshAliases]);

  return { status, setStatus, sessions, setSessions, aliases, setAliases, looking, setLooking, positions, setPositions, aliasChoice, setAliasChoice, spend, setSpend, given, setGiven, expired, unreadable, loaded, seenNewest, remember, refreshSpend, refreshAliases };
}
type Shared = ReturnType<typeof useShared>;
const SharedContext = createContext<Shared | null>(null);

export function ConversationProvider({ children }: { children: ReactNode }) {
  const shared = useShared();
  const value = useChat(shared, null);
  return (
    <SharedContext.Provider value={shared}>
      <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>
    </SharedContext.Provider>
  );
}

/**
 * A second chat on screen: one of a project's threads, beside the project's own chat. What it shares with the app
 * comes from the provider above. It never follows the address; `id` is the chat it keeps, so give it that as its key.
 */
export function ThreadProvider({ id, children }: { id: string; children: ReactNode }) {
  const shared = useContext(SharedContext);
  const app = useConversation();
  if (!shared) throw new Error("ThreadProvider needs a ConversationProvider");
  const value = useChat(shared, { id, app });
  return <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>;
}

/** One chat. `kept`: the one it stays on, and the app's own around it. Without it, the chat the address names. */
function useChat(shared: Shared, kept: { id: string; app: ConversationState } | null): ConversationState {
  const { status, setStatus, sessions, setSessions, aliases, setAliases, looking, setLooking, positions, setPositions, aliasChoice, setAliasChoice, spend, setSpend, given, setGiven, expired, unreadable, loaded, seenNewest, remember, refreshSpend, refreshAliases } = shared;
  const keptId = kept?.id ?? null;
  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newPartition, setNewPartition] = useState<Partition>("personal");
  // The project a new chat is filed in once its first message creates it.
  const [newProjectId, setNewProjectId] = useState<string | null>(null);
  // The repo a new chat works in: what the person picked, which may be none, or what its project offers.
  const [pickedRepo, setPickedRepo] = useState<TaskRepo | null | undefined>(undefined);
  const [pickedBudget, setPickedBudget] = useState<string | null>(null);
  const [newExpert, setNewExpert] = useState<string | null>(null);
  const [newAdded, setNewAdded] = useState<readonly AddedTool[]>([]);
  const [offeredRepo, setOfferedRepo] = useState<TaskRepo | null>(null);
  const [handedTo, setHandedTo] = useState<string | null>(null);
  const [newMark, setNewMark] = useState<{ id: string; seq: number } | null>(null);
  const positionsNow = useRef(positions);
  positionsNow.current = positions;
  const newMarkedFor = useRef<string | null>(null);
  const [live, setLive] = useState<LiveReply | null>(null);
  const [draft, setDraftState] = useState(() => {
    if (keptId) return readDraft(keptId);
    const route = currentRoute();
    return route.kind === "session" ? readDraft(route.id) : route.kind === "new" ? readDraft(NEW_DRAFT) : "";
  });
  // G9: another app's Ask puts its question, quoted, in the new chat's box, and files the chat in the project it names.
  useEffect(() => {
    const search = keptId ? null : takeAsk();
    if (!search) return;
    void import("./ask-link")
      .then(async (m) => {
        const link = m.askLink(search);
        if (!link) return;
        // A draft is written in the workspace's repo. Known first, so the request can't be sent before it's there.
        const at = link.make && (await m.workspaceRepo().catch(() => null));
        const asked = link.make ? [m.draftWords(link.make, at !== null), link.draft].filter(Boolean).join("\n\n") : link.draft;
        // Words the person typed and hasn't sent stay, with the ask after them. The same ask twice is there once.
        const kept = readDraft(NEW_DRAFT);
        const typed = kept.trim();
        const words = typed.endsWith(asked.trim()) ? kept : [typed, asked].filter(Boolean).join("\n\n");
        saveDraft(NEW_DRAFT, words);
        if (currentRoute().kind === "new") {
          setDraftState(words);
          if (at) setPickedRepo(at);
        }
        const id = link.project ? await m.askedProjectId(link.project) : null;
        if (id) setNewProjectId(id);
      })
      .catch(() => {});
  }, [keptId]);
  const [failure, setFailure] = useState<{ message: string; signIn: boolean } | null>(null);
  const [elsewhere, setElsewhere] = useState<Session | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [waitingToSend, setWaitingToSend] = useState(false);
  const [takingBack, setTakingBack] = useState(false);
  /** Seen to the start, for the open conversation. Reset whenever another opens. */
  const [reachedStart, setReachedStart] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [putBack, setPutBack] = useState(0);

  const unfollow = useRef<(() => void) | null>(null);
  const openedId = useRef<string | null>(keptId);
  /**
   * Chats archived from the list on its own screen while they were open (Warpcore 17). The history entry
   * behind `/chats` still points at one; Back to it opens a new chat in its place, not the archived one.
   */
  const leftBehind = useRef(new Set<string>());
  /** Where the reader was in this chat, for when the room around its messages is drawn again. */
  const [reading] = useState<ConversationState["reading"]>(() => ({ session: undefined, top: 0, pinned: true }));
  const typed = useRef(draft);
  typed.current = draft;

  // What a reload would cost here (shell/can-reload.ts). A reply picks up again after one, but text
  // arriving is no moment to pull the page away. A draft is saved as it's typed, so it only holds
  // when that didn't work: a private window can refuse storage.
  useReloadHold("a reply is being written", live !== null);
  useReloadHold("a message is waiting to send", waitingToSend);
  useEffect(() => holdReload(() => (typed.current && readDraft(openedId.current ?? NEW_DRAFT) !== typed.current ? "a draft isn't saved" : null)), []);

  const setNotice = useCallback((message: string | null) => setFailure(message ? { message, signIn: false } : null), []);
  const fail = useCallback((err: unknown) => {
    const signIn = err instanceof ApiFailure && err.status === 401;
    // Whoever signs in next on this device shouldn't find these.
    if (signIn) void offline.forgetAll();
    setFailure({ message: wordsFor(err), signIn });
  }, []);

  const setDraft = useCallback((text: string) => {
    setDraftState(text);
    saveDraft(openedId.current ?? NEW_DRAFT, text);
  }, []);
  // A quote belongs to the chat it was taken in: another chat starts with none.
  const [reply, setReply] = useState<{ chat: string | null; quote: Quote } | null>(null);
  const replyTo = reply && reply.chat === (session?.id ?? null) ? reply.quote : null;
  const setReplyTo = useCallback((quote: Quote | null) => setReply(quote ? { chat: openedId.current, quote } : null), []);

  const stopFollowing = useCallback(() => {
    unfollow.current?.();
    unfollow.current = null;
  }, []);

  const [queue, setQueue] = useState<QueuedMessage[]>([]);
  // The plan as the model last wrote it: from the chat, then from each update_checklist call as it happens.
  const [liveChecklist, setLiveChecklist] = useState<{ chat: string; items: ChecklistItem[] | null } | null>(null);
  /** The reply the queue started as the followed one ended: followed once that one's `done` arrives. */
  const handedOn = useRef<{ reply: Reply; message: Message } | null>(null);

  /** The chat the app opened at, asked for beside the lists rather than after them. The first reload of it uses this up. */
  const ahead = useRef<{ id: string; read: ReturnType<typeof readConversation> } | null>(null);

  const reload = useCallback(async (sessionId: string) => {
    const early = ahead.current;
    ahead.current = null;
    let fresh: Session;
    let list: Message[];
    try {
      [fresh, list] = await (early?.id === sessionId ? early.read : readConversation(sessionId));
      void offline.keepConversation(fresh, list);
    } catch (err) {
      // With no connection, what this device kept will do for reading.
      const kept = err instanceof Offline ? await offline.conversation(sessionId) : undefined;
      if (!kept) throw err;
      fresh = kept.session;
      // As many as a chat opens with. Scrolling up reads the rest, as it does online.
      list = kept.messages.slice(-OPEN_PAGE);
    }
    if (openedId.current !== sessionId) return;
    setSession(fresh);
    // Anything read further back stays: a refresh only brings the newest page.
    setMessages((current) => {
      const from = list[0]?.seq;
      if (from === undefined) return list;
      const older = current.filter((m) => m.sessionId === sessionId && m.seq < from);
      return older.length ? [...older, ...list] : list;
    });
    // The queue is a nicety on top: a failure leaves the last one known.
    api.queue(sessionId).then(
      (items) => openedId.current === sessionId && setQueue(items),
      () => {},
    );
  }, []);

  const loadEarlier = useCallback(async () => {
    const id = openedId.current;
    const oldest = messages[0];
    if (!id || !oldest || oldest.sessionId !== id || loadingEarlier || reachedStart) return;
    if (oldest.seq <= 1) {
      setReachedStart(true);
      return;
    }
    setLoadingEarlier(true);
    try {
      const page = await api.earlierMessages(id, oldest.seq).catch(async (err: unknown) => {
        const kept = err instanceof Offline ? await offline.conversation(id) : undefined;
        const before = kept?.messages.filter((m) => m.seq < oldest.seq) ?? [];
        // Running out here only means the start when the whole chat is here.
        if (before.length === 0 && !kept?.whole) throw err;
        return before.slice(-EARLIER_PAGE);
      });
      if (openedId.current !== id) return;
      if (page.length < EARLIER_PAGE) setReachedStart(true);
      setMessages((current) => {
        const known = new Set(current.map((m) => m.id));
        return [...page.filter((m) => !known.has(m.id)), ...current];
      });
    } catch {
      // Offline, or it failed: scrolling up again will ask again.
    } finally {
      setLoadingEarlier(false);
    }
  }, [loadingEarlier, messages, reachedStart]);

  const followNow = useRef<(reply: Reply) => void>(() => {});
  const follow = useCallback(
    (reply: Reply) => {
      stopFollowing();
      setLive({ reply, text: "", route: null, steps: [], crews: [], wait: null, ask: null });
      let pending = "";
      let paint: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        paint = undefined;
        const text = pending;
        pending = "";
        if (text) setLive((current) => (current?.reply.id === reply.id ? { ...current, text: current.text + text, steps: endOpen(current.steps, Date.now()), wait: null } : current));
      };
      const finish = (message: Message | null) => {
        clearTimeout(paint);
        // Nothing's being followed now. Left set, it read as "still following" and stopped every later refresh.
        unfollow.current = null;
        setLive(null);
        if (message) {
          setMessages((current) => (current.some((m) => m.id === message.id) ? current : [...current, message]));
        }
        // The queue's next message went as this reply ended: it's in the chat, and its reply is followed now.
        const next = handedOn.current;
        handedOn.current = null;
        if (next && openedId.current === next.reply.sessionId) {
          setMessages((current) => (current.some((m) => m.id === next.message.id) ? current : [...current, next.message]));
          followNow.current(next.reply);
        }
        void api.sessions().then(remember, () => {});
      };

      // What each tool call sends, for the ones that ask first.
      const calls = new Map<string, string>();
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
            case "queue":
              setQueue(event.items);
              if (event.steered) {
                const said = event.steered;
                setMessages((current) => (current.some((m) => m.id === said.id) ? current : [...current, said]));
              }
              if (event.next) handedOn.current = event.next;
              break;
            case "phase":
              setLive((current) => (current?.reply.id === reply.id ? { ...current, wait: { phase: event.phase, attempt: event.attempt ?? null, since: Date.now() } } : current));
              break;
            case "tool_call":
              calls.set(event.call.id, event.call.arguments);
              // Words said before the call are drawn before it: drawn after, they'd end the step it starts.
              clearTimeout(paint);
              flush();
              if (event.call.name === "update_checklist") {
                const items = checklistFrom(event.call.arguments);
                if (items) setLiveChecklist({ chat: reply.sessionId, items: items.length ? items : null });
              }
              setLive((current) => (current?.reply.id === reply.id ? { ...current, steps: stepStarted(current.steps, event.call, Date.now()), crews: event.call.name === "bring_in" ? [...current.crews.filter((it) => it.id !== event.call.id), event.call] : current.crews, wait: null } : current));
              break;
            case "integrations":
              setSession((current) => (current?.id === reply.sessionId ? { ...current, integrations: event.items } : current));
              break;
            case "added":
              setSession((current) => (current?.id === reply.sessionId ? { ...current, added: event.items } : current));
              break;
            case "ask": {
              const { toolCallId, app, action } = event;
              setLive((current) => (current?.reply.id === reply.id ? { ...current, ask: { toolCallId, app, action, sends: calls.get(toolCallId) ?? "" } } : current));
              break;
            }
            case "ask_answered":
              setLive((current) => (current?.reply.id === reply.id && current.ask?.toolCallId === event.toolCallId ? { ...current, ask: null } : current));
              break;
            case "tool_result":
              setLive((current) => (current?.reply.id === reply.id ? { ...current, steps: stepEnded(current.steps, event.toolCallId, Date.now()) } : current));
              // The model started a task (or tried to): the chat's task list looks again now.
              tasksChanged(reply.sessionId);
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
    [reload, remember, setNotice, setSpend, stopFollowing],
  );
  followNow.current = follow;

  const showNew = useCallback(() => {
    stopFollowing();
    openedId.current = null;
    setLive(null);
    setSession(null);
    setMessages([]);
    setNotice(null);
    setElsewhere(null);
    setMissing(null);
    setWaitingToSend(false);
    setQueue([]);
    setPickedRepo(undefined);
    setPickedBudget(null);
    setNewExpert(null);
    setNewAdded([]);
    setDraftState(readDraft(NEW_DRAFT));
  }, [setNotice, stopFollowing]);

  const show = useCallback(
    async (sessionId: string) => {
      stopFollowing();
      setLive(null);
      setNotice(null);
      openedId.current = sessionId;
      setElsewhere(null);
      setMissing(null);
      setWaitingToSend(false);
      setQueue([]);
      setReachedStart(false);
      setDraftState(readDraft(sessionId));
      try {
        await reload(sessionId);
        const running = await api.activeReply(sessionId);
        if (running && openedId.current === sessionId) follow(running);
      } catch (err) {
        // Shown from what's kept. The mark says offline, and coming back looks for a reply then.
        if (err instanceof Offline) return;
        if (err instanceof ApiFailure && err.status === 404) {
          void offline.forgetConversation(sessionId);
          // An old link, or one from before it was deleted. The address stays, and the chat says so (U-07).
          if (openedId.current !== sessionId) return;
          openedId.current = null;
          setSession(null);
          setMessages([]);
          setMissing(sessionId);
        } else {
          fail(err);
        }
      }
    },
    [fail, follow, reload, setNotice, showNew, stopFollowing],
  );

  const open = useCallback(
    async (sessionId: string) => {
      // Shown first, so the address it then writes is one this already answers.
      const shown = show(sessionId);
      goTo(sessionPath(sessionId), "push");
      await shown;
    },
    [show],
  );

  /**
   * What the address asks for. The bare address is Home, whose box starts a new chat. Anywhere that isn't a chat (Docs, Tasks, Search,
   * Spend, Settings), nothing is open, so nothing is being followed or answered there either. The
   * chat list as its own screen leaves what's open alone. What's already showing isn't loaded again:
   * this hears the addresses the chat writes for itself too.
   */
  const showRoute = useCallback(
    async () => {
      const route = currentRoute();
      if (route.kind === "chats") return;
      if (!isChatRoute(route)) {
        if (openedId.current !== null) showNew();
        return;
      }
      if (route.kind === "session" && leftBehind.current.has(route.id) && openedId.current !== route.id) {
        if (openedId.current !== null) showNew();
        goTo(NEW_PATH, "replace");
        return;
      }
      // Home is where the app opens (Warpcore canvas 5): its box starts a new chat, as /new does.
      const id = route.kind === "session" ? route.id : undefined;
      if (id) {
        if (openedId.current !== id) await show(id);
      } else if (openedId.current !== null) showNew();
      // Already on a new chat (from Search or Home, say), arriving at /new: what was handed to it waits in its
      // draft (Search's Ask, the command menu's Ask), so read it again. Before, the box kept its old words.
      else if (route.kind === "new") setDraftState(readDraft(NEW_DRAFT));
    },
    [show, showNew],
  );

  useEffect(() => {
    if (keptId) {
      void show(keptId);
      return stopFollowing;
    }
    let cancelled = false;
    // On a slow link, waiting for the lists first cost a chat's opening a whole round trip.
    const opening = currentRoute();
    if (opening.kind === "session") {
      const read = readConversation(opening.id);
      // Whoever reloads it hears of a failure. Nobody does when the app couldn't start, or went elsewhere first.
      read.catch(() => {});
      ahead.current = { id: opening.id, read };
    }
    void (async () => {
      try {
        let list: Session[];
        let available: AliasInfo[];
        let fromServer = true;
        let stillLooking = false;
        try {
          const [sessionsNow, models] = await Promise.all([api.sessions(), api.aliases()]);
          list = sessionsNow;
          available = models.aliases;
          stillLooking = models.looking ?? false;
          setLooking(stillLooking);
          if (!stillLooking) void offline.keepAliases(available);
        } catch (err) {
          // Opened with no connection: the list as it was last seen, to read until it's back.
          const kept = err instanceof Offline ? await offline.sessions() : undefined;
          if (!kept) throw err;
          list = kept;
          available = (await offline.aliases()) ?? [];
          fromServer = false;
        }
        if (cancelled) return;
        remember(list, fromServer);
        setAliases(available);
        // A choice that's no longer offered goes back to Auto.
        if (!stillLooking) setAliasChoice((choice) => (choice === AUTO || available.some((a) => a.alias === choice) ? choice : AUTO));
        void api.spend().then(setSpend, () => {});
        loaded.current = true;
        await showRoute();
        // Unused when the app went elsewhere while starting: opening the chat later reads it again.
        ahead.current = null;
        if (!cancelled) setStatus("ready");
      } catch (err) {
        if (err instanceof ApiFailure && err.status === 401) void offline.forgetAll();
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

  // The back and forward buttons, a swipe in an installed app, and every place the app itself goes to.
  // Heard through a ref, and subscribed to once: a screen that goes somewhere as it appears does so before
  // this would have subscribed again, and that change of address would go unheard.
  const onRoute = useRef(() => {});
  onRoute.current = () => {
    if (!keptId && loaded.current) void showRoute();
  };
  useEffect(() => onRouteChange(() => onRoute.current()), []);

  /** The list of chats again, and whether one that moved on elsewhere was gone to. */
  const lookAround = useCallback(
    async (returned: boolean): Promise<boolean> => {
      const list = await api.sessions();
      const newest = list[0];
      const previous = seenNewest.current;
      // Later, not just different: archiving or deleting the newest leaves an older one on top, which is no news.
      const movedOn = Boolean(newest && newest.id !== openedId.current && (!previous || newest.updatedAt > previous.updatedAt));
      remember(list);

      // News from elsewhere belongs to Conversations. It doesn't pull anyone out of another place, or away from a thread being read.
      const at = currentRoute();
      if (!movedOn || !newest || !isChatRoute(at) || (at.kind === "session" && at.thread) || (at.kind === "home" && at.review)) return false;
      // Coming back to something that moved on elsewhere: go there, unless that would interrupt
      // something. Back returns to where they were.
      if (returned && !typed.current.trim() && !unfollow.current) {
        const shown = show(newest.id);
        goTo(sessionPath(newest.id), "push");
        await shown;
        return true;
      }
      setElsewhere(newest);
      return false;
    },
    [remember, seenNewest, show],
  );

  /**
   * Catches up with what other devices did. `returned` is someone coming back to the app: a phone may
   * have frozen it, killing any connection without saying so. Otherwise it's the regular look.
   */
  const catchUp = useCallback(
    async (returned: boolean) => {
      // Mid-reply, on a screen in view, the stream is already the news.
      if (!returned && unfollow.current) return;
      // The chat the address names keeps the list for them both.
      if (!keptId && (await lookAround(returned))) return;

      const id = openedId.current;
      if (!id) return;
      try {
        await reload(id);
      } catch (err) {
        if (!(err instanceof ApiFailure && err.status === 404) || openedId.current !== id) throw err;
        // Deleted on another device.
        if (keptId) {
          openedId.current = null;
          setSession(null);
          setMessages([]);
          setMissing(keptId);
          return;
        }
        showNew();
        goTo(NEW_PATH, "replace");
        setNotice("That conversation isn't here any more.");
        return;
      }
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
    [follow, keptId, lookAround, reload, setNotice, showNew, stopFollowing],
  );

  // Threads, or other projects, will bring this chat something.
  const threadsAtWork = sessions.some((it) => (it.id === session?.id ? Boolean(it.waitingFor?.length) : session?.kind === "project_chat" && it.projectId === session.projectId && it.ask === "working"));
  useEffect(() => {
    let last = 0;
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < RETURN_THROTTLE_MS) return;
      last = now;
      // The chat the address names asks for what they share.
      if (!keptId) {
        refreshSpend();
        // Someone may have signed in, or out, since.
        void refreshAliases();
      }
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
    // The server answering again counts as coming back: what was missed is fetched, and a reply followed.
    const offConnection = onConnection((up) => {
      if (up) {
        last = 0;
        onReturn();
      }
    });
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void catchUp(false).catch(() => {});
    }, threadsAtWork ? CHECK_THREADS_MS : CHECK_MS);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("online", onReturn);
      offConnection();
      clearInterval(timer);
    };
  }, [catchUp, fail, keptId, refreshAliases, refreshSpend, threadsAtWork]);

  const startReply = useCallback(
    async (sessionId: string, chosen: string, resume = false, budgetId?: string) => {
      setNotice(null);
      const reply = await api.startReply(sessionId, chosen, resume, budgetId);
      if (reply) follow(reply);
      else tasksChanged(sessionId);
      setHandedTo(reply ? null : sessionId);
    },
    [follow, setNotice],
  );

  const partition = session?.partition ?? newPartition;

  // What's on screen has been read, if the screen is being looked at. Coming back looks again, in `catchUp`.
  const openId = session?.id ?? null;
  useEffect(() => {
    if (!openId) newMarkedFor.current = null;
    if (!openId || document.visibilityState !== "visible") return;
    const lastSeq = sessions.find((s) => s.id === openId)?.lastSeq ?? 0;
    // Once a chat, as it opens: where reading stopped, if more came since. A chat never read here has no divider.
    if (newMarkedFor.current !== openId && lastSeq > 0) {
      newMarkedFor.current = openId;
      const read = positionsNow.current?.[openId] ?? 0;
      setNewMark(read > 0 && read < lastSeq ? { id: openId, seq: read } : null);
    }
    setPositions((current) => (current && (current[openId] ?? 0) >= lastSeq ? current : { ...current, [openId]: lastSeq }));
  }, [openId, sessions, setPositions]);

  const newAfter = newMark && newMark.id === openId ? newMark.seq : null;
  const unread = useMemo(() => new Set(positions ? sessions.filter((s) => isUnread(s, positions)).map((s) => s.id) : []), [positions, sessions]);

  // A work conversation can't reach a cloud account, so an alias with nothing on this computer isn't on offer.
  const offered = useMemo(() => (partition === "work" ? aliases.filter(staysHere) : aliases), [aliases, partition]);

  // Strongest, chosen earlier, isn't available in a work conversation, which goes by Auto instead.
  const shownChoice = aliasChoice === AUTO || offered.some((a) => a.alias === aliasChoice) || aliases.length === 0 ? aliasChoice : AUTO;

  const repo = session ? (session.repo ?? null) : partition === "work" ? null : pickedRepo !== undefined ? pickedRepo : offeredRepo;

  const alias = useMemo(() => {
    const available = offered.map((a) => a.alias);
    if (shownChoice !== AUTO) return shownChoice;
    if (repo && available.includes(DEFAULT_TASK_ALIAS)) return DEFAULT_TASK_ALIAS;
    // Auto decides once. A conversation under way keeps what it's been using.
    const used = [...messages].reverse().find((m) => m.role === "user" && m.alias)?.alias;
    const kept = used ? currentAlias(used) : null;
    if (kept && available.includes(kept)) return kept;
    return autoAlias(draft, available);
  }, [draft, messages, offered, repo, shownChoice]);

  const sendWords = useCallback(async (typed: string, fromBox: boolean, about?: LineNote, comments?: string[]): Promise<boolean> => {
    const { content, replyTo: link } = outgoing(fromBox ? replyTo : null, typed.trim());
    if (!typed.trim() || !alias || live) return false;
    // Its chat hasn't arrived, and these words are for no other.
    if (keptId && !session) return false;
    // Nothing would arrive. The words stay in the box, where they can still be changed, until it would.
    if (!isOnline()) {
      if (fromBox) setWaitingToSend(true);
      else setNotice("You're offline. Send the form again once you're back.");
      return false;
    }
    setWaitingToSend(false);
    // The box empties now, but what's saved stays until the server has it: a reload mid-send loses nothing.
    if (fromBox) setDraftState("");
    setReply(null);
    setNewMark(null);
    setNotice(null);
    let sent = false;
    let draftKey = openedId.current ?? NEW_DRAFT;
    try {
      let current = session;
      if (!current) {
        // A chip's words don't name a chat: it gets its name once the person has said what it's about. Work in a repo is named by the server.
        current = await api.createSession(starterOf(content) || repo ? undefined : content.slice(0, TITLE_LENGTH), partition, repo);
        setPickedRepo(undefined);
        // Picked on the composer's project chip before the first message.
        if (newProjectId) {
          current = await api.updateSession(current.id, { projectId: newProjectId }).catch(() => current!);
          setNewProjectId(null);
        }
        if (pickedBudget || newExpert) {
          // Before anything is sent: another agent, or nobody in particular, mustn't answer in its place.
          current = await api.updateSession(current.id, { ...(pickedBudget && { budgetId: pickedBudget }), ...(newExpert && { expert: newExpert }) });
          setPickedBudget(null);
          setNewExpert(null);
        }
        // One change can't undo another, so they go one at a time.
        for (const { kind, id, name } of newAdded) current = await api.updateSession(current.id, { add: { kind, id, name } });
        setNewAdded([]);
        openedId.current = current.id;
        goTo(sessionPath(current.id), "replace");
        setSession(current);
        setMessages([]);
        // It has a home now, so its draft moves there.
        if (fromBox) {
          clearDraftIfUnchanged(NEW_DRAFT, typed);
          saveDraft(current.id, typed);
        }
        draftKey = current.id;
      }
      const message = await api.send(current.id, content, alias, link, about, comments);
      sent = true;
      if (fromBox) clearDraftIfUnchanged(draftKey, typed);
      setMessages((list) => [...list, message]);
      await startReply(current.id, alias);
      remember(await api.sessions());
    } catch (err) {
      // A message that never reached the server goes back in the box. One that did is on screen, with Try again.
      if (!sent && fromBox) setDraftState((now) => now || readDraft(draftKey) || typed);
      // Lost on the way: it waits for the connection instead of failing.
      if (!sent && fromBox && err instanceof Offline) setWaitingToSend(true);
      else fail(err);
    }
    return sent;
  }, [alias, fail, keptId, live, newAdded, newExpert, newProjectId, partition, pickedBudget, remember, replyTo, repo, session, setNotice, startReply]);
  // One question, answered from wherever it shows (coordination canvas): this chat's own, or a thread's.
  const [picked, setPicked] = useState<(Answering & { chat: string | null }) | null>(null);
  const [passedOver, setPassedOver] = useState<string | null>(null);
  const openQuestion = useMemo((): Answering | null => {
    const newest = messages.at(-1);
    if (live || newest?.role !== "assistant") return null;
    const of = (it: Session | undefined) => (it?.question ? { sessionId: it.id, callId: it.question.callId, question: it.question.question } : null);
    const own = of(sessions.find((it) => it.id === newest.sessionId));
    if (own && newest.toolCalls?.some((call) => call.id === own.callId)) return own;
    const asking = (newest.threads ?? []).flatMap((link) => (link.way === "from" ? (of(sessions.find((it) => it.id === link.id)) ?? []) : []));
    return asking.length === 1 ? asking[0]! : null;
  }, [live, messages, sessions]);
  const answering = useMemo(() => {
    const still = picked && picked.chat === openId && (picked.sessionId === null || sessions.find((it) => it.id === picked.sessionId)?.question?.callId === picked.callId);
    if (still) return picked;
    return openQuestion && draft.trim() && !replyTo && passedOver !== openQuestion.callId ? openQuestion : null;
  }, [draft, openId, openQuestion, passedOver, picked, replyTo, sessions]);
  const setAnswering = useCallback(
    (to: Answering | null) => {
      setPicked(to && { ...to, chat: openedId.current });
      setPassedOver(to ? null : (openQuestion?.callId ?? null));
      if (to) setPutBack((n) => n + 1);
    },
    [openQuestion],
  );
  const answerQuestion = useCallback(
    async (sessionId: string, given: AnswerQuestionRequest): Promise<boolean> => {
      setNotice(null);
      try {
        const { message, reply, work } = await api.answerQuestion(sessionId, given);
        setPicked(null);
        setGiven((all) => ({ ...all, [given.callId]: { how: message.answered?.how ?? "said", words: message.content } }));
        if (openedId.current === sessionId) {
          setMessages((list) => (list.some((it) => it.id === message.id) ? list : [...list, message]));
          if (reply) follow(reply);
          else if (work) tasksChanged(sessionId);
          setHandedTo(work ? sessionId : null);
        }
        return true;
      } catch (err) {
        fail(err);
        // Answered elsewhere first: what was said there is brought in.
        if (err instanceof ApiFailure && err.status === 409 && openedId.current === sessionId) await reload(sessionId).catch(() => {});
        return false;
      } finally {
        void api.sessions().then(remember, () => {});
      }
    },
    [fail, follow, reload, remember, setGiven, setNotice],
  );
  /** The box's words, to the question it's answering. False: there's none, and they're a message. */
  const sayAnswer = useCallback(async (): Promise<boolean> => {
    const words = draft.trim();
    if (!answering?.sessionId || !words || !isOnline()) return false;
    setWaitingToSend(false);
    setDraftState("");
    // The saved words stay until they've gone, and come back if they don't.
    if (await answerQuestion(answering.sessionId, { callId: answering.callId, words })) clearDraftIfUnchanged(openedId.current ?? NEW_DRAFT, draft);
    else setDraftState((now) => now || draft);
    return true;
  }, [answerQuestion, answering, draft, setDraft]);
  const send = useCallback(async () => {
    if (await sayAnswer()) return;
    if (await sendWords(draft, true)) setPicked(null);
  }, [draft, sayAnswer, sendWords]);
  const starting = useRef(false);
  const start = useCallback(
    async (starter: Starter) => {
      if (starting.current) return;
      starting.current = true;
      // Through the box, so a failed send or a dropped connection leaves the words there, as for any message.
      const words = starterMessage(starter, starterOf(draft)?.typed ?? draft);
      setDraft(words);
      try {
        await sendWords(words, true);
      } finally {
        starting.current = false;
      }
    },
    [draft, sendWords, setDraft],
  );
  // An ask form's answers: the box keeps whatever the person was typing.
  const answer = useCallback((words: string, about?: LineNote, comments?: string[]) => sendWords(words, false, about, comments), [sendWords]);

  // Back online with a send waiting: send it, as it reads now.
  const sendNow = useRef(send);
  sendNow.current = send;
  const waitingNow = useRef(waitingToSend);
  waitingNow.current = waitingToSend;
  useEffect(
    () =>
      onConnection((up) => {
        if (up && waitingNow.current) void sendNow.current();
      }),
    [],
  );
  const cancelWaiting = useCallback(() => setWaitingToSend(false), []);
  // An empty box has nothing to wait with.
  useEffect(() => {
    if (!draft.trim()) setWaitingToSend(false);
  }, [draft]);

  const retry = useCallback(async (how: { resume?: boolean; alias?: string; budgetId?: string } = {}) => {
    const using = how.alias ?? alias;
    if (!session || !using || live) return;
    // Another job group, picked by the person (failover 1): the chat goes on with it from here.
    if (how.alias && how.alias !== alias) {
      setAliasChoice(how.alias);
      saveAlias(how.alias);
    }
    try {
      await startReply(session.id, using, how.resume === true, how.budgetId);
    } catch (err) {
      fail(err);
    }
  }, [alias, fail, live, session, setAliasChoice, startReply]);

  /** A queue answer: the queue as it stands, and the message that went at once if nothing was answering. */
  const queued = useCallback(
    (result: { queue: QueuedMessage[]; next: { reply: Reply; message: Message } | null }) => {
      setQueue(result.queue);
      if (result.next && openedId.current === result.next.reply.sessionId) {
        const next = result.next;
        setMessages((current) => (current.some((m) => m.id === next.message.id) ? current : [...current, next.message]));
        follow(next.reply);
      }
    },
    [follow],
  );

  const queueDraft = useCallback(
    async (how: { steer?: boolean } = {}) => {
      if (await sayAnswer()) return;
      const typed = draft;
      const { content, replyTo: link } = outgoing(replyTo, typed.trim());
      if (!typed.trim() || !alias || !session) return;
      setDraftState("");
      setReply(null);
      try {
        queued(await api.enqueue(session.id, { content, alias, ...(how.steer && { steer: true }), ...(link && { replyTo: link }) }));
        clearDraftIfUnchanged(session.id, typed);
      } catch (err) {
        // Nothing was queued: the words go back in the box.
        setDraftState((now) => now || typed);
        fail(err);
      }
    },
    [alias, draft, fail, queued, replyTo, session, sayAnswer],
  );

  const removeQueued = useCallback(
    async (id: string) => {
      if (!session) return;
      try {
        setQueue(await api.dequeue(session.id, id));
      } catch (err) {
        fail(err);
      }
    },
    [fail, session],
  );

  const sendQueuedNow = useCallback(
    async (id: string) => {
      if (!session) return;
      try {
        queued(await api.queueNow(session.id, id));
      } catch (err) {
        fail(err);
      }
    },
    [fail, queued, session],
  );

  const editLastNow = useRef<() => Promise<void>>(async () => {});
  const stop = useCallback(async () => {
    if (!live) return;
    // Nothing came yet: the message goes back in the box. Taking it back stops the reply too.
    if (live.text === "" && live.steps.length === 0) return editLastNow.current();
    try {
      await api.cancelReply(live.reply);
    } catch (err) {
      fail(err);
    }
  }, [fail, live]);

  const editLast = useCallback(async () => {
    const id = openedId.current;
    if (!id || takingBack) return;
    setTakingBack(true);
    setNotice(null);
    try {
      const taken = await api.takeBackLastTurn(id);
      if (openedId.current !== id) return;
      stopFollowing();
      setLive(null);
      // A stopped reply's last words may have arrived first. They were taken back too.
      setMessages((list) => list.filter((m) => m.seq < taken.seq));
      // Anything typed meanwhile stays, after the message.
      const now = typed.current;
      // A choice taken back opens its question again, and was never typed.
      if (taken.answered?.how !== "chose") {
        setDraft(now.trim() ? `${taken.content}\n\n${now}` : taken.content);
        setPutBack((n) => n + 1);
      }
      void api.sessions().then(remember, () => {});
    } catch (err) {
      fail(err);
    } finally {
      setTakingBack(false);
    }
  }, [fail, remember, setDraft, setNotice, stopFollowing, takingBack]);

  editLastNow.current = editLast;

  const startNew = useCallback(() => {
    showNew();
    goTo(NEW_PATH, "push");
  }, [showNew]);

  const draftNew = useCallback(
    (words: string, its: TaskRepo | null) => {
      // After whatever was already waiting there, so nothing typed is lost.
      saveDraft(NEW_DRAFT, [readDraft(NEW_DRAFT).trim(), words].filter(Boolean).join("\n\n"));
      startNew();
      setPickedRepo(its);
      setPutBack((n) => n + 1);
    },
    [startNew],
  );

  // The words wait for the new chat to be the open one: a send goes to whichever chat is open as it runs.
  const [asked, setAsked] = useState<string | null>(null);
  const askNew = useCallback(
    (words: string) => {
      startNew();
      setAsked(words);
    },
    [startNew],
  );
  useEffect(() => {
    if (asked === null || session || live) return;
    setAsked(null);
    if (alias && isOnline()) void sendWords(asked, true);
    // After whatever was already waiting there, so nothing typed is lost.
    else setDraft([readDraft(NEW_DRAFT).trim(), asked].filter(Boolean).join("\n\n"));
  }, [alias, asked, live, sendWords, session, setDraft]);

  /** An archived or deleted thread leaves the panel it's open in. */
  const leaveThread = useCallback((sessionId: string) => {
    const at = currentRoute();
    if (at.kind === "session" && at.thread === sessionId) goTo(sessionPath(at.id), "replace");
    else if (at.kind === "home" && at.review?.thread === sessionId) goTo("/", "replace");
  }, []);

  const changeSession = useCallback(
    async (sessionId: string, change: UpdateSessionRequest, { stay = false }: { stay?: boolean } = {}) => {
      const fresh = await api.updateSession(sessionId, change);
      if (openedId.current === sessionId) setSession(fresh);
      if (change.archived === true) {
        setSessions((list) => list.filter((s) => s.id !== sessionId));
        forgetLastChat(sessionId);
        leaveThread(sessionId);
        if (openedId.current === sessionId && !keptId) {
          if (stay) {
            leftBehind.current.add(sessionId);
            showNew();
          } else startNew();
        }
      } else if (change.archived === false) {
        leftBehind.current.delete(sessionId);
        remember(await api.sessions());
      } else {
        // The answer to a change says nothing about replies, so what the list knew about those stays.
        setSessions((list) => list.map((s) => (s.id === sessionId ? { ...fresh, replyState: s.replyState } : s)));
      }
    },
    [keptId, leaveThread, remember, setSessions, showNew, startNew],
  );

  const projectId = session ? (session.projectId ?? null) : newProjectId;
  const setProjectId = useCallback(
    async (next: string | null) => {
      if (session) await changeSession(session.id, { projectId: next });
      else setNewProjectId(next);
    },
    [changeSession, session],
  );

  const added = session ? (session.added ?? NONE_ADDED) : newAdded;
  const addTool = useCallback(
    async ({ kind, id, name }: Pick<AddedTool, "kind" | "id" | "name">) => {
      if (session) await changeSession(session.id, { add: { kind, id, name } });
      else setNewAdded((now) => [...now.filter((it) => it.kind !== kind || it.id !== id), { kind, id, name, by: "you", out: false }]);
    },
    [changeSession, session],
  );
  const takeOutTool = useCallback(
    async ({ kind, id }: Pick<AddedTool, "kind" | "id">) => {
      if (session) await changeSession(session.id, { takeOut: { kind, id } });
      else setNewAdded((now) => now.filter((it) => it.kind !== kind || it.id !== id));
    },
    [changeSession, session],
  );

  const setRepo = useCallback(
    async (next: TaskRepo | null) => {
      if (session) await changeSession(session.id, { repo: next });
      else setPickedRepo(next);
    },
    [changeSession, session],
  );
  const budgetId = session ? (session.budgetId ?? null) : pickedBudget;
  const setBudgetId = useCallback(
    async (next: string | null) => {
      if (session) await changeSession(session.id, { budgetId: next });
      else setPickedBudget(next);
    },
    [changeSession, session],
  );
  const refreshMessages = useCallback(() => {
    const id = openedId.current;
    // Quiet when it fails: the regular look brings them.
    if (id) void reload(id).catch(() => {});
  }, [reload]);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      await api.deleteSession(sessionId);
      forgetLastChat(sessionId);
      void offline.forgetConversation(sessionId);
      saveDraft(sessionId, "");
      setSessions((list) => list.filter((s) => s.id !== sessionId));
      setPositions((current) => {
        if (!current) return current;
        const { [sessionId]: _gone, ...rest } = current;
        return rest;
      });
      leaveThread(sessionId);
      if (openedId.current === sessionId && !keptId) startNew();
    },
    [keptId, leaveThread, setPositions, setSessions, startNew],
  );

  const setAlias = useCallback((next: string) => {
    setAliasChoice(next);
    saveAlias(next);
  }, [setAliasChoice]);

  const refreshSessions = useCallback(async () => remember(await api.sessions()), [remember]);

  const dismissElsewhere = useCallback(() => setElsewhere(null), []);

  const checklist = liveChecklist && liveChecklist.chat === session?.id ? liveChecklist.items : (session?.checklist ?? null);
  const canRetry = !live && messages.filter((m) => m.status === "complete").at(-1)?.role === "user";
  const newest = messages.at(-1);
  const canContinue = canRetry && newest?.role === "assistant" && newest.status !== "complete" && newest.content.trim() !== "";
  const earlier = loadingEarlier ? "loading" : reachedStart || !messages[0] || messages[0].seq <= 1 ? "none" : "more";

  const handedOver = session !== null && handedTo === session.id;
  const notice = failure?.message ?? null;
  const signInNeeded = failure?.signIn ?? false;
  const signInExpired = signInNeeded || expired;
  // A new chat is the app's to open, whichever chat asked for one.
  const { app } = kept ?? {};
  const own = { draftNew, askNew, open, startNew, elsewhere, dismissElsewhere };
  const opens = app ? { ...app, elsewhere: null } : own;
  return useMemo<ConversationState>(
    () => ({ keptId, reading, status, sessions, session, messages, aliases: offered, partition, setPartition: setNewPartition, projectId, setProjectId, repo, setRepo, budgetId, setBudgetId, newExpert, setNewExpert, added, addTool, takeOutTool, offerRepo: setOfferedRepo, draftNew: opens.draftNew, handedOver, refreshMessages, unread, newAfter, aliasChoice: shownChoice, alias, spend, refreshSpend, live, draft, replyTo, setReplyTo, notice, signInNeeded, signInExpired, unreadable, modelCount: aliases.length, findingModels: looking && aliases.length === 0, elsewhere: opens.elsewhere, missing, dismissElsewhere: opens.dismissElsewhere, waitingToSend, cancelWaiting, editLast, answering, setAnswering, answerQuestion, given, takingBack, putBack, canRetry, canContinue, checklist, queue, queueDraft, removeQueued, sendQueuedNow, earlier, loadEarlier, setDraft, setAlias, send, start, answer, askNew: opens.askNew, retry, stop, open: opens.open, startNew: opens.startNew, changeSession, deleteSession, refreshSessions, refreshAliases }),
    [keptId, reading, status, sessions, session, messages, offered, aliases.length, looking, partition, projectId, setProjectId, repo, setRepo, budgetId, setBudgetId, newExpert, added, addTool, takeOutTool, opens.draftNew, handedOver, refreshMessages, unread, newAfter, shownChoice, alias, spend, refreshSpend, live, draft, replyTo, setReplyTo, notice, signInNeeded, signInExpired, unreadable, opens.elsewhere, missing, opens.dismissElsewhere, waitingToSend, cancelWaiting, editLast, answering, setAnswering, answerQuestion, given, takingBack, putBack, canRetry, canContinue, checklist, queue, queueDraft, removeQueued, sendQueuedNow, earlier, loadEarlier, setDraft, setAlias, send, start, answer, opens.askNew, retry, stop, opens.open, opens.startNew, changeSession, deleteSession, refreshSessions, refreshAliases],
  );
}

/**
 * What the app's frame shows of the app as a whole, wherever the person is: whether it loaded, what
 * today has cost, whether the sign-in ran out, whether the server answers, whether this copy could
 * read the server's answers, the models there are, and a chat that moved on on another device.
 */
export type AppStatus = Pick<ConversationState, "status" | "spend" | "refreshSpend" | "signInNeeded" | "signInExpired" | "unreadable" | "elsewhere" | "dismissElsewhere" | "findingModels"> & {
  online: boolean;
  /** How many models are connected, once the start has said. */
  models: number;
};

export function useAppStatus(): AppStatus {
  const { status, spend, refreshSpend, signInNeeded, signInExpired, unreadable, elsewhere, dismissElsewhere, findingModels, modelCount: models } = useConversation();
  const online = useOnline();
  return useMemo(
    () => ({ status, spend, refreshSpend, signInNeeded, signInExpired, unreadable, online, elsewhere, dismissElsewhere, findingModels, models }),
    [status, spend, refreshSpend, signInNeeded, signInExpired, unreadable, online, elsewhere, dismissElsewhere, findingModels, models],
  );
}
