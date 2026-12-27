import { AdaptiveMenu, AdaptiveMenuItem, AdaptiveMenuSeparator, IconButton } from "@unicron/ui";
import { useOpenCreate } from "../shell/create";
import { useConversation } from "./conversation-state";
import { ProjectChip } from "./project-picker";
import { useRewrite } from "./rewrite-button";
import { onThisComputer } from "../shell/projects";
import { useViewer } from "../shell/status";

/**
 * The composer's tools row, as the canvas draws it (New chat, page review): `+` first, then the project chip. The
 * row stays short: what used to be its own buttons (Rewrite) lives in the `+` menu (Sean, 2026-11-29).
 */
export function ComposerTools({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <AddMenu />
      {/* Wherever the composer sits on one row (a short screen, an open keyboard, the line size) its width goes to the
          words: the chip waits for the two-row box. */}
      {!compact && (
        <span className="contents short:hidden group-data-[keyboard=open]/frame:hidden">
          <ProjectChip />
        </span>
      )}
    </span>
  );
}

/** `+`: things to add to, or start from, the message. Rewrite works on the draft; a task opens its form, a doc opens empty in the editor. */
function AddMenu() {
  const { session } = useConversation();
  const { can, rewrite } = useRewrite();
  const openCreate = useOpenCreate();
  // Nothing runs a task on the desktop app's own server yet.
  const here = onThisComputer(useViewer());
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
      <AdaptiveMenuItem icon="task" onSelect={() => openCreate("task")}>
        {here ? "Plan a task" : "Start a task"}
      </AdaptiveMenuItem>
      <AdaptiveMenuItem icon="document" onSelect={() => openCreate("doc")}>
        New doc
      </AdaptiveMenuItem>
    </AdaptiveMenu>
  );
}
