import { lazy, Suspense, useState, type ComponentProps } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, AdaptiveMenuSeparator, AdaptivePopover, IconButton, Skeleton } from "@unicron/ui";
import { useOpenCreate } from "../shell/create";
import { onThisComputer, useProjects } from "../shell/projects";
import { useViewer } from "../shell/status";
import { useToast } from "../shell/toasts";
import { wordsFor } from "./api";
import { useConversation } from "./conversation-state";
import { ExpertRows, NewExpertChip } from "./new-expert";
import { ProjectChip } from "./project-picker";
import { RepoChip } from "./repo-chip";
import { useRewrite } from "./rewrite-button";
import { toolKey, type Tool } from "./tool-kinds";

// Only the desktop app has it, and it needs what each agent has left first.
const AgentPicker = lazy(() => import("./agent-picker").then((m) => ({ default: m.AgentPicker })));

// Only a chat that has more than its project's needs it, and the list only once it's asked for.
const AddedChip = lazy(() => import("./added-tools").then((m) => ({ default: m.AddedChip })));
const ToolList = lazy(() => import("./tool-list").then((m) => ({ default: m.ToolList })));

/**
 * The composer's tools row, as the canvas draws it (New chat, page review): `+` first, then a picked expert, and the project, repo, and agent chips. The
 * row stays short: what used to be its own buttons (Rewrite) lives in the `+` menu (Sean, 2026-11-29).
 */
export function ComposerTools({ compact = false }: { compact?: boolean }) {
  const { partition, session, added } = useConversation();
  const [picking, setPicking] = useState(false);
  const here = onThisComputer(useViewer());
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <AddMenu picking={picking} setPicking={setPicking} />
      {/* Wherever the composer sits on one row (a short screen, an open keyboard, the line size) its width goes to the
          words: the chip waits for the two-row box. */}
      {!compact && (
        <span className="contents short:hidden group-data-[keyboard=open]/frame:hidden">
          {/* First, since the row scrolls on a phone: a pick has to show. */}
          <NewExpertChip />
          {(added.some((it) => !it.out) || session?.integrations?.some((it) => !it.out)) && (
            <Suspense fallback={null}>
              <AddedChip onAdd={() => setPicking(true)} />
            </Suspense>
          )}
          <ProjectChip />
          <RepoChip />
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

/** The `+` itself. The list of tools opens from it too, in the menu's place. */
function AddButton({ picking, onClose, ...button }: { picking: boolean; onClose: () => void } & Partial<ComponentProps<typeof IconButton>>) {
  const { sessions, projectId, partition, added, addTool, takeOutTool } = useConversation();
  const project = useProjects(sessions).find((it) => it.id === projectId) ?? null;
  const toast = useToast();
  const chosen = new Set(added.filter((it) => it.by === "you" && !it.out).map(toolKey));
  const pick = (tool: Tool) => {
    onClose();
    const { kind, id, name } = tool;
    (chosen.has(toolKey(tool)) ? takeOutTool({ kind, id }) : addTool({ kind, id, name })).catch((err: unknown) => toast("Couldn't change this chat's tools", { description: wordsFor(err) }));
  };
  return (
    <AdaptivePopover open={picking} onOpenChange={(open) => !open && onClose()} title="Add a tool or skill" side="top" align="start" trigger={<IconButton {...button} icon="add" size="icon-sm" label="Add" />}>
      <Suspense fallback={<Skeleton variant="row" />}>
        <ToolList project={project} partition={partition} chosen={chosen} onPick={pick} onClose={onClose} />
      </Suspense>
    </AdaptivePopover>
  );
}

/** `+`: things to add to, or start from, the message. Rewrite works on the draft; a doc opens empty in the editor. */
function AddMenu({ picking, setPicking }: { picking: boolean; setPicking: (open: boolean) => void }) {
  const { session } = useConversation();
  const { can, rewrite } = useRewrite();
  const openCreate = useOpenCreate();
  return (
    <AdaptiveMenu title="Add" side="top" align="start" trigger={<AddButton picking={picking} onClose={() => setPicking(false)} />}>
      <AdaptiveMenuItem icon="tools" onSelect={() => setPicking(true)}>
        Tool or skill
      </AdaptiveMenuItem>
      <AdaptiveMenuSeparator />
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
