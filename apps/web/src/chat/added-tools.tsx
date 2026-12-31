import { useState, type ReactNode } from "react";
import { AdaptivePopover, AskRow, Banner, Button, Chip, ChipRemove, FilterChip, Icon, IconButton, ListRow } from "@unicron/ui";
import type { AddedTool, Session } from "@warpcore/contracts";
import { NOT_NOW } from "@warpcore/contracts/question";
import { useAccountSignIn } from "../settings/connectors/parts";
import { useApps } from "../settings/connectors/store";
import { useIntegrations } from "../settings/integrations/store";
import { useProjects } from "../shell/projects";
import { useToast, useUndoToast } from "../shell/toasts";
import { wordsFor } from "./api";
import { useConversation } from "./conversation-state";
import { settingsPath } from "./route";
import { TOOL_ICONS, toolKey } from "./tool-kinds";
import { appIsHere, giveProject, useTools } from "./tool-store";

type Shown = Pick<AddedTool, "kind" | "id" | "name" | "by">;

/** What the chat has besides its project's: what the person put there, and what its agent found and used. */
export function shownTools(added: readonly AddedTool[], integrations: Session["integrations"]): Shown[] {
  const mine = added.filter((it) => !it.out);
  return [...mine, ...(integrations ?? []).filter((it) => !it.out && !mine.some((one) => one.kind === "integration" && one.id === it.id)).map((it) => ({ kind: "integration" as const, id: it.id, name: it.name, by: "agent" as const }))];
}

/** Takes one out, with Undo. */
function useTakeOut() {
  const { session, changeSession, addTool, takeOutTool } = useConversation();
  const toast = useToast();
  const undoToast = useUndoToast();
  const failed = (err: unknown) => toast("Couldn't change this chat's tools", { description: wordsFor(err) });
  return async (it: Shown) => {
    // An integration a reply used is left out by its own switch, and stays out until the person asks for it.
    const used = it.kind === "integration" && session?.integrations?.some((one) => one.id === it.id && !one.out);
    const out = async () => {
      if (it.by === "you") await takeOutTool(it);
      if (session && used) await changeSession(session.id, { integration: { id: it.id, out: true } });
      else if (it.by === "agent") await takeOutTool(it);
    };
    const back = async () => {
      if (it.by === "you") await addTool(it);
      else if (session && used) await changeSession(session.id, { integration: { id: it.id, out: false } });
      else await addTool(it);
    };
    try {
      await out();
      undoToast({ what: `${it.name} taken out of this chat`, undo: () => void back().catch(failed) });
    } catch (err) {
      failed(err);
    }
  };
}

/** In the composer's row: one by its name, or how many there are and a list of them. */
export function AddedChip({ onAdd }: { onAdd: () => void }) {
  const { session, added } = useConversation();
  const takeOut = useTakeOut();
  const [open, setOpen] = useState(false);
  const shown = shownTools(added, session?.integrations);
  const [only] = shown;
  if (!only) return null;
  if (shown.length === 1)
    return (
      <span className="shrink-0">
        <Chip variant="secondary" data-added-chip="">
          <Icon name={TOOL_ICONS[only.kind]} size="sm" />
          <span className="max-w-32 truncate">{only.name}</span>
          <ChipRemove label={`Take out ${only.name}`} onClick={() => void takeOut(only)} />
        </Chip>
      </span>
    );
  return (
    <AdaptivePopover
      open={open}
      onOpenChange={setOpen}
      title="In this chat"
      side="top"
      align="start"
      trigger={
        <FilterChip kind="trigger" icon="tools" keepCase data-added-chip="" aria-label={`${shown.length} added: ${shown.map((it) => it.name).join(", ")}`}>
          {`${shown.length} added`}
        </FilterChip>
      }
    >
      <div role="list" aria-label="In this chat">
        {shown.map((it) => (
          <ListRow
            key={toolKey(it)}
            role="listitem"
            size="compact"
            leading={<Icon name={TOOL_ICONS[it.kind]} tone="muted" />}
            title={it.name}
            detail={it.by === "you" ? "You added it" : "The agent found it"}
            href={it.kind === "integration" ? settingsPath("integrations", it.id) : undefined}
            action={
              <Button
                variant="outline"
                size="sm"
                aria-label={`Take out ${it.name}`}
                onClick={() => {
                  // Closed first: on a phone the sheet would cover Undo.
                  setOpen(false);
                  void takeOut(it);
                }}
              >
                Take out
              </Button>
            }
          />
        ))}
      </div>
      <div className="rule-t p-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setOpen(false);
            onAdd();
          }}
        >
          <Icon name="add" />
          Tool or skill
        </Button>
      </div>
    </AdaptivePopover>
  );
}

/** Over the message box: a signed-out app the person just put in, or the way to give the whole project what this chat has. */
export function AddedNote() {
  const { session, added } = useConversation();
  const mine = added.filter((it) => it.by === "you" && !it.out);
  return session && mine.length > 0 ? <Notes key={session.id} mine={mine} session={session} /> : null;
}

/** What the person closed the offer for, until the app is opened again. */
const closed = new Set<string>();

function Notes({ mine, session }: { mine: AddedTool[]; session: Session }) {
  const { sessions, takeOutTool } = useConversation();
  const project = useProjects(sessions).find((it) => it.id === session.projectId) ?? null;
  const tools = useTools(project, session.partition);
  const apps = useApps();
  const integrations = useIntegrations();
  const signIn = useAccountSignIn(() => {}, { chat: session.id });
  const [, hush] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const world = apps && "apps" in apps ? apps : null;
  const toolOf = (it: AddedTool) => tools?.find((one) => toolKey(one) === toolKey(it));
  const wrong = problem ?? signIn.problem;
  const box = (children: ReactNode) => (
    <div data-added-note="" aria-busy={busy || signIn.busy || undefined} className="rule-box mb-3 min-w-0 overflow-hidden rounded-lg">
      {children}
      {wrong && <Banner tone="critical" size="compact" title="That didn't change" body={wrong} />}
      {signIn.waiting}
    </div>
  );

  const out = mine.find((it) => toolOf(it)?.signedOut);
  const app = out && world?.apps.find((it) => it.url === out.id);
  if (out && app) {
    const account = appIsHere(app, world!.choices, session.projectId ?? null).account ?? app.accounts.find((it) => it.enabled);
    return box(<AskRow question={`${app.name} is signed out`} choices={[{ label: "Reconnect", recommended: true }, { label: NOT_NOW }]} onChoose={(label) => (label === NOT_NOW ? void takeOutTool(out).catch((err: unknown) => setProblem(wordsFor(err))) : !signIn.busy && void signIn.start(app, account))} />);
  }

  const key = (it: AddedTool) => `${session.id} ${toolKey(it)}`;
  const lone = project && [...mine].reverse().find((it) => toolOf(it)?.here === false && !closed.has(key(it)));
  if (!lone || !project) return null;
  const give = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await giveProject(lone, project, { apps: world?.apps ?? [], choices: world?.choices ?? [], integrations: integrations.data?.integrations ?? [] });
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  return box(
    <div className="flex min-w-0 items-center gap-2 px-3 py-2">
      <Icon name={TOOL_ICONS[lone.kind]} size="sm" />
      <p role="status" className="min-w-0 flex-1 truncate type-ui">{`${lone.name} is in this chat`}</p>
      <Button size="sm" variant="secondary" loading={busy} onClick={() => void give()}>
        {`Add to ${project.name}`}
      </Button>
      <IconButton
        icon="close"
        size="icon-sm"
        label={`Keep ${lone.name} in this chat only`}
        onClick={() => {
          closed.add(key(lone));
          hush((n) => n + 1);
        }}
      />
    </div>,
  );
}
