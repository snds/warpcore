import { lazy, Suspense } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, AdaptiveMenuSeparator, IconButton } from "@unicron/ui";
import { useOpenCreate } from "../shell/create";
import { onThisComputer } from "../shell/projects";
import { useViewer } from "../shell/status";
import { useConversation } from "./conversation-state";
import { ExpertRows, NewExpertChip } from "./new-expert";
import { ProjectChip } from "./project-picker";
import { RepoChip } from "./repo-chip";
import { useRewrite } from "./rewrite-button";

// Only the desktop app has it, and it needs what each agent has left first.
const AgentPicker = lazy(() => import("./agent-picker").then((m) => ({ default: m.AgentPicker })));

// Only a chat that has used an integration needs it.
const LoadedChip = lazy(() => import("./loaded-chip").then((m) => ({ default: m.LoadedChip })));

/**
 * The composer's tools row, as the canvas draws it (New chat, page review): `+` first, then a picked expert, and the project, repo, and agent chips. The
 * row stays short: what used to be its own buttons (Rewrite) lives in the `+` menu (Sean, 2026-11-29).
 */
export function ComposerTools({ compact = false }: { compact?: boolean }) {
  const { partition, session } = useConversation();
  const here = onThisComputer(useViewer());
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <AddMenu />
      {/* Wherever the composer sits on one row (a short screen, an open keyboard, the line size) its width goes to the
          words: the chip waits for the two-row box. */}
      {!compact && (
        <span className="contents short:hidden group-data-[keyboard=open]/frame:hidden">
          {/* First, since the row scrolls on a phone: a pick has to show. */}
          <NewExpertChip />
          <ProjectChip />
          <RepoChip />
          {session?.integrations?.some((it) => !it.out) && (
            <Suspense fallback={null}>
              <LoadedChip />
            </Suspense>
          )}
          {here && partition !== "work" && (
            <Suspense fallback={null}>
              <AgentPicker />
            </Suspense>
          )}
        </span>
      )}
    </span>
  );
}

/** `+`: things to add to, or start from, the message. Rewrite works on the draft; a doc opens empty in the editor. */
function AddMenu() {
  const { session } = useConversation();
  const { can, rewrite } = useRewrite();
  const openCreate = useOpenCreate();
  return (
    <AdaptiveMenu title="Add" side="top" align="start" trigger={<IconButton icon="add" size="icon-sm" label="Add" />}>
      {session && (
        <>
          <AdaptiveMenuItem icon="text--creation" disabled={!can} onSelect={() => void rewrite()}>
            Rewrite my draft
          </AdaptiveMenuItem>
          <AdaptiveMenuSeparator />
        </>
      )}
      <AdaptiveMenuItem icon="document" onSelect={() => openCreate("doc")}>
        New doc
      </AdaptiveMenuItem>
      {!session && (
        <>
          <AdaptiveMenuSeparator />
          <ExpertRows label="Expert" />
        </>
      )}
    </AdaptiveMenu>
  );
}
