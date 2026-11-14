import { useEffect, useId, useRef, useState } from "react";
import { AdaptiveDialog, Banner, Button, Icon, TextField } from "@unicron/ui";
import type { Session, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { ChatPicker } from "../shell/chat-picker";
import { openBeside } from "../shell/navigation";
import { wordsFor } from "./task-block";

const REPO_KEY = "warpcore.taskRepo";
type Repo = { remote: string; baseRef: string };

function rememberedRepo(): Repo {
  try {
    const saved = JSON.parse(localStorage.getItem(REPO_KEY) ?? "null") as { remote?: unknown; baseRef?: unknown } | null;
    if (saved && typeof saved.remote === "string" && typeof saved.baseRef === "string") return { remote: saved.remote, baseRef: saved.baseRef };
  } catch {
    // Not remembered: it starts empty.
  }
  return { remote: "", baseRef: "main" };
}
function rememberRepo(repo: Repo) {
  try {
    localStorage.setItem(REPO_KEY, JSON.stringify(repo));
  } catch {
    // Typed again next time.
  }
}

/** A new chat is named after the task's first line, as a chat is named after its first message. */
const CHAT_TITLE_LENGTH = 60;
const firstLine = (text: string) => text.trim().split("\n")[0]!.slice(0, CHAT_TITLE_LENGTH);

/**
 * New task, from anywhere: which chat it belongs to, what it should do, and the repo and branch it
 * works in. Plan makes the task, which the server makes as a plan to check: nothing runs until Start.
 * The task then opens on that plan.
 *
 * - `sessionId`: the chat the form starts on. Without one it starts on "New chat", and Plan makes
 *   that chat first, named after the task. Once made it stays chosen, so a second try after a
 *   refusal never makes another.
 * - `from`: an earlier task to start from. Its instructions and repo fill the form.
 *
 * Cancel empties the form. Closed any other way, what was typed is still there when it opens again.
 */
export function NewTaskLayer({ open, onOpenChange, sessionId, from }: { open: boolean; onOpenChange: (open: boolean) => void; sessionId?: string; from?: Pick<TaskView, "instructions" | "repo" | "sessionId"> }) {
  const formId = useId();
  const task = useRef<HTMLTextAreaElement>(null);
  const [chat, setChat] = useState<string | null>(sessionId ?? from?.sessionId ?? null);
  const [made, setMade] = useState<Session | null>(null);
  const [instructions, setInstructions] = useState(from?.instructions ?? "");
  const [repo, setRepo] = useState<Repo>(() => from?.repo ?? rememberedRepo());
  /** The person has typed a repo, so nothing fills it in for them any more. */
  const [repoTyped, setRepoTyped] = useState(Boolean(from));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Opened afresh for another chat, or from another task: the form starts from that.
  const startsOn = `${sessionId ?? ""}:${from ? `${from.sessionId}:${from.instructions}` : ""}`;
  const [startedOn, setStartedOn] = useState(startsOn);
  if (open && startedOn !== startsOn) {
    setStartedOn(startsOn);
    setChat(sessionId ?? from?.sessionId ?? null);
    if (from) {
      setInstructions(from.instructions);
      setRepo(from.repo);
      setRepoTyped(true);
    }
  }

  // A chat's newest task says where its work happens, until the person says otherwise.
  useEffect(() => {
    if (!open || !chat || repoTyped) return;
    let current = true;
    api.tasks({ sessionId: chat }).then(
      (r) => {
        const last = r.tasks[0];
        if (current && last) setRepo(last.repo);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [chat, open, repoTyped]);

  const empty = () => {
    setInstructions("");
    setRepo(rememberedRepo());
    setRepoTyped(false);
    setChat(sessionId ?? null);
    setMade(null);
    setProblem(null);
  };
  const ready = instructions.trim() !== "" && repo.remote.trim() !== "";

  const plan = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setProblem(null);
    const where = { remote: repo.remote.trim(), baseRef: repo.baseRef.trim() || "main" };
    try {
      let into = chat;
      if (!into) {
        const session = await api.createSession(firstLine(instructions), "personal");
        setMade(session);
        setChat(session.id);
        into = session.id;
      }
      const created = await api.createTask(into, { instructions: instructions.trim(), repo: where, policy: "auto", urgent: false });
      rememberRepo(where);
      empty();
      onOpenChange(false);
      openBeside("task", created.id);
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={onOpenChange}
      size="form"
      title="New task"
      initialFocus={task}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              empty();
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy} disabled={!ready}>
            <Icon name="list--checked" data-icon="inline-start" />
            Plan
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label="New task"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void plan();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void plan();
          }
        }}
      >
        <ChatPicker value={chat} onChange={setChat} also={made} disabled={busy} helper="The plan, questions and changes stay with this chat." />
        <TextField ref={task} multiline minRows={3} maxRows={8} label="Task" placeholder="What should it do?" maxLength={100_000} disabled={busy} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        <div className="flex flex-wrap gap-4">
          <div className="min-w-48 flex-[3]">
            <TextField
              label="Repo"
              placeholder="https://github.com/you/repo.git"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              value={repo.remote}
              onChange={(e) => {
                setRepoTyped(true);
                setRepo((r) => ({ ...r, remote: e.target.value }));
              }}
            />
          </div>
          <div className="min-w-24 flex-1">
            <TextField
              label="Branch"
              placeholder="main"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              value={repo.baseRef}
              onChange={(e) => {
                setRepoTyped(true);
                setRepo((r) => ({ ...r, baseRef: e.target.value }));
              }}
            />
          </div>
        </div>
        {problem && <Banner tone="critical" size="compact" body={problem} />}
      </form>
    </AdaptiveDialog>
  );
}
