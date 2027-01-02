import { Fragment, lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { combineOf, combineRequest, isTaskEnded, type Message, type Session, type TaskView } from "@warpcore/contracts";
import { starterOf } from "@warpcore/contracts/starters";
import type { BudgetPaused } from "@warpcore/contracts/budgets";
import { onThisComputer } from "../shell/projects";
import { useViewer } from "../shell/status";
import {
  Accessory,
  ComposerQuote,
  AppFrameAccessory,
  Button,
  Collapsible,
  CollapsibleContent,
  Badge,
  CollapsibleTrigger,
  Composer,
  EmptyDescription,
  EmptyHeader,
  EmptyOverline,
  EmptyState,
  EmptyTitle,
  FloatButton,
  FoldPanes,
  Icon,
  PageHead,
  Separator,
  Skeleton,
  Spinner,
  useAppFrame,
  useViewport,
  type AccessoryProps,
} from "@unicron/ui";
import { openSettings } from "../settings/open-settings";
import { refocusIfLost, refocusSoon } from "../shell/focus";
import { LoadingRows } from "../shell/focus-frame";
import { chatPlace, useContextControls, useListPanel } from "./panel-state";
import { ChatFacts, ModelPicker, NewChatChoices, WhoAnswersSheet } from "./model-picker";
import { api, wordsFor } from "./api";
import { DOC_WORDS } from "../canvas/canvases";
import { docFrom, markFresh } from "../docs/fresh";
import { QueueDock } from "./queue-dock";
import { MessageMinimap } from "./message-minimap";
import { useProjectRepo } from "./repo-chip";
import { ComposerTools } from "./composer-tools";
import { ChecklistDock, ContextMeter, NextSteps } from "./chat-docks";
import { readSendKey } from "./send-key";
import { SkillChips } from "./skill-chips";
import { useAppStatus, useConversation, useKeptChat, type LiveReply, type ReplyWait } from "./conversation-state";
import { LiveChatMessage, MessageBubble, clock } from "./message-bubble";
import { MessageMenu } from "./message-menu";
import { useToast } from "../shell/toasts";
import { writingSeq } from "./beside";
import { aliasLabel, nextGroup } from "./auto-alias";
import { quoteLine } from "./reply-quote";
import { foldedLine, stepTime, type ReplyStep } from "./reply-steps";
import { usd } from "./provenance";
import { count, meta, counted } from "../shell/format";
import { MEASURE } from "../layout/measure";
import { useShellNotices } from "../shell/notices";
import { usePinScrolledFrame } from "../shell/primary";
import { goBack, openBeside, useCameFrom, useRoute } from "../shell/navigation";
import { messageBox } from "./message-box";
import { UNTITLED_CHAT } from "./title";
import { useChatTasks } from "./context-panel/data";
import { ChatHead } from "./context-panel/head";
import { contextStrip, newestAsked, tasksAmongMessages } from "./context-panel/state";
import { useContextReach } from "./context-panel/workspace";
import { openTaskBeside } from "./context-panel/open-task";
import { Home, HomeLoading } from "../home/home";
import { TaskRow } from "../tasks/task-row";
import { ContinueChip } from "./continue-chip";
import { MAY_REPEAT_WORDS, mayRepeat } from "./may-repeat";
import { CHATS_PATH, projectPath, taskPath } from "./route";
import { DetailChrome } from "../shell/detail-chrome";
import { useNeedsYou } from "../tasks/tasks-state";

function ConversationHeader({ fresh, thread }: { fresh: boolean; thread: boolean }) {
  const list = useListPanel();
  // In the panel, the thread's name is the panel's own head (./context-panel/thread-pane.tsx).
  if (useKeptChat()) return null;
  // A phone thread's title is in its one top row (PhoneThreadChrome).
  if (thread) return null;
  if (!list.phoneHead) {
    // A new chat's words are its own head (Warpcore U-26). The sidebar lists the chats (T1.11), so nothing stands over it.
    if (fresh) return null;
    // Beside the list and the panel, and at medium width, the chat workspace's head (Warpcore U-09).
    return <ChatHead />;
  }
  // Where the list is a sheet (a phone, a short screen, a fold): the head is the way to the rest.
  return <PhoneChatHead fresh={fresh} />;
}

// The Chat sheet loads on its first opening: most visits never open it.
const Crew = lazy(() => import("./crew").then((m) => ({ default: m.Crew })));
const ExpertChip = lazy(() => import("./expert-chip").then((m) => ({ default: m.ExpertChip })));
const AddedNote = lazy(() => import("./added-tools").then((m) => ({ default: m.AddedNote })));
const RepoAccountAsk = lazy(() => import("./repo-account").then((m) => ({ default: m.RepoAccountAsk })));
const PausedCard = lazy(() => import("./paused-card").then((m) => ({ default: m.PausedCard })));
const AppAsk = lazy(() => import("./app-ask").then((m) => ({ default: m.AppAsk })));
const ChatSheet = lazy(() => import("./chat-sheet").then((m) => ({ default: m.ChatSheet })));
const ChatDetailsSheet = lazy(() => import("./chat-sheet").then((m) => ({ default: m.ChatDetailsSheet })));

const MadeAtEnd = lazy(() => import("../projects/made-here").then((m) => ({ default: m.MadeAtEnd })));
const ThreadAsks = lazy(() => import("./project-ask").then((m) => ({ default: m.ThreadAsks })));
const FactoryStepAsk = lazy(() => import("./factory-card").then((m) => ({ default: m.FactoryStepAsk })));
const ThreadQuestion = lazy(() => import("./question-card").then((m) => ({ default: m.ThreadQuestion })));
const NoWorkspace = lazy(() => import("../tasks/combine-card").then((m) => ({ default: m.NoWorkspace })));
const WorkCard = lazy(() => import("../tasks/work-card").then((m) => ({ default: m.WorkCard })));

/** Where focus goes back to once the Chat sheet or the picker it led to has closed. */
const chatMenuButton = () => document.querySelector<HTMLElement>('[data-chat-head] [data-slot="page-head-switcher"]');

/**
 * The phone's chat head (Warpcore U-07; chat workspace M1): the overline `Chat // Work // lockdown //
 * General` and the title, the whole of it one button, "Chat menu", with a chevron after the overline
 * (decisions §7). On a short screen it stands collapsed, as the small title, still the button. It
 * opens the Chat sheet: who answers, this chat's context tabs, and the other chats.
 */
function PhoneChatHead({ fresh }: { fresh: boolean }) {
  const { session, messages, alias } = useConversation();
  // While the keyboard is up the room is the composer's and the last messages': the head stands collapsed, as on
  // a short screen, so the large title doesn't take a third of what's left.
  const { short, keyboardOpen } = useViewport();
  const compact = short || keyboardOpen;
  const [menu, setMenu] = useState(false);
  const [menuUsed, setMenuUsed] = useState(false);
  const [picking, setPicking] = useState(false);
  const answeredBy = useMemo(() => [...messages].reverse().find((m) => m.role === "assistant" && m.alias)?.alias ?? alias, [alias, messages]);
  const overline = fresh || !session ? meta("Chat", "new") : meta("Chat", session.partition === "work" && "Work", session.projectTag, answeredBy && aliasLabel(answeredBy));
  const openMenu = () => {
    setMenuUsed(true);
    setMenu(true);
  };
  const closePicker = (open: boolean) => {
    setPicking(open);
    if (!open) refocusSoon(chatMenuButton);
  };
  return (
    <div data-chat-head="" data-compact={compact ? "" : undefined} className={compact ? "shrink-0 px-3 pt-0 pb-1" : "shrink-0 px-3 pt-2 pb-3"}>
      {/* The large page-head title, as Tasks and Docs on a phone (Mobile 01, Mobile 02); one line on a short screen. */}
      <PageHead size="md" overline={overline} title={session ? (session.title ?? UNTITLED_CHAT) : "New chat"} collapsed={compact} switcher={{ label: "Chat menu", onClick: openMenu }} />
      {menuUsed && (
        <Suspense fallback={null}>
          <ChatSheet
            open={menu}
            onOpenChange={setMenu}
            onWhoAnswers={() => {
              setMenu(false);
              setPicking(true);
            }}
          />
        </Suspense>
      )}
      <WhoAnswersSheet open={picking} onOpenChange={closePicker} />
    </div>
  );
}

/**
 * A thread on a phone (coverage canvas, ChatThread: "one header row"): Back, to the project or the chats;
 * the chat's title, small and on the same row, which is the Chat menu (decisions §7: who answers, this
 * chat's context, the other chats); and the info button, which lists this chat's panes (decision 4),
 * with the needs-you mark when a task here waits. A new chat has the same row, titled "New chat". No
 * large head stands under it: on a 390 px screen a two-line display title took a third of the room.
 * The tab bar stays at the foot, under the composer, as in Claude's phone app (Sean, 2026-11-27).
 */
function PhoneThreadChrome({ fresh }: { fresh: boolean }) {
  const { session } = useConversation();
  const waiting = useNeedsYou().sessions;
  const waitingHere = session !== null && (waiting ? waiting.has(session.id) : session.needsYou);
  const inProject = Boolean(session?.projectId);
  // Opened from a place that gave its name (Review on Home), Back goes there.
  const from = useCameFrom();
  const [details, setDetails] = useState(false);
  const [detailsUsed, setDetailsUsed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [menuUsed, setMenuUsed] = useState(false);
  const [picking, setPicking] = useState(false);
  const title = fresh || !session ? "New chat" : (session.title ?? UNTITLED_CHAT);
  const closePicker = (open: boolean) => {
    setPicking(open);
    if (!open) refocusSoon(chatMenuButton);
  };
  return (
    <>
      <DetailChrome
        keepTabs
        back={{ onBack: () => goBack(session?.projectId ? projectPath(session.projectId) : CHATS_PATH), label: from ? `Back to ${from}` : inProject ? "Back to the project" : "Back to Chats" }}
        titleAs="h1"
        title={
          // At the start, just after the back chevron, with the project's tag (page review, a chat on a phone).
          <span data-chat-head="" className="flex min-w-0 items-center justify-start gap-1">
            <button
              type="button"
              data-slot="page-head-switcher"
              aria-label={`${title}, Chat menu`}
              onClick={() => {
                setMenuUsed(true);
                setMenu(true);
              }}
              className="hit-area flex min-w-0 items-center gap-1 rounded-sm px-2 py-1 text-text-body transition-[background-color] duration-(--motion-fast) ease-(--motion-ease) hover:bg-state-hover active:bg-state-pressed"
            >
              <span className="truncate">{title}</span>
              <Icon name="chevron--down" size="sm" className="shrink-0 text-text-label" />
            </button>
            {!fresh && session?.expert ? (
              // Back already names the project.
              <Suspense fallback={null}>
                <ExpertChip session={session} />
              </Suspense>
            ) : !fresh && session?.projectTag && (
              <Badge tone="neutral" variant="outline" className="shrink-0">
                {session.projectTag}
              </Badge>
            )}
          </span>
        }
        actions={
          fresh ? undefined : (
            <FloatButton
              size="l"
              icon="information"
              label="Chat details"
              mark={waitingHere ? { square: true, tone: "needs-you", label: "work here needs you" } : undefined}
              onClick={() => {
                setDetailsUsed(true);
                setDetails(true);
              }}
            />
          )
        }
      />
      {detailsUsed && (
        <Suspense fallback={null}>
          <ChatDetailsSheet open={details} onOpenChange={setDetails} />
        </Suspense>
      )}
      {menuUsed && (
        <Suspense fallback={null}>
          <ChatSheet
            open={menu}
            onOpenChange={setMenu}
            onWhoAnswers={() => {
              setMenu(false);
              setPicking(true);
            }}
          />
        </Suspense>
      )}
      <WhoAnswersSheet open={picking} onOpenChange={closePicker} />
    </>
  );
}

/**
 * The phone's chat context strip (Warpcore U-04, chat workspace M1): `Context · 02 running` while
 * this chat's tasks run, else `Context · 03 tasks · 04 artifacts`, and the newest running task,
 * else the newest task or artifact. A tap or a swipe up opens the context sheet. It is the lowest of
 * the phone's strips: it shows only while the shell's strip doesn't, and never for a chat with nothing.
 * As drawn, it stands in the bottom row, beside the tab bar shrunk to the Chat tab, so the foot holds
 * two bars: the composer and the row. Unicron puts a strip in the row only once the page has scrolled,
 * so while it shows the frame is pinned to that form (shell/primary.tsx).
 */
function ContextStrip() {
  // On a phone the thread's top row holds the way to the context; the short screen's rail keeps the strip.
  const { layout } = useAppFrame();
  const phone = layout === "rail";
  const { keyboardOpen } = useViewport();
  const shell = useShellNotices();
  const { session } = useConversation();
  const { tasks } = useChatTasks();
  const { artifacts, openOn } = useContextReach();
  const { tab } = useContextControls();
  const facts = useMemo(() => (tasks && artifacts ? contextStrip(tasks, artifacts) : null), [artifacts, tasks]);
  const shows = phone && !!session && !keyboardOpen && !(shell.strip && shell.kind !== "running") && !!facts;
  usePinScrolledFrame(shows);
  if (!shows || !facts) return null;
  const open = () => openOn(facts.live ? "about" : tab);
  const line = facts.live ? `${count(facts.running)} working` : meta(facts.tasks > 0 && `${counted(facts.tasks, "piece of work", "pieces of work")}`, facts.artifacts > 0 && `${counted(facts.artifacts, "artifact")}`);
  return (
    <AppFrameAccessory role="status" data-context-strip="" tone={facts.live ? "live" : "neutral"} meta={line} title={facts.title} onOpen={open} openLabel="Open this chat's panel" announce={`${line.replace(/ · /g, ", ")}.`} />
  );
}

/**
 * A task of this chat that ended while the chat was open (U-04, chat workspace 04): `Ended 14:26
 * // $0.61` and its title. Gone once opened or put away, and when another chat opens.
 */
function useFinishedHere(): AccessoryProps | null {
  const { session, keptId } = useConversation();
  const { tasks } = useChatTasks();
  const seen = useRef<{ chat: string | undefined; states: Map<string, TaskView["state"]> }>({ chat: undefined, states: new Map() });
  const [ended, setEnded] = useState<TaskView | null>(null);
  const chat = session?.id;
  useEffect(() => {
    if (!tasks) return;
    const was = seen.current.chat === chat ? seen.current.states : null;
    // What had ended before this chat was looked at is no news.
    const done = was ? tasks.filter((t) => isTaskEnded(t.state) && was.has(t.id) && !isTaskEnded(was.get(t.id)!)) : [];
    seen.current = { chat, states: new Map(tasks.map((t) => [t.id, t.state])) };
    if (done.length) setEnded(done.at(-1)!);
  }, [chat, tasks]);
  if (!ended || ended.sessionId !== chat) return null;
  // "Ended", never "Done" or "Finished": a run ending is not proof it worked (pi-desktop). Review says whether it did.
  const word = ended.state === "done" ? "Ended" : ended.state === "failed" ? "Failed" : "Stopped";
  const open = () => {
    setEnded(null);
    openBeside("task", ended.id, keptId);
  };
  return {
    tone: "live",
    meta: meta(`${word} ${clock(ended.updatedAt)}`, ended.spentUsd !== null && usd(ended.spentUsd)),
    title: ended.title,
    action: { label: "Open work", onClick: open, icon: "arrow--right" },
    onOpen: open,
    openLabel: "Open work",
    onDismiss: () => setEnded(null),
    announce: `${ended.title}: ${word.toLowerCase()}.`,
  };
}

/**
 * The chat's own strip, above the composer on desktop and at medium width (U-04, departure 6.4.3):
 * new activity in another chat, else a task of this one that just ended. One at a time, in the
 * shell's order. On a phone the shell's strip says these, so the phone never shows two notices.
 */
function useChatStrip(): AccessoryProps | null {
  const { elsewhere, open, dismissElsewhere } = useConversation();
  const finished = useFinishedHere();
  const { phone } = useAppFrame();
  if (phone) return null;
  if (elsewhere) {
    const title = elsewhere.title ?? UNTITLED_CHAT;
    const go = () => void open(elsewhere.id);
    return {
      tone: "neutral",
      meta: "New activity",
      title,
      action: { label: "Open", onClick: go, icon: "arrow--right" },
      onOpen: go,
      openLabel: "Open that chat",
      onDismiss: dismissElsewhere,
      dismissLabel: "Not now",
      announce: `New activity in ${title}.`,
    };
  }
  return finished;
}

function ChatStrip({ strip, compact }: { strip: AccessoryProps; compact?: boolean }) {
  return (
    <Accessory
      role="status"
      compact={compact}
      tone={strip.tone}
      meta={strip.meta}
      title={strip.title}
      action={strip.action}
      onOpen={strip.onOpen}
      openLabel={strip.openLabel}
      onDismiss={strip.onDismiss}
      dismissLabel={strip.dismissLabel}
      announce={strip.announce}
    />
  );
}

/**
 * A chat's tasks in its stream, at the moment each was made: the task's row, live while it runs. A
 * plain press opens it beside the chat (until the pane exists, at `/tasks/<id>`).
 */
function InlineTasks({ tasks }: { tasks: TaskView[] }) {
  const { put } = useChatTasks();
  // What was asked for here is part of the talk; a task made any other way is a row that leads to it.
  if (tasks.some((task) => task.asked))
    return tasks.map((task) =>
      task.asked ? (
        <Suspense key={task.id} fallback={null}>
          <WorkCard task={task} onChange={put} />
        </Suspense>
      ) : (
        <InlineTasks key={task.id} tasks={[task]} />
      ),
    );
  return (
    <div role="list" aria-label="Work in this chat" className="flex flex-col" onClick={openTaskBeside}>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} href={taskPath(task.id)} />
      ))}
    </div>
  );
}

/** A reply being written (U-07): waiting, thinking, writing or stopping, after the orb, in the live colour. */
function LiveMessage({ live, stopping }: { live: LiveReply; stopping: boolean }) {
  const { session, messages } = useConversation();
  const seq = writingSeq(session, messages);
  const route = live.route;
  // TH.9: a tool at work says what it's doing, in plain words, with its own time.
  const open = live.steps.find((s) => s.endedAt === null) ?? null;
  const now = useTicking(open !== null);
  const wait = live.wait;
  const waitNow = useTicking(wait !== null);
  const doing = open ? `${open.label} · ${stepTime(now - open.startedAt)}` : null;
  // pi-desktop: every quiet stretch is named, with its own time, so a wait never reads as stuck.
  const waiting = !doing && wait ? `${waitWords(wait.phase, wait.attempt)} · ${stepTime(waitNow - wait.since)}` : null;
  const phase = stopping ? "stopping" : live.ask ? "waiting for you" : (doing ?? waiting ?? (!route ? "waiting" : live.text === "" ? "thinking" : "writing"));
  const orb = live.ask ? "needs-you" : !route && !doing ? "queued" : phase === "thinking" ? "thinking" : "working";
  const provenance = route
    ? { alias: route.alias, model: route.model, routing: route.routing, inputTokens: null, outputTokens: null, costUsd: null }
    : { alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null };
  return (
    <LiveChatMessage provenance={provenance} name={aliasLabel(live.reply.alias)} phase={phase} orb={orb} text={live.text} writingSeq={seq}>
      {live.crews.map((call) => (
        <Suspense key={call.id} fallback={null}>
          <Crew call={call} />
        </Suspense>
      ))}
      <FoldedSteps steps={live.steps} />
      {live.ask && !stopping && (
        <Suspense fallback={null}>
          <AppAsk key={live.ask.toolCallId} reply={live.reply} ask={live.ask} />
        </Suspense>
      )}
    </LiveChatMessage>
  );
}

/** A named wait's words (pi-desktop's quiet phases). No percentages: only what it's doing. */
export function waitWords(phase: ReplyWait, attempt: number | null): string {
  switch (phase) {
    case "starting":
      return "Starting";
    case "model":
      return "Waiting for the model";
    case "retrying":
      return attempt ? `Retrying (attempt ${attempt})` : "Retrying";
    case "compacting":
      return "Compacting the chat";
    case "next_step":
      return "Preparing next step";
  }
}

/**
 * Continue: a reply cut off or stopped, followed by the reply that carried on from it, which holds all
 * its words. The first is kept, but only the second is shown.
 */
export function supersededPartials(messages: readonly Message[]): Set<string> {
  const hidden = new Set<string>();
  messages.forEach((m, i) => {
    const next = messages[i + 1];
    if (m.role === "assistant" && m.status !== "complete" && m.content && next?.role === "assistant" && next.content.startsWith(m.content)) hidden.add(m.id);
  });
  return hidden;
}

/** Where unread starts (TH.9): a hairline with "New" at its end. */
function NewDivider() {
  return (
    <div data-new-divider="" role="separator" aria-label="New messages" className="flex items-center gap-2">
      <div className="flex-1">
        <Separator />
      </div>
      <span className="type-meta text-primary-text">New</span>
    </div>
  );
}

/** Now, read again each second while `on`: a running step's time. */
function useTicking(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/** TH.9: the steps a reply finished, folded into one quiet line that opens to each, with its time. */
function FoldedSteps({ steps }: { steps: ReplyStep[] }) {
  const line = foldedLine(steps);
  if (!line) return null;
  return (
    <Collapsible data-reply-steps="">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>{line}</CollapsibleTrigger>
      <CollapsibleContent>
        <ul aria-label="Steps" className="flex flex-col gap-1 pt-1">
          {steps
            .filter((s) => s.endedAt !== null)
            .map((s) => (
              <li key={s.id} className="type-meta text-text-secondary">
                {`${s.label} · ${stepTime(s.endedAt! - s.startedAt)}`}
              </li>
            ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Opening a chat: three messages' worth of skeleton, a reply, the person's, a reply. */
function OpeningMessages() {
  return (
    <div aria-busy="true" aria-label="Opening the chat" role="group" className={`flex min-h-0 flex-1 flex-col overflow-hidden pt-(--page-top) ${MEASURE}`}>
      <div className="flex flex-col gap-5 p-3">
      <Skeleton variant="row" />
      <div className="w-full max-w-(--c-chat-bubble-max) self-end">
        <Skeleton variant="row" />
      </div>
      <Skeleton variant="row" />
      </div>
    </div>
  );
}

/** How near the top reading back starts loading what's before, so it's there before it's needed. */
const EARLIER_PX = 600;
/** Close enough to the end to count as being there. */
const AT_END_PX = 32;
/** A smooth scroll that hasn't arrived by now, because text kept arriving, finishes in one step. */
const SKIP_MS = 700;
/** What opens under a press is done opening by then. */
const OPENING_MS = 1_000;
const distanceFromEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight;

/** A limit stopped this chat before its newest message was answered: which one, and who could go on. Null otherwise. */
function usePaused(unanswered: string | null): BudgetPaused | null {
  const { alias, projectId, budgetId, repo, live, partition } = useConversation();
  const ask = onThisComputer(useViewer()) && partition !== "work" && !live ? unanswered : null;
  const [found, setFound] = useState<{ message: string; paused: BudgetPaused | null } | null>(null);
  const inRepo = repo !== null;
  useEffect(() => {
    if (!ask || !alias) return;
    let current = true;
    import("../limits/store")
      .then((m) => m.nextBudget({ alias, projectId, budgetId, repo: inRepo }))
      // Not known: Try again stands as it did.
      .then((next) => current && setFound({ message: ask, paused: next.paused }), () => current && setFound(null));
    return () => {
      current = false;
    };
  }, [alias, ask, budgetId, inRepo, projectId]);
  return found && found.message === ask ? found.paused : null;
}

function MessageList({ stopping }: { stopping: boolean }) {
  const { messages, live, notice: said, signInNeeded, canRetry, canContinue, retry, session, repo, handedOver, refreshMessages, editLast, keptId, reading, earlier, loadEarlier, setReplyTo, newAfter, answer, alias, aliases, sessions } = useConversation();
  // The minimap is a desktop aid: a phone has the whole width for the words and a thumb for scrolling.
  const phoneFrame = useAppFrame().phone;
  // An expired sign-in is the shell's banner, on every screen (Warpcore U-04): it isn't said twice here.
  const notice = signInNeeded ? null : said;
  // Reading back: the place to hold while older messages arrive above it.
  const anchor = useRef<{ first: string | undefined; fromEnd: number } | null>(null);
  const nearTop = (el: HTMLElement) => {
    if (earlier !== "more" || el.scrollTop > EARLIER_PX) return;
    anchor.current = { first: messages[0]?.id, fromEnd: el.scrollHeight - el.scrollTop };
    void loadEarlier();
  };
  const lastMine = useMemo(() => [...messages].reverse().find((m) => m.role === "user")?.id, [messages]);
  // TH.9: the first message this device hadn't shown when the chat opened gets the "New" line above it.
  const firstNew = newAfter === null ? undefined : messages.find((m) => m.seq > newAfter)?.id;
  // Nothing finished answers the person's newest message: the line and Try again go under the newest
  // message, theirs or the reply that broke off (U-07).
  const { tasks } = useChatTasks();
  // An agent has it: its card says how that goes, and offers Try again itself.
  const asked = useMemo(() => newestAsked(tasks ?? []), [tasks]);
  const newestAt = messages.at(-1)?.createdAt ?? "";
  const agentHasIt = !notice && (handedOver || (asked !== null && asked.updatedAt >= newestAt));
  // What it says is a message here, so each time it moves the messages are read again.
  // Two waits in a row are told apart by when each began: the work between them can be over before it's seen.
  const moved = asked ? `${asked.id}:${asked.state}${asked.waiting ? `:${asked.updatedAt}` : ""}` : null;
  const lastMoved = useRef({ chat: session?.id, moved });
  useEffect(() => {
    const was = lastMoved.current;
    lastMoved.current = { chat: session?.id, moved };
    if (was.chat === session?.id && was.moved !== null && was.moved !== moved) refreshMessages();
  }, [moved, refreshMessages, session?.id]);
  const unanswered = canRetry && !signInNeeded && !agentHasIt ? (messages.at(-1)?.id ?? null) : null;
  const paused = usePaused(unanswered);
  // A reply cut off with words in it continues from them (pi-desktop): its work is kept. One action, never two.
  // Continue after a step that never answered may run that step again: one line says so (agent-protocol research).
  const repeats = canContinue && mayRepeat(messages);
  // Failover 1 (Sean, 2026-11-28): the job group failed as a whole (the gateway already tried each
  // provider in it), so the other way on is the next group, and only when the person picks it.
  const other = nextGroup(alias, aliases.map((a) => a.alias));
  const retryButton = useMemo(
    () => (
      <span className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => void retry({ resume: canContinue })}>
          {canContinue ? "Continue" : "Try again"}
        </Button>
        {other && !canContinue && (
          <Button variant="ghost" size="sm" onClick={() => void retry({ alias: other })}>
            {`Try with ${aliasLabel(other)}`}
          </Button>
        )}
        {repeats && <span className="type-caption text-text-secondary">{MAY_REPEAT_WORDS}</span>}
      </span>
    ),
    [canContinue, other, repeats, retry],
  );
  // pi-desktop: next steps under the newest reply, if it's the newest message and finished well.
  const newestMessage = messages.at(-1);
  const suggestFor = newestMessage?.role === "assistant" && newestMessage.status === "complete" && !live ? newestMessage.id : null;
  // The person stopped it: no error to show, only the way on.
  const stoppedByThem = messages.at(-1)?.status === "cancelled";
  // A cut-off reply that Continue carried on is inside the one that continued it, so it isn't shown twice.
  const superseded = useMemo(() => supersededPartials(messages), [messages]);
  // This chat's tasks, each where it was made among the messages (chat workspace 01).
  // Each thread's question goes under the newest word of it here.
  const waiting = sessions.find((it) => it.id === session?.id);
  const factoryAsk = waiting?.factoryAsk?.run ? waiting : null;
  const reported = useMemo(() => {
    const at = new Map<string, string>();
    for (const m of messages) if (m.role === "assistant") for (const link of m.threads ?? []) if (link.way === "from") at.set(link.id, m.id);
    const by = new Map<string, Session[]>();
    for (const it of sessions) if (at.has(it.id)) by.set(at.get(it.id)!, [...(by.get(at.get(it.id)!) ?? []), it]);
    return by;
  }, [messages, sessions]);
  const placed = useMemo(() => tasksAmongMessages(messages, tasks ?? []), [messages, tasks]);
  // An agent may already have acted on what was said, so in a chat with a repo nothing is taken back.
  const canEdit = repo === null;
  const edit = useCallback(() => void editLast(), [editLast]);
  // TH.8: the quote goes over the composer, and the box takes focus, ready for the answer.
  const reply = useCallback(
    (message: Message, selected?: string) => {
      setReplyTo({ id: message.id, who: message.role === "user" ? "You" : message.alias ? aliasLabel(message.alias) : "Reply", text: selected ?? message.content });
      requestAnimationFrame(() => messageBox(keptId)?.focus());
    },
    [keptId, setReplyTo],
  );
  // Decision 3: a long press with a finger opens a message's menu as a sheet.
  const [pressed, setPressed] = useState<Message | null>(null);
  const [coarse] = useState(() => window.matchMedia?.("(pointer: coarse)").matches ?? false);
  const longPress = useMemo(() => (coarse ? (message: Message) => setPressed(message) : undefined), [coarse]);
  const toast = useToast();
  const list = useRef<HTMLDivElement>(null);
  const shownSession = useRef(session?.id);
  // Follows the newest text unless the reader has scrolled up to something else.
  // Rotating or unfolding can rebuild the room around the list, which shouldn't throw the reader back to the newest message.
  const pinned = useRef(reading.session === session?.id ? reading.pinned : true);
  // On screen as the arrow. `pinned` says what the reader wants; this says what they can see.
  const [atEnd, setAtEnd] = useState(true);
  const pressedAt = useRef(-Infinity);
  const skipping = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A chat that began with Write a doc: each of its replies can be opened as one, beside the chat.
  const began = messages[0];
  const writingDoc = began?.seq === 1 && starterOf(began.content)?.starter === "doc";
  const openAsDoc = useCallback(
    (message: Message) => {
      const { title, text } = docFrom(message.content);
      api.createDoc(message.sessionId, title ?? DOC_WORDS.canvas.title, "canvas").then(
        (doc) => {
          markFresh(doc.id, text);
          openBeside("canvas", doc.id, keptId);
        },
        (err: unknown) => toast("Couldn't make a doc", { description: wordsFor(err) }),
      );
    },
    [keptId, toast],
  );

  const stopSkipping = () => {
    if (skipping.current) clearTimeout(skipping.current);
    skipping.current = null;
  };
  useEffect(() => stopSkipping, []);

  const skipToEnd = () => {
    const el = list.current;
    if (!el) return;
    pinned.current = true;
    setAtEnd(true);
    stopSkipping();
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
    // The button is going away, and focus shouldn't go with it.
    el.focus({ preventScroll: true });
    skipping.current = setTimeout(() => {
      skipping.current = null;
      if (list.current && pinned.current) list.current.scrollTop = list.current.scrollHeight;
    }, SKIP_MS);
  };

  useLayoutEffect(() => {
    if (!pinned.current && list.current) list.current.scrollTop = reading.top;
    // Only on arriving: from then on the reader's own scrolling decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Older messages arrived above: the one being read stays where it was on screen.
  useLayoutEffect(() => {
    const el = list.current;
    const held = anchor.current;
    if (!el || !held || messages[0]?.id === held.first) return;
    anchor.current = null;
    el.scrollTop = el.scrollHeight - held.fromEnd;
  }, [messages]);

  useLayoutEffect(() => {
    if (shownSession.current !== session?.id) pinned.current = true;
    shownSession.current = session?.id;
    if (pinned.current && list.current && !skipping.current) list.current.scrollTop = list.current.scrollHeight;
    // New text below someone reading further up doesn't fire a scroll, and it's what the arrow is for.
    if (list.current) setAtEnd(distanceFromEnd(list.current) < AT_END_PX);
  }, [messages, live, notice, session?.id, placed]);

  // A keyboard or a rotation changes the list's size, and the newest text should stay in view.
  const hasList = messages.length > 0 || Boolean(live || notice);
  useEffect(() => {
    if (!hasList || !list.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!list.current) return;
      if (pinned.current && !skipping.current) list.current.scrollTop = list.current.scrollHeight;
      setAtEnd(distanceFromEnd(list.current) < AT_END_PX);
    });
    observer.observe(list.current);
    // A card that loads after its message would end up under the box. Something the reader opened stays where it is.
    const later = new ResizeObserver(() => {
      if (list.current && pinned.current && !skipping.current && performance.now() - pressedAt.current > OPENING_MS) list.current.scrollTop = list.current.scrollHeight;
    });
    if (list.current.firstElementChild) later.observe(list.current.firstElementChild);
    return () => {
      observer.disconnect();
      later.disconnect();
    };
  }, [hasList]);

  if (messages.length === 0 && !live && !notice) {
    // In the same place as the list below, so a conversation that opens with no messages doesn't jump.
    return <div className="min-h-0 flex-1" />;
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Scrolls by itself, so a keyboard has to be able to reach it. */}
      <div
        ref={list}
        tabIndex={0}
        role="group"
        aria-label="Messages"
        // The one scroller in the chat. `relative` makes it the box of every screen-reader-only label in the
        // messages: positioned against the wrapper instead, they hung below the list, outside its clip, and gave
        // the phone's column something to scroll. `overscroll-contain` keeps iOS's bounce from carrying on to the page.
        // `overflow-x-hidden`: a row's hit area reached 4 px past the edge, and iOS let the whole thread be dragged
        // sideways (phone QA, 2026-11-27). Code blocks and tables scroll inside their own boxes.
        // The scroller is as wide as the column, so its bar stands at the far edge; the messages keep to the measure inside.
        // The bar's room is kept on both sides, so they stay in line with the box under them.
        className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pt-(--page-top) outline-none fade-y pointer-fine:[scrollbar-gutter:stable_both-edges]"
        // A finger or wheel during a skip means they've changed their mind.
        onTouchStart={stopSkipping}
        onPointerDownCapture={() => (pressedAt.current = performance.now())}
        onKeyDownCapture={() => (pressedAt.current = performance.now())}
        onWheel={stopSkipping}
        onScroll={(e) => {
          const el = e.currentTarget;
          const near = distanceFromEnd(el) < AT_END_PX;
          // Mid-skip the distance says nothing about what the reader wants.
          if (near) stopSkipping();
          if (!skipping.current) {
            pinned.current = near;
            setAtEnd(near);
          }
          Object.assign(reading, { session: session?.id, top: el.scrollTop, pinned: pinned.current });
          nearTop(el);
        }}
      >
        <div className={MEASURE}>
        <div className="flex flex-col gap-4 p-3">
        {placed.before.length > 0 && <InlineTasks tasks={placed.before} />}
        {messages.map((message, at) => (
          <Fragment key={message.id}>
            {message.id === firstNew && <NewDivider />}
            {!superseded.has(message.id) && (
              <MessageBubble
                message={message}
                onEdit={canEdit && message.id === lastMine ? edit : undefined}
                onReply={reply}
                onOpenAsDoc={writingDoc && message.role === "assistant" && message.status === "complete" ? openAsDoc : undefined}
                onLongPress={longPress}
                error={message.id === unanswered && !paused && (notice || !stoppedByThem) ? <span role="alert">{notice ?? "No reply came."}</span> : undefined}
                retry={message.id === unanswered && !paused ? retryButton : undefined}
                // An ask form answers while it's the chat's last word and nothing is being written.
                onAnswer={message.id === newestMessage?.id && message.role === "assistant" && !live ? answer : undefined}
                // What the person said next, so a closed form can say Answered or Skipped (audit G19).
                askFollowedBy={message.role === "assistant" ? messages.slice(at + 1).find((m) => m.role === "user")?.content : undefined}
              />
            )}
            {reported.get(message.id) && (
              <Suspense fallback={null}>
                <ThreadQuestion message={message} threads={reported.get(message.id)!} />
                <ThreadAsks threads={reported.get(message.id)!} />
              </Suspense>
            )}
            {message.id === unanswered && paused && (
              <Suspense fallback={null}>
                <PausedCard paused={paused} />
              </Suspense>
            )}
            {message.id === suggestFor && <NextSteps messageId={message.id} stored={message.suggestions} />}
            {placed.after.has(message.id) && <InlineTasks tasks={placed.after.get(message.id)!} />}
          </Fragment>
        ))}
        {factoryAsk && !live && (
          <Suspense fallback={null}>
            <FactoryStepAsk chat={factoryAsk} />
          </Suspense>
        )}
        {live && <LiveMessage live={live} stopping={stopping} />}
        {session && chatPlace(session) === "thread" && (
          <Suspense fallback={null}>
            <MadeAtEnd key={session.id} thread={session} title={session.title?.trim() || UNTITLED_CHAT} />
          </Suspense>
        )}
        {pressed && (
          <MessageMenu
            message={pressed}
            onClose={() => setPressed(null)}
            onReply={(m) => reply(m)}
            onEdit={canEdit && pressed.id === lastMine ? edit : undefined}
            onOpenAsDoc={writingDoc && pressed.role === "assistant" && pressed.status === "complete" ? () => openAsDoc(pressed) : undefined}
            onCopied={(ok) => toast(ok ? "Copied" : "Couldn't copy")}
          />
        )}
        {/* A notice that isn't about an unanswered message: what went wrong with the last thing tried. */}
        {notice && !unanswered && (
          <p role="alert" className="type-caption text-critical-text">
            {notice}
          </p>
        )}
        </div>
        </div>
      </div>
      {!phoneFrame && <MessageMinimap messages={messages} list={list} />}
      {/* Over the list, not in it, so nothing being read moves while it shows. */}
      {earlier === "loading" && (
        <div className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2" role="status">
          <Spinner label="Loading earlier messages" />
        </div>
      )}
      {!atEnd && (
        // 16 above the composer, centred (U-07).
        <div className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2">
          <FloatButton label={live ? "Skip to the reply being written" : "Skip to the latest message"} icon="arrow--down" onClick={skipToEnd} />
        </div>
      )}
    </div>
  );
}

/** Whoever may connect a model: asked of the server only when none is connected (Warpcore U-26). */
function useCanConnect(ask: boolean): boolean | null {
  const [canEdit, setCanEdit] = useState<boolean | null>(null);
  useEffect(() => {
    if (!ask || canEdit !== null) return;
    let current = true;
    api.providers().then(
      (r) => current && setCanEdit(r.canEdit),
      // Unknown: said as it is to someone who can't.
      () => current && setCanEdit(false),
    );
    return () => {
      current = false;
    };
  }, [ask, canEdit]);
  return canEdit;
}

/**
 * Why Send is off, said above the box and tied to it (U-08): no model, or none a work chat may use. Only the
 * empty state holds Connect: one primary per screen, and a disabled control's reason is a line, not a second
 * button (Warpcore 15).
 */
function SendOff({ models, finding }: { models: number; finding: boolean }) {
  if (finding) return <>Checking your models…</>;
  if (models > 0) return <>No model on this server answers work chats.</>;
  return <>Connect a model to send.</>;
}

/** While Send waits for the network: what happens next. On a phone a tooltip would never show, so it's said here. */
function WaitingLine({ id }: { id: string }) {
  return (
    <p id={id} className="flex items-center gap-1 type-caption text-text-secondary">
      <Icon name="cloud--offline" size="sm" />
      Your message will be sent when you're back online.
    </p>
  );
}

/**
 * Where the message is typed (Unicron's Composer, Warpcore U-08): Send, Stop while a reply is written,
 * a clock while it waits for the network; the chat's strip and the waiting line above it; the model and
 * repository chips in a chat on desktop and medium. One line on a short screen.
 */
function MessageBox({ stopping, onStop, strip, facts, chips }: { stopping: boolean; onStop: () => void; strip: AccessoryProps | null; facts: boolean; chips?: ReactNode }) {
  const { alias, draft, setDraft, send, live, waitingToSend, cancelWaiting, keptId, putBack, modelCount, findingModels, replyTo, setReplyTo, session, queue, queueDraft, checklist, answering, setAnswering, repo, partition } = useConversation();
  const box = useRef<HTMLTextAreaElement>(null);
  const { short } = useViewport();
  // A message put back to edit: the box takes it, with the caret at the end, ready to change.
  useEffect(() => {
    const el = box.current;
    if (!putBack || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [putBack]);
  // Send turns into Stop and back. Focus on one would be left on nothing, or on a button that's just
  // been disabled, so it goes to the box. Not on arriving: that would open a phone's keyboard unasked.
  const replying = Boolean(live);
  const swapped = useRef({ replying, waitingToSend });
  useEffect(() => {
    if (swapped.current.replying === replying && swapped.current.waitingToSend === waitingToSend) return;
    swapped.current = { replying, waitingToSend };
    const active = document.activeElement;
    const onItsButton = active instanceof HTMLButtonElement && active.form === box.current?.form;
    if (onItsButton) box.current?.focus({ preventScroll: true });
    else refocusIfLost(box.current);
  }, [replying, waitingToSend]);
  // Settings › General, Send with. Until then Return sends, but on a touch keyboard it makes a new line.
  useProjectRepo();
  const [sendKey] = useState(() => readSendKey());
  const noAlias = !alias;
  // The waiting line is why Send hasn't sent: tied to the clock button for a screen reader on it. Unicron's
  // Composer gives that button no description of its own (a gap, in the B3 hand-off), so it's set here.
  const waitingId = useId();
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const button = foot.current?.querySelector('[data-slot="composer-send"][data-action="waiting"]');
    if (waitingToSend) button?.setAttribute("aria-describedby", waitingId);
  }, [waitingToSend, waitingId]);
  // TH.8: the quote a reply carries, one line inside the box over the field, with × to take it back.
  const quote = answering ? (
    <ComposerQuote
      data-answering=""
      label="Answering"
      onDismiss={() => {
        setAnswering(null);
        box.current?.focus();
      }}
    >
      {`Answering: ${answering.question}`}
    </ComposerQuote>
  ) : replyTo ? (
    <ComposerQuote
      data-reply-quote=""
      label={`Replying to ${replyTo.who}`}
      onDismiss={() => {
        setReplyTo(null);
        box.current?.focus();
      }}
    >
      {quoteLine(replyTo.text)}
    </ComposerQuote>
  ) : null;
  const status =
    (strip && !short) || waitingToSend || queue.length > 0 || Boolean(checklist?.length) ? (
      <div className="flex flex-col gap-3">
        {strip && !short && <ChatStrip strip={strip} />}
        <ChecklistDock />
        <QueueDock />
        {waitingToSend && <WaitingLine id={waitingId} />}
      </div>
    ) : undefined;

  const combine = combineOf(draft);
  const composer = (
    <Composer
      value={combine ? combine.words : draft}
      // With its words gone, the skills under them go too.
      onValueChange={(next) => setDraft(combine && next.trim() ? combineRequest(next, combine.skills) : next)}
      onSend={() => void send()}
      placeholder={keptId ? "Reply in thread" : session ? "Reply" : "Ask, or say what you want done"}
      streaming={Boolean(live)}
      onStop={onStop}
      stopping={stopping}
      // pi-desktop: Send while a reply runs queues the message; Option+Enter sends it into the reply now.
      onQueue={session ? () => void queueDraft() : undefined}
      onSteer={session ? () => void queueDraft({ steer: true }) : undefined}
      waiting={waitingToSend}
      onCancelWaiting={cancelWaiting}
      sendDisabled={noAlias}
      disabledReason={noAlias ? <SendOff models={modelCount} finding={findingModels} /> : undefined}
      size={short ? "line" : "default"}
      sendKey={sendKey}
      status={status}
      quote={combine ? <SkillChips skills={combine.skills} /> : quote}
      // The canvas's tools row: + (with Rewrite in it) and the project chip, before the model menu and Send.
      attach={<ComposerTools compact={short} />}
      // One model menu inside the box, beside Send, as in Claude (page review, 2026-11-28): no row of model chips.
      trailing={<ModelPicker />}
      chips={chips ?? (facts && !short ? <ChatFacts /> : undefined)}
      fieldRef={box}
    />
  );
  // On a short screen the chat's strip sits in the composer row, compact (U-04).
  return (
    <div ref={foot} className="flex min-w-0 items-end gap-2">
      {short && strip && (
        <div className="min-w-0 max-w-1/3 self-stretch">
          <ChatStrip strip={strip} compact />
        </div>
      )}
      <div className="min-w-0 flex-1">
        {partition !== "work" && !short && session && repo && (
          <Suspense fallback={null}>
            <RepoAccountAsk key={session.id} repo={repo} />
          </Suspense>
        )}
        {!short && session?.added?.some((it) => it.by === "you" && !it.out) && (
          <Suspense fallback={null}>
            <AddedNote />
          </Suspense>
        )}
        {combine && !repo && !short && (
          <Suspense fallback={null}>
            <NoWorkspace />
          </Suspense>
        )}
        {composer}
      </div>
    </div>
  );
}

/**
 * A new chat (Mobile 02, Desktop 08; Warpcore U-26): `Chat · new`, "What's next?", one line, then
 * who answers and Work. With no model connected, in its place: connect one, or ask an owner to.
 */
function NewChat({ canConnect }: { canConnect: boolean | null; headed?: boolean }) {
  const { modelCount, findingModels } = useConversation();
  const { short } = useViewport();
  // Empty State's parts, flush with the composer under them (Desktop 08 draws one left edge for all three).
  if (modelCount === 0 && !findingModels) {
    const owner = canConnect === true;
    return (
      <div className="flex flex-col items-start gap-6">
        <EmptyHeader>
          <EmptyOverline>{meta("Providers", `${count(0)} connected`)}</EmptyOverline>
          <EmptyTitle>
            <h2>Connect a model</h2>
          </EmptyTitle>
          {!short && <EmptyDescription>{owner ? "Use one on your desktop, or one from a provider." : "Ask an owner to connect one."}</EmptyDescription>}
        </EmptyHeader>
        {owner && (
          <Button variant="secondary" onClick={() => openSettings("providers")}>
            Connect
          </Button>
        )}
      </div>
    );
  }
  // The greeting alone, just above the box; the ways to start sit in the box's chip row (page review, New chat).
  return (
    <div className="flex flex-col items-stretch pb-3">
      <EmptyTitle>
        <h2>What's next?</h2>
      </EmptyTitle>
    </div>
  );
}

export function Conversation() {
  const { status, live, session, messages, notice, missing, takingBack, stop, startNew, modelCount, findingModels, keptId } = useConversation();
  const route = useRoute();
  const strip = useChatStrip();
  const { online } = useAppStatus();
  // Stop pressed for this reply: it says so until the reply ends, or until stopping failed and said why.
  const [stoppedReply, setStoppedReply] = useState<string | null>(null);
  const stopping = Boolean(live && (takingBack || (stoppedReply === live.reply.id && !notice)));
  const onStop = useCallback(() => {
    if (!live) return;
    setStoppedReply(live.reply.id);
    void stop();
  }, [live, stop]);
  // Announces the end of a reply, rather than reading out every token as it arrives.
  const announcement = useRef("");
  const wasLive = useRef(false);
  const { putBack } = useConversation();
  const lastPutBack = useRef(putBack);
  if (putBack !== lastPutBack.current) {
    lastPutBack.current = putBack;
    announcement.current = "Your message is back in the box, to edit.";
  } else if (wasLive.current && !live) announcement.current = "Reply finished.";
  else if (live) announcement.current = "";
  wasLive.current = Boolean(live);

  // A new chat starts its empty state at the top of the column, under the chat's head, and the composer
  // stands at the column's foot, as in an open chat (Desktop 08, Mobile 02): it never moves when the first
  // message goes.
  const { phone, layout } = useAppFrame();
  const list = useListPanel();
  /** The chat to show: a thread in the panel stays on its own, and the rest go by the address. */
  const wanted = keptId ?? (route.kind === "session" ? route.id : null);
  const fresh = !keptId && !session && messages.length === 0 && !live && !notice;
  // A phone's chat, open or new, is a pushed screen with one top row (coverage canvas, ChatThread).
  const thread = layout === "phone" && !keptId && ((Boolean(session) && route.kind === "session") || (fresh && route.kind === "new"));
  const canConnect = useCanConnect(status === "ready" && modelCount === 0 && !findingModels);

  // Loading is the page head and skeleton rows (States 04). Signed out and nothing loaded close the whole app:
  // the shell shows those (shell/focus-frame.tsx).
  // Home loads as Home (its greeting, then the board once the tasks come), so no other page shows before it.
  if (status === "loading") return route.kind === "home" ? <HomeLoading /> : <LoadingRows route={route} />;
  if (status !== "ready") return null;

  // The address names a chat the server doesn't have (U-07).
  if (missing && wanted === missing) {
    return (
      <div className={`flex min-h-0 flex-1 flex-col pt-(--page-top) ${MEASURE}`}>
        <EmptyState
          title="This chat isn't here"
          body="It may have been deleted on another device."
          action={
            <Button variant="secondary" onClick={startNew}>
              New chat
            </Button>
          }
        />
      </div>
    );
  }
  // On its way: the address names a chat that hasn't arrived yet.
  // Offline with nothing kept for it, there's nothing on its way: what's showing stays.
  const opening = online && wanted !== null && wanted !== session?.id && wanted !== missing;

  // Home (Warpcore canvas 5) is a new chat too: the same box, under the greeting, with what waits and what's recent.
  // With no model, the box's place says to connect one; the greeting, the board and reminders stay (QA).
  if (fresh && route.kind === "home") {
    return (
      <Home
        composer={
          modelCount > 0 || findingModels ? (
            // The ways to start sit in one row right on top of the box, as on New chat (visual QA, 2026-11-29).
            <MessageBox stopping={false} onStop={onStop} strip={null} facts={false} chips={<NewChatChoices />} />
          ) : (
            <div className="flex flex-col gap-6">
              <NewChat canConnect={canConnect} headed />
              <MessageBox stopping={false} onStop={onStop} strip={null} facts={false} />
            </div>
          )
        }
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {thread && <PhoneThreadChrome fresh={fresh} />}
      <ContextStrip />
      <ConversationHeader fresh={fresh} thread={thread} />
      {/* On a device folded like a laptop, the messages stand up and the composer lies flat. */}
      <FoldPanes split="rows" className="flex-col">
        {fresh ? (
          // The greeting stands just above the box, where the first message will go, on every size (page review, New chat).
          <div className={`flex min-h-0 flex-1 flex-col justify-end overflow-hidden pt-4 ${MEASURE}`}>
            <div className="w-full px-3">
              <NewChat canConnect={canConnect} headed={list.phoneHead} />
            </div>
          </div>
        ) : opening ? (
          <OpeningMessages />
        ) : (
          <MessageList stopping={stopping} />
        )}
        <div className={`flex flex-col ${MEASURE}`}>
          {/* The composer and its room below: where the chat's foot stands on a phone's bottom row. */}
          <div data-chat-composer="" className="flex w-full flex-col gap-2 px-3 pt-3 pb-3 short:px-2 short:pt-0 short:pb-2">
            {!fresh && <ContinueChip />}
            {/* In a phone thread the tab bar stays under the composer (Sean, 2026-11-27), so no apps button. */}
            <MessageBox stopping={stopping} onStop={onStop} strip={strip} facts={Boolean(session) && !phone} chips={fresh && modelCount > 0 ? <NewChatChoices /> : undefined} />
          </div>
        </div>
      </FoldPanes>
      <p className="sr-only" aria-live="polite">
        {announcement.current}
      </p>
    </div>
  );
}
