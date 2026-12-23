import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type Ref } from "react";
import {
  AdaptiveDialog,
  AdaptiveMenu,
  AdaptiveMenuItem,
  AdaptiveMenuRadioGroup,
  AdaptiveMenuRadioItem,
  Banner,
  Button,
  Field,
  FieldDescription,
  FieldLabel,
  FieldRow,
  FieldRowAction,
  FieldRowValue,
  FilterChip,
  FilterChipGroup,
  FloatButton,
  Icon,
  TextField,
  useAdaptiveSheet,
} from "@unicron/ui";
import { DEFAULT_TASK_ALIAS, DEFAULT_TASK_CAP_USD, TaskRepo, type AliasInfo, type Session, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { aliasLabel } from "../chat/auto-alias";
import { NEW_TASK_PATH, TASKS_PATH, taskPath } from "../chat/route";
import { ChatPicker } from "../shell/chat-picker";
import { useUndoToast } from "../shell/toasts";
import { DetailChrome } from "../shell/detail-chrome";
import { count, meta } from "../shell/format";
import { goBack, navigate, openBeside, useRoute } from "../shell/navigation";
import { wordsFor } from "./task-block";
import { useFieldCheck } from "../layout/field-check";

/*
 * New task (Warpcore U-11): what an agent should do, in which chat, on which repo and branch, with
 * which alias and cap. Plan makes it, as a plan to check (U-12): nothing runs until Start.
 *
 * Desktop and medium: a form-size dialog over whatever is on screen. A phone: a full screen at
 * `/tasks/new`, with close, "New task" and a primary checkmark named Plan (Mobile 09).
 *
 * The draft lives here, outside both, so the dialog and the phone screen share it: closing other than
 * by Cancel keeps it until a task is planned or the page reloads. Cancel discards it.
 */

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
export const firstLine = (text: string) => text.trim().split("\n")[0]!.slice(0, CHAT_TITLE_LENGTH);

/** What New task from this one hands over. Older callers pass only the first three. */
export type NewTaskFrom = Pick<TaskView, "instructions" | "repo" | "sessionId"> & Partial<Pick<TaskView, "id" | "title" | "plan" | "alias" | "spendCapUsd">>;

/** The form's draft, for the session. */
export type Draft = {
  /** The chat it goes in: an id, or null for "New chat". */
  chat: string | null;
  /** A chat Plan made a moment ago, which the app's list may not hold yet. */
  made: Session | null;
  instructions: string;
  remote: string;
  baseRef: string;
  /** The person typed a repo or a branch, so nothing fills them in any more. */
  repoTyped: boolean;
  /** The chosen alias; null until chosen, when it shows coding (or the first). */
  alias: string | null;
  /** The cap as typed, in dollars: `2.00`. Empty until the per-task cap is read. */
  cap: string;
  /** The per-task cap the server would use by itself. The cap is sent only when it differs. */
  capBase: number | null;
  /** From New task from this one: its plan, sent as it is, and where it came from. */
  plan: string[] | null;
  planFrom: string | null;
  /** What the form was last opened for: a chat, an earlier task. */
  seed: string;
};

const fresh = (chat: string | null = null): Draft => {
  const repo = rememberedRepo();
  return { chat, made: null, instructions: "", remote: repo.remote, baseRef: repo.baseRef, repoTyped: false, alias: null, cap: "", capBase: null, plan: null, planFrom: null, seed: "" };
};

let draft: Draft | null = null;
const listeners = new Set<() => void>();
const current = () => (draft ??= fresh());
const setDraft = (patch: Partial<Draft>) => {
  draft = { ...current(), ...patch };
  for (const listen of listeners) listen();
};
const subscribe = (listen: () => void) => {
  listeners.add(listen);
  return () => listeners.delete(listen);
};
/** Cancel, or a task planned: the form starts empty next time. */
const discard = () => {
  draft = fresh();
  for (const listen of listeners) listen();
};
/** Puts back a draft that was thrown away (Discard draft's Undo). */
const restore = (kept: Draft) => {
  draft = kept;
  for (const listen of listeners) listen();
};
export const useDraft = () => useSyncExternalStore(subscribe, current, current);
/** For tests: the form as a fresh page has it. */
export const resetNewTaskDraft = () => {
  draft = null;
};

const capText = (usd: number) => usd.toFixed(2);

/**
 * Opened for a chat, or from an earlier task: the form starts from that. Opened again for the same
 * thing, it keeps what was typed. From an earlier task every field is filled, its plan included.
 */
export function seedDraft(sessionId: string | undefined, from: NewTaskFrom | undefined) {
  const seed = `${sessionId ?? ""}:${from ? (from.id ?? `${from.sessionId}:${from.instructions}`) : ""}`;
  if (current().seed === seed) return;
  if (!from) {
    setDraft({ seed, chat: sessionId ?? null, made: null });
    return;
  }
  setDraft({
    seed,
    chat: sessionId ?? from.sessionId,
    made: null,
    instructions: from.instructions,
    remote: from.repo?.remote ?? "",
    baseRef: from.repo?.baseRef ?? "main",
    repoTyped: true,
    alias: from.alias ?? null,
    cap: from.spendCapUsd !== undefined ? capText(from.spendCapUsd) : current().cap,
    plan: from.plan && from.plan.length > 0 ? from.plan : null,
    planFrom: from.plan && from.plan.length > 0 ? (from.title ?? null) : null,
  });
}

/** Where a task works, for the overline: `snds/lockdown`. */
const repoPath = (remote: string) => remote.trim().replace(/^https:\/\/[^/]+\//, "").replace(/\.git$/, "");

export const REPO_ERROR = "Use an https address outside this server, with no login in it.";
export const BRANCH_ERROR = "That isn't a branch name.";
export const CAP_ERROR = "From $0 to $10, in whole cents.";
export const NEEDS = "Enter a task.";
/** Under the Repo field: a task without one works in an empty folder. */
export const NO_REPO_HELP = "Optional. Without one, it starts in an empty folder.";

const repoProblem = (remote: string) => (remote.trim() && !TaskRepo.shape.remote.safeParse(remote).success ? REPO_ERROR : null);
const branchProblem = (ref: string) => (!TaskRepo.shape.baseRef.safeParse(ref.trim() || "main").success ? BRANCH_ERROR : null);
/** The cap typed, in dollars, or null when it isn't $0 to $10 in whole cents. */
export function capValue(text: string): number | null {
  const typed = text.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(typed)) return null;
  const usd = Number(typed);
  return usd >= 0 && usd <= 10 ? usd : null;
}

/** The aliases, read once a session: the form opens often. */
let aliasesRead: Promise<AliasInfo[]> | null = null;
function useAliases(): AliasInfo[] | null {
  const [aliases, setAliases] = useState<AliasInfo[] | null>(null);
  useEffect(() => {
    let live = true;
    aliasesRead ??= api.aliases().catch((err: unknown) => {
      aliasesRead = null;
      throw err;
    });
    aliasesRead.then(
      (list) => live && setAliases(list),
      () => live && setAliases([]),
    );
    return () => {
      live = false;
    };
  }, []);
  return aliases;
}

/**
 * The form's state and its one action, shared by the dialog and the phone screen. `active` is
 * whether it is on screen: only then does it read the chat's repo and the cap.
 */
function useNewTask(active: boolean, done: (task: TaskView) => void) {
  const d = useDraft();
  const aliases = useAliases();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const formId = useId();
  const { asked, pass, clear } = useFieldCheck(formId);
  const [touched, setTouched] = useState({ repo: false, branch: false, cap: false });

  // A chat's newest task says where its work happens, until the person says otherwise.
  useEffect(() => {
    if (!active || !d.chat || d.repoTyped) return;
    let live = true;
    api.tasks({ sessionId: d.chat }).then(
      (r) => {
        const last = r.tasks[0];
        if (live && last?.repo && !current().repoTyped) setDraft({ remote: last.repo.remote, baseRef: last.repo.baseRef });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [active, d.chat, d.repoTyped]);

  // The per-task cap from the spend settings; $2.00 when it can't be read.
  useEffect(() => {
    if (!active || d.capBase !== null) return;
    let live = true;
    const settle = (usd: number) => {
      if (!live) return;
      setDraft({ capBase: usd, ...(current().cap === "" ? { cap: capText(usd) } : {}) });
    };
    api.spendCaps().then(
      (caps) => settle(caps.taskUsd),
      () => settle(DEFAULT_TASK_CAP_USD),
    );
    return () => {
      live = false;
    };
  }, [active, d.capBase]);

  const names = aliases?.map((a) => a.alias) ?? [];
  const alias = d.alias ?? (names.includes(DEFAULT_TASK_ALIAS) ? DEFAULT_TASK_ALIAS : (names[0] ?? DEFAULT_TASK_ALIAS));
  const errors = { repo: repoProblem(d.remote), branch: branchProblem(d.baseRef), cap: d.cap === "" ? null : capValue(d.cap) === null ? CAP_ERROR : null };
  const ready = d.instructions.trim() !== "" && !(errors.repo ?? (d.remote.trim() ? errors.branch : null) ?? errors.cap);

  const plan = async () => {
    if (busy) return;
    // Marks what is wrong now. A field that is right keeps waiting for focus to leave it before it says anything.
    if (!ready) setTouched((t) => ({ repo: t.repo || !!errors.repo, branch: t.branch || !!errors.branch, cap: t.cap || !!errors.cap }));
    if (!pass(ready)) return;
    setBusy(true);
    setProblem(null);
    const repo = d.remote.trim() ? { remote: d.remote.trim(), baseRef: d.baseRef.trim() || "main" } : null;
    const cap = capValue(d.cap);
    try {
      let into = d.chat;
      if (!into) {
        // The chat first, and the field switches to it, so a retry never makes a second one.
        const session = await api.createSession(firstLine(d.instructions), "personal");
        setDraft({ made: session, chat: session.id });
        into = session.id;
      }
      const created = await api.createTask(into, {
        instructions: d.instructions.trim(),
        repo,
        // What the server would choose by itself is left to it: the alias it defaults to, its per-task cap.
        ...(alias !== DEFAULT_TASK_ALIAS ? { alias } : {}),
        ...(cap !== null && cap !== (d.capBase ?? DEFAULT_TASK_CAP_USD) ? { spendCapUsd: cap } : {}),
        ...(d.plan ? { plan: d.plan } : {}),
        policy: "auto",
        urgent: false,
      });
      if (repo) rememberRepo(repo);
      discard();
      setTouched({ repo: false, branch: false, cap: false });
      done(created);
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  return { d, aliases, alias, busy, problem, touched, setTouched, errors, formId, asked, clear, plan };
}

type Form = ReturnType<typeof useNewTask>;

/** The overline: `New task`, then `· snds/lockdown` once the repo is a good one. */
const overlineOf = (d: Draft) => meta("New task", d.remote.trim() && !repoProblem(d.remote) ? repoPath(d.remote) : null);

/** The fields, in order: Task, Chat, Repo and Branch, Alias, Budget cap, Review, and the plan from an earlier task. */
function Fields({ form, phone, task }: { form: Form; phone: boolean; task: Ref<HTMLTextAreaElement> }) {
  const { d, aliases, alias, busy, touched, setTouched, errors, asked } = form;
  const aliasLabelId = useId();
  const aliasHelpId = useId();
  const blur = (field: keyof typeof touched) => () => setTouched((t) => (t[field] ? t : { ...t, [field]: true }));

  const repoField = (
    <TextField
      label="Repo"
      placeholder="https://github.com/you/repo.git"
      inputMode="url"
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      disabled={busy}
      value={d.remote}
      helper={NO_REPO_HELP}
      error={touched.repo ? errors.repo : undefined}
      onBlur={blur("repo")}
      onChange={(e) => setDraft({ remote: e.target.value, repoTyped: true })}
    />
  );
  const branchField = (
    <TextField
      label="Branch"
      placeholder="main"
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      disabled={busy}
      value={d.baseRef}
      error={touched.branch ? errors.branch : undefined}
      onBlur={blur("branch")}
      onChange={(e) => setDraft({ baseRef: e.target.value, repoTyped: true })}
    />
  );

  const aliasHelp = "Tasks never use a provider that may train on prompts.";
  let aliasField: ReactNode = null;
  if (aliases && aliases.length > 0 && aliases.length <= 4) {
    aliasField = (
      <Field>
        <FieldLabel id={aliasLabelId}>Alias</FieldLabel>
        <FilterChipGroup type="single" value={alias} onValueChange={(next) => setDraft({ alias: next })} aria-labelledby={aliasLabelId} aria-describedby={aliasHelpId}>
          {aliases.map((a) => (
            <FilterChip key={a.alias} value={a.alias} disabled={busy}>
              {aliasLabel(a.alias)}
            </FilterChip>
          ))}
        </FilterChipGroup>
        <FieldDescription id={aliasHelpId}>{aliasHelp}</FieldDescription>
      </Field>
    );
  } else if (aliases && aliases.length > 4) {
    aliasField = (
      <FieldRow
        label="Alias"
        size={phone ? "stacked" : "default"}
        description={aliasHelp}
        action={
          <AdaptiveMenu title="Alias" trigger={<FieldRowAction disabled={busy}>Change</FieldRowAction>}>
            <AdaptiveMenuRadioGroup value={alias} onValueChange={(next) => setDraft({ alias: next })}>
              {aliases.map((a) => (
                <AdaptiveMenuRadioItem key={a.alias} value={a.alias}>
                  {aliasLabel(a.alias)}
                </AdaptiveMenuRadioItem>
              ))}
            </AdaptiveMenuRadioGroup>
          </AdaptiveMenu>
        }
      >
        {aliasLabel(alias)}
      </FieldRow>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <TextField
        ref={task}
        multiline
        minRows={3}
        maxRows={8}
        label="Task"
        placeholder="What should it do?"
        maxLength={100_000}
        disabled={busy}
        value={d.instructions}
        error={asked && !d.instructions.trim() ? NEEDS : undefined}
        onChange={(e) => setDraft({ instructions: e.target.value })}
      />
      <ChatPicker value={d.chat} onChange={(chat) => setDraft({ chat })} also={d.made} disabled={busy} helper="The plan, questions and changes stay with this chat." />
      {phone ? (
        <>
          {repoField}
          {branchField}
        </>
      ) : (
        <div className="grid grid-cols-3 items-start gap-4">
          <div className="col-span-2 min-w-0">{repoField}</div>
          <div className="min-w-0">{branchField}</div>
        </div>
      )}
      {aliasField}
      <TextField
        label="Budget cap"
        inputMode="decimal"
        autoComplete="off"
        leading="$"
        trailing="/ 10"
        disabled={busy}
        value={d.cap}
        helper="Stops at the cap."
        error={touched.cap ? errors.cap : undefined}
        onBlur={blur("cap")}
        onChange={(e) => setDraft({ cap: e.target.value })}
      />
      <div className="flex flex-col">
        <FieldRow label="Review" size={phone ? "stacked" : "default"} rule={d.plan ? "top" : "both"} description="You check the plan before it starts, and review the changes before anything lands.">
          Always
        </FieldRow>
        {d.plan && (
          <FieldRow
            label="Plan"
            size={phone ? "stacked" : "default"}
            rule="both"
            action={
              <FieldRowAction disabled={busy} onClick={() => setDraft({ plan: null, planFrom: null })}>
                Clear
              </FieldRowAction>
            }
          >
            <FieldRowValue truncate="end">{meta(`${count(d.plan.length)} ${d.plan.length === 1 ? "step" : "steps"}`, d.planFrom ? `from ${d.planFrom}` : null)}</FieldRowValue>
          </FieldRow>
        )}
      </div>
    </div>
  );
}

/** The heading mirrors Task's first line, as drawn; the layer is still named New task. */
function Mirror({ d }: { d: Draft }) {
  const line = firstLine(d.instructions);
  if (!line) return <>New task</>;
  return (
    <>
      <span aria-hidden>{line}</span>
      <span className="sr-only">New task</span>
    </>
  );
}

const pressesPlan = (e: KeyboardEvent, plan: () => void) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    plan();
  }
};

/**
 * New task, from anywhere (the top bar on Tasks, create and quick create, a chat's panel, New task
 * from this one). Desktop and medium: a dialog. A phone: the full screen at `/tasks/new`.
 *
 * - `sessionId`: the chat it starts on. Without one it starts on "New chat", which Plan makes
 *   first, named after the task.
 * - `from`: an earlier task. Every field is filled from it, its plan included.
 */
export function NewTaskLayer({ open, onOpenChange, sessionId, from }: { open: boolean; onOpenChange: (open: boolean) => void; sessionId?: string; from?: NewTaskFrom }) {
  const sheet = useAdaptiveSheet();
  const route = useRoute();
  const onPhone = route.kind === "task-new";

  // Opened afresh for another chat, or from another task: the form starts from that.
  useLayoutEffect(() => {
    if (open) seedDraft(sessionId, from);
  }, [open, sessionId, from]);

  // A phone's form is a screen of its own, at its own address.
  useEffect(() => {
    if (!open || !sheet) return;
    onOpenChange(false);
    if (!onPhone) navigate(NEW_TASK_PATH);
  }, [open, sheet, onOpenChange, onPhone]);

  if (sheet) return null;
  return <NewTaskDialog open={open} onOpenChange={onOpenChange} />;
}

function NewTaskDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const task = useRef<HTMLTextAreaElement>(null);
  const form = useNewTask(open, (created) => {
    onOpenChange(false);
    openBeside("task", created.id);
  });
  const { d, busy, problem, formId, clear, plan } = form;

  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={onOpenChange}
      size="form"
      overline={overlineOf(d)}
      title={<Mirror d={d} />}
      initialFocus={task}
      closeOnOutsideClick={!busy}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              discard();
              clear();
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            <Icon name="list--checked" data-icon="inline-start" />
            Plan
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label="New task"
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void plan();
        }}
        onKeyDown={(e) => pressesPlan(e, () => void plan())}
      >
        <Fields form={form} phone={false} task={task} />
        {problem && <Banner tone="critical" size="compact" body={problem} />}
      </form>
    </AdaptiveDialog>
  );
}

/**
 * New task on a phone (Mobile 09): a full screen at `/tasks/new` with close, "New task" and a
 * primary checkmark named Plan. Close keeps the draft; the screen has no Cancel.
 */
export function NewTaskScreen() {
  const task = useRef<HTMLTextAreaElement>(null);
  const form = useNewTask(true, (created) => navigate(taskPath(created.id), { replace: true }));
  const { busy, problem, formId, clear, plan } = form;
  const offerUndo = useUndoToast();
  // Close keeps the draft, so a draft that can't be thrown away comes back every time (Warpcore 24): the ⋯ can,
  // with Undo rather than a question (cross-app §10).
  const discardDraft = () => {
    const kept = current();
    discard();
    clear();
    task.current?.focus();
    offerUndo({ what: "Draft discarded", undo: () => restore(kept) });
  };

  useEffect(() => {
    task.current?.focus();
  }, []);

  return (
    <div data-new-task className="flex flex-col gap-6 px-4 pb-6">
      <DetailChrome
        title="New task"
        leading={<FloatButton size="l" icon="close" label="Close" onClick={() => goBack(TASKS_PATH)} />}
        actions={
          <>
            <AdaptiveMenu title="New task actions" trigger={<FloatButton size="l" icon="overflow-menu--horizontal" label="New task actions" />}>
              <AdaptiveMenuItem icon="trash-can" disabled={busy} onSelect={discardDraft}>
                Discard draft
              </AdaptiveMenuItem>
            </AdaptiveMenu>
            <FloatButton
            size="l"
            kind="primary"
            icon="checkmark"
            label="Plan"
            aria-busy={busy || undefined}
            onClick={() => void plan()}
          />
          </>
        }
      />
      <form
        id={formId}
        aria-label="New task"
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void plan();
        }}
        onKeyDown={(e) => pressesPlan(e, () => void plan())}
      >
        <Fields form={form} phone task={task} />
        {problem && <Banner tone="critical" size="compact" body={problem} />}
      </form>
    </div>
  );
}
