import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, FieldRow, FieldRowAction, ListRow, SectionHeader } from "@unicron/ui";
import { isLocalModel, sourceRisk, type DownloadSourceView, type Session, type UpdateSessionRequest } from "@warpcore/contracts";
import { count, meta, riskWord, counted } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { api } from "../api";
import { aliasLabel } from "../auto-alias";
import { useConversation } from "../conversation-state";
import { ProjectDialog } from "../list-dialogs";
import { projectsIn } from "../list-view";
import { modelName, usd } from "../provenance";
import { settingsPath, SPEND_PATH } from "../route";
import { useChatTasks } from "./data";
import { sourcesForChat } from "./state";

/** Always there, first, as Settings lists it: tasks may always read from npm. */
const NPM: DownloadSourceView = { id: "npm", name: "npm registry", url: "https://registry.npmjs.org/", projects: [], keyHeader: null, createdAt: new Date(0).toISOString() };

/** What Synapse gave the chat's latest task, in a word (Warpcore U-09). */
const SYNAPSE: Record<string, string> = { none: "Nothing matched", locked: "Locked", unreachable: "Not reachable" };

/** `snds/lockdown`, from a repository's address. */
const repoName = (remote: string) => remote.replace(/^[a-z]+:\/\/[^/]+\//i, "").replace(/\.git$/, "");

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** The download sources, read when the tab shows. */
function useSources() {
  const [read, setRead] = useState<{ sources: DownloadSourceView[] | null; failed: boolean }>({ sources: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    api.sources().then(
      (r) => current && setRead({ sources: r.sources, failed: false }),
      () => current && setRead((was) => ({ sources: was.sources, failed: true })),
    );
    return () => {
      current = false;
    };
  }, [attempt]);
  return { ...read, again: useCallback(() => setAttempt((n) => n + 1), []) };
}

function Section({ title, count: shown, action, children }: { title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <SectionHeader title={title} level={3} action={action} />
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

/**
 * The context panel's Envs tab (Warpcore U-09, chat workspace 03 and M4): where this chat runs, as
 * far as the server can say. The model of the last reply (its route first), this chat's project and
 * partition, the repository of its latest task, what Synapse gave that task, and the download sources
 * its tasks may read from. Sections with nothing to show are left out; nothing here is a picker or a switch.
 */
export function EnvsTab({ session }: { session: Session }) {
  const { messages, alias, sessions, changeSession } = useConversation();
  const { tasks } = useChatTasks();
  const { sources, failed, again } = useSources();
  const [changing, setChanging] = useState(false);

  const lastReply = useMemo(() => [...messages].reverse().find((m) => m.role === "assistant" && (m.model || m.alias)), [messages]);
  const cost = useMemo(() => messages.reduce((sum, m) => sum + Number(m.costUsd ?? 0), 0), [messages]);
  const latest = useMemo(() => [...(tasks ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null, [tasks]);
  const shownSources = sources ? [NPM, ...sourcesForChat(sources, session.projectTag)] : null;

  const model = lastReply?.model ?? null;
  const route = model === null ? null : isLocalModel(model) ? "Your desktop" : lastReply?.routing === "fallback" ? "Cloud, as a fallback" : "Cloud";
  const answeredBy = lastReply?.alias ?? alias;
  const context = latest?.context ?? null;
  const change = (id: string, patch: UpdateSessionRequest) => changeSession(id, patch);

  return (
    <div data-tab="envs" className="flex flex-col gap-8">
      {(route || answeredBy || model || lastReply) && (
        <Section title="Model">
          <div className="row-group">
            {route && <FieldRow inset rule="none" label="Route">{route}</FieldRow>}
            {answeredBy && <FieldRow inset rule="none" label="Alias">{aliasLabel(answeredBy)}</FieldRow>}
            {model && <FieldRow inset rule="none" label="Model">{modelName(model)}</FieldRow>}
            {lastReply?.inputTokens != null && <FieldRow inset rule="none" label="Context">{`${lastReply.inputTokens.toLocaleString("en-US")} tokens`}</FieldRow>}
            {lastReply && (
              <FieldRow inset rule="none" label="Cost" action={<FieldRowAction href={SPEND_PATH}>Spend</FieldRowAction>}>
                {usd(cost)}
              </FieldRow>
            )}
          </div>
        </Section>
      )}

      <Section title="This chat">
        <div className="row-group">
          <FieldRow inset rule="none" label="Project" action={<FieldRowAction onClick={() => setChanging(true)}>Change</FieldRowAction>}>
            {session.projectTag ?? "None"}
          </FieldRow>
          {session.partition === "work" && <FieldRow inset rule="none" label="Work">Stays on your desktop</FieldRow>}
        </div>
      </Section>

      {latest?.repo && (
        <Section title="Repository">
          <div role="list" aria-label="Repository" className="row-group">
            <ListRow role="listitem" metaStyle="plain" title={repoName(latest.repo.remote)} meta={latest.repo.baseRef} />
          </div>
          <p className="pt-2 type-caption text-text-secondary">From this chat's latest task.</p>
        </Section>
      )}

      {context && (
        <Section title="Workspace">
          <div className="row-group">
            <FieldRow inset rule="none" label="Synapse">{context.state === "attached" ? meta("Attached", `${counted(context.files.length, "file")}`) : SYNAPSE[context.state]}</FieldRow>
          </div>
        </Section>
      )}

      <Section
        title="Download sources"
        action={
          <Button variant="ghost" size="sm" onClick={() => navigate(settingsPath("tasks"))}>
            Manage
          </Button>
        }
      >
        {shownSources ? (
          <div role="list" aria-label="Download sources" className="row-group">
            {shownSources.map((source) => (
              <ListRow key={source.id} role="listitem" data-source={source.id} size="compact" metaStyle="plain" title={source.name} meta={hostOf(source.url)} status={riskWord(sourceRisk(source))} />
            ))}
          </div>
        ) : failed ? (
          <p role="alert" className="type-caption text-critical-text">
            Download sources couldn't be loaded.{" "}
            <Button variant="link" size="xs" onClick={again}>
              Try again
            </Button>
          </p>
        ) : null}
      </Section>

      {changing && <ProjectDialog session={session} projects={projectsIn(sessions)} onClose={() => setChanging(false)} onChange={change} />}
    </div>
  );
}
