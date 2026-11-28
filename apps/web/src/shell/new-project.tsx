import { useState } from "react";
import { FilterChip, FilterChipGroup, TextField } from "@unicron/ui";
import { ProjectResponse } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";
import { OneFieldLayer, useAttempt } from "../chat/list-dialogs";
import { navigate } from "./navigation";
import { projectHref, projectsChanged } from "./projects";

/** What each kind means, in one line (audit G2). A project keeps its kind, so it's picked here. */
const KINDS = [
  { value: "personal", label: "Personal", says: "Any model or connector you've set up." },
  { value: "work", label: "Work", says: "Only models and connectors allowed for work. A project keeps its kind." },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** New project (TH.2): a name and its kind, then Create. It opens the new project; a name in use says so. */
export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("personal");
  const { problem, busy, attempt } = useAttempt(onClose);
  const trimmed = name.trim();
  return (
    <OneFieldLayer
      title="New project"
      changed={name !== ""}
      busy={busy}
      problem={problem}
      saveOff={!trimmed}
      saveReason="A name is needed."
      saveLabel="Create"
      onSave={() =>
        void attempt(async () => {
          const { project } = await apiRequest(ProjectResponse, "/projects", { name: trimmed, partition: kind });
          projectsChanged();
          navigate(projectHref(project, []));
        })
      }
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <TextField label="Name" autoFocus maxLength={120} disabled={busy} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="flex flex-col gap-2">
          <FilterChipGroup label="Kind" value={kind} onValueChange={(next) => next && setKind(next as Kind)}>
            {KINDS.map((k) => (
              <FilterChip key={k.value} value={k.value} disabled={busy}>
                {k.label}
              </FilterChip>
            ))}
          </FilterChipGroup>
          <p aria-live="polite" className="type-body text-muted-foreground">
            {KINDS.find((k) => k.value === kind)!.says}
          </p>
        </div>
      </div>
    </OneFieldLayer>
  );
}
