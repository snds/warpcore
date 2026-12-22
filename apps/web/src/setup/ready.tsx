import { useEffect, useState } from "react";
import { Banner, Icon, ListRow } from "@unicron/ui";
import { RowGroup } from "../shell/row-group";
import type { FoundWorkspace, Home, SetupHost } from "./host";
import { answering } from "./models";
import { StepPage } from "./step-page";
import { about, named } from "./workspace";

/** What was set, and the way in. */
export function Ready({ host, home, workspace, serverUrl, onBack }: { host: SetupHost; home: Home; workspace: FoundWorkspace | null; serverUrl: string | null; onBack: () => void }) {
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
  const [models, setModels] = useState<string[] | null>(null);
  useEffect(() => {
    if (home !== "here") return;
    // Without an answer the row is left out: nothing here depends on it.
    void Promise.all([host.models.status(), host.models.providers()]).then(([now, { providers }]) => setModels(answering(now, providers)), () => {});
  }, [host, home]);
  const open = async () => {
    setState("opening");
    await host.finish().catch(() => setState("failed"));
  };
  return (
    <StepPage title="Warpcore is ready" line="Home shows what to try first." onBack={onBack} next={{ label: "Open Warpcore", onClick: () => void open(), busy: state === "opening" }}>
      {state === "failed" && <Banner tone="critical" size="compact" title="Warpcore couldn't open." body="Try again, or report a problem." />}
      <RowGroup label="Set up" title="Set up">
        {home === "server" && serverUrl && (
          <ListRow role="listitem" metaStyle="plain" title="Server" meta={new URL(serverUrl).host} leading={<span className="flex text-success-foreground"><Icon name="checkmark--filled" size={20} /></span>} />
        )}
        {home === "here" && workspace && <ListRow role="listitem" metaStyle="plain" title="Workspace" meta={`${named(workspace)} · ${about(workspace)}`} leading={<Icon name="folder" size={20} />} />}
        {models && <ListRow role="listitem" metaStyle="plain" title="Models" meta={models.join(", ") || "None yet. Chats can't answer until you add one in Settings."} leading={<Icon name="idea" size={20} />} />}
      </RowGroup>
    </StepPage>
  );
}
