import type { Message, Session, ThreadLink } from "@warpcore/contracts";
import { isAskOpen, ProjectAskResponse, ProjectAsksResponse, type AllowAskRequest, type ProjectAsk } from "@warpcore/contracts/project-asks";
import { Button, Icon, IconButton, IconTile, StatusOrb, Textarea } from "@unicron/ui";
import { useEffect, useId, useState, type ReactNode } from "react";
import { clockTime } from "../shell/format";
import { projectMark, useProjects } from "../shell/projects";
import { ApiFailure, apiRequest } from "./api";
import { useConversation } from "./conversation-state";
import { QuestionCard } from "./question-card";
import { sessionPath } from "./route";
import { StreamingText } from "./streaming-text";

export const ALLOW_ONCE = "Allow once";
/** Sean, 2026-12-27: a standing yes holds for both projects, so they can work together. */
export const ALWAYS = "Always, both ways";
export const NOT_NOW = "Not now";
/** As often as a chat waiting on its threads is looked at. */
const CHECK_MS = 4_000;

type Press = "allow" | "decline" | "take-back" | "again";
export const pressAsk = (id: string, press: Press, body: AllowAskRequest = {}) => apiRequest(ProjectAskResponse, `/project-asks/${id}/${press}`, body).then((r) => r.ask);
const problemOf = (err: unknown) => (err instanceof ApiFailure ? err.message : "That didn't go through. Try again.");

/** What a chat asked of other projects, looked at again while any of it is on its way, and when the chat moves. */
function useAsks(sessionId: string, moved: unknown) {
  const [asks, setAsks] = useState<ProjectAsk[] | null>(null);
  const [look, setLook] = useState(0);
  const going = asks === null || asks.some((it) => isAskOpen(it.state));
  useEffect(() => {
    let live = true;
    const read = () => apiRequest(ProjectAsksResponse, `/sessions/${sessionId}/asks`).then((r) => live && setAsks(r.asks), () => undefined);
    void read();
    const timer = going ? setInterval(() => document.visibilityState === "visible" && void read(), CHECK_MS) : undefined;
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [sessionId, going, moved, look]);
  return { asks, again: () => setLook((it) => it + 1) };
}

/** The card everything between two projects is drawn on: whose it is, how it stands, the words, and what can be pressed. */
function Card({ projectId, title, standing, words, children }: { projectId: string | null; title: string; standing?: ReactNode; words?: ReactNode; children?: ReactNode }) {
  const { sessions } = useConversation();
  const project = useProjects(sessions).find((it) => it.id === projectId);
  const titleId = useId();
  const mark = projectMark(project ?? { id: projectId ?? "" });
  return (
    <div data-project-ask="" role="group" aria-labelledby={titleId} className="rule-box flex min-w-0 flex-col gap-3 rounded-lg p-3">
      <div className="flex min-w-0 items-center gap-2">
        <IconTile icon={mark.icon} swatch={mark.swatch} size="s" />
        <p id={titleId} className="min-w-0 flex-1 truncate type-ui-emphasis text-text-body">
          {title}
        </p>
        {standing && <span className="flex shrink-0 items-center gap-1 type-caption text-text-secondary">{standing}</span>}
      </div>
      {words}
      {children}
    </div>
  );
}
const Words = ({ children }: { children: ReactNode }) => <div className="min-w-0 rounded-md bg-surface-sunken p-3 type-ui wrap-anywhere whitespace-pre-line text-text-body">{children}</div>;

const TITLE: Record<ProjectAsk["state"], (name: string) => string> = {
  draft: (name) => `Ask ${name}?`,
  sent: (name) => `Asked ${name}`,
  working: (name) => `Asked ${name}`,
  needs_you: (name) => `Asked ${name}`,
  answered: (name) => `${name} answered`,
  cant: (name) => `${name} couldn’t do it`,
  no_answer: (name) => `${name} hasn’t answered`,
  declined: (name) => `${name} wasn’t asked`,
  taken_back: () => "You took this back",
};
function Standing({ ask }: { ask: ProjectAsk }) {
  switch (ask.state) {
    case "sent":
      return (
        <>
          <Icon name="send--alt" size="sm" />
          Sent
        </>
      );
    case "working":
      return (
        <>
          <StatusOrb state="working" size="xs" tooltip={false} label="" aria-hidden />
          Working
        </>
      );
    case "needs_you":
      return ask.question ? null : (
        <>
          <StatusOrb state="needs-you" size="xs" tooltip={false} label="" aria-hidden />
          Needs you
        </>
      );
    case "answered":
      return (
        <>
          <Icon name="checkmark" size="sm" />
          {clockTime(ask.updatedAt)}
        </>
      );
    case "no_answer":
      return <Icon name="warning--alt" size="sm" />;
    case "cant":
      return <StatusOrb state="failed" size="xs" tooltip={false} />;
    default:
      return null;
  }
}

/** One thing asked of another project, from the draft to what came back (coordination canvas, "States"). */
export function AskCard({ ask, onChanged }: { ask: ProjectAsk; onChanged: () => void }) {
  const { answerQuestion, refreshSessions } = useConversation();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const once = async (run: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await run();
    } catch (err) {
      setProblem(problemOf(err));
    } finally {
      setBusy(false);
      onChanged();
      void refreshSessions().catch(() => undefined);
    }
  };
  const press = (how: Press, body?: AllowAskRequest) => void once(() => pressAsk(ask.id, how, body));
  const allow = (always: boolean) => press("allow", { ...(always && { always }), ...(draft?.trim() && draft.trim() !== ask.words && { words: draft.trim() }) });
  const { name } = ask.to;
  const { question } = ask;
  const open = ask.chatId && ask.state !== "sent" && (
    <Button variant="ghost" size="sm" nativeButton={false} render={<a href={sessionPath(ask.chatId)} />}>
      {`Open in ${name}`}
    </Button>
  );
  return (
    <Card
      projectId={ask.to.id}
      title={TITLE[ask.state](name)}
      // Up here, so the row of answers stays one line on a phone.
      standing={ask.state === "draft" ? draft === null && <IconButton icon="edit" size="icon-sm" label="Change the words" onClick={() => setDraft(ask.words)} /> : <Standing ask={ask} />}
      words={
        draft !== null && ask.state === "draft" ? (
          <Textarea aria-label={`What to ask ${name}`} rows={4} autoFocus maxLength={20_000} value={draft} onChange={(event) => setDraft(event.target.value)} />
        ) : ask.state === "answered" && ask.answer ? (
          <Words>
            <div className="line-clamp-6">
              <StreamingText text={ask.answer} />
            </div>
          </Words>
        ) : (
          <Words>{ask.state === "cant" && ask.answer ? ask.answer : ask.words}</Words>
        )
      }
    >
      {question && <QuestionCard sessionId={question.sessionId} question={question} onChoose={(choice) => once(() => answerQuestion(question.sessionId, { callId: question.callId, choice }))} onSay={(words) => once(() => answerQuestion(question.sessionId, { callId: question.callId, words }))} />}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {ask.state === "draft" && (
          <>
            <Button size="sm" disabled={busy || draft?.trim() === ""} onClick={() => allow(false)}>
              {ALLOW_ONCE}
            </Button>
            <Button variant="secondary" size="sm" disabled={busy || draft?.trim() === ""} onClick={() => allow(true)}>
              {ALWAYS}
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => press("decline")}>
              {NOT_NOW}
            </Button>
          </>
        )}
        {isAskOpen(ask.state) && ask.state !== "draft" && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => press("take-back")}>
            Take it back
          </Button>
        )}
        {(ask.state === "cant" || ask.state === "no_answer" || ask.state === "declined" || ask.state === "taken_back") && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => press("again")}>
            {ask.state === "declined" ? `Ask ${name}` : "Ask again"}
          </Button>
        )}
        <span className="min-w-0 flex-1 truncate type-caption text-text-secondary">{ask.state === "answered" && ask.via.length > 0 && `First from ${ask.via.join(", ")}`}</span>
        {open}
      </div>
      {problem && (
        <p role="alert" className="type-caption text-critical-text">
          {problem}
        </p>
      )}
    </Card>
  );
}

/** What a reply asked of other projects, under its words. */
export function ProjectAsks({ message }: { message: Message }) {
  const { sessions } = useConversation();
  const { asks, again } = useAsks(message.sessionId, sessions.find((it) => it.id === message.sessionId)?.updatedAt);
  return message.threads?.map((link) => {
    if (link.way !== "asked" || !asks) return null;
    const ask = asks.find((it) => it.id === link.id);
    if (ask) return <AskCard key={link.id} ask={ask} onChanged={again} />;
    // Asked on another computer, which keeps how it stands, or of a project that's gone since.
    return (
      <p key={link.id} className="flex items-center gap-2 type-ui text-text-secondary">
        <Icon name="send--alt" size="sm" />
        {TITLE.sent(link.title)}
      </p>
    );
  });
}

/** The asks of a chat's threads that wait for the person. Each stays once it's pressed, and shows how it goes on. */
export function ThreadAsks({ threads }: { threads: readonly Session[] }) {
  const [seen, setSeen] = useState<{ thread: string; ask: string }[]>([]);
  const fresh = threads.flatMap((it) => (it.permit && !seen.some((was) => was.ask === it.permit!.askId) ? [{ thread: it.id, ask: it.permit.askId }] : []));
  if (fresh.length) setSeen([...seen, ...fresh]);
  return seen.map((it) => <ThreadAsk key={it.ask} threadId={it.thread} askId={it.ask} moved={threads.find((thread) => thread.id === it.thread)?.updatedAt} />);
}
function ThreadAsk({ threadId, askId, moved }: { threadId: string; askId: string; moved?: string }) {
  const { asks, again } = useAsks(threadId, moved);
  const ask = asks?.find((it) => it.id === askId);
  return ask && <AskCard ask={ask} onChanged={again} />;
}

/** What another project asked this one, where the person's own words would stand. */
export function IncomingAsk({ message, link }: { message: Message; link: ThreadLink }) {
  const { sessions } = useConversation();
  const from = sessions.find((it) => it.id === link.id);
  return (
    <div data-message-id={message.id}>
      <Card projectId={from?.projectId ?? null} title={`${link.project ?? "Another project"} asks`} standing={clockTime(message.createdAt)} words={<Words>{message.content}</Words>}>
        {link.goal && (
          <p className="flex items-center gap-2 type-ui text-text-secondary">
            <Icon name="flag" size="sm" />
            <span className="min-w-0 wrap-anywhere">{`Part of a shared goal: ${link.goal}`}</span>
          </p>
        )}
        {from && (
          <a href={sessionPath(from.id)} className="flex max-w-full items-center gap-2 self-start rounded-md type-ui text-text-secondary hover:text-text-body">
            <Icon name="chat" size="sm" />
            <span className="truncate">{from.title?.trim() || link.title}</span>
          </a>
        )}
      </Card>
    </div>
  );
}
