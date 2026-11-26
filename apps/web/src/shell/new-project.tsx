import { useState } from "react";
import { TextField } from "@unicron/ui";
import { ProjectResponse } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";
import { OneFieldLayer, useAttempt } from "../chat/list-dialogs";
import { navigate } from "./navigation";
import { projectHref, projectsChanged } from "./projects";

/** New project (TH.2): a name, then Create. It opens the new project. */
export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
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
          const { project } = await apiRequest(ProjectResponse, "/projects", { name: trimmed });
          projectsChanged();
          navigate(projectHref(project, []));
        })
      }
      onClose={onClose}
    >
      <TextField label="Name" autoFocus maxLength={120} disabled={busy} value={name} onChange={(e) => setName(e.target.value)} />
    </OneFieldLayer>
  );
}
