import { useEffect, useState } from "react";
import { Banner, Icon, ListRow, Switch } from "@unicron/ui";
import type { ToolsHere } from "@warpcore/contracts/this-computer";
import { RowGroup } from "../shell/row-group";
import type { FoundWorkspace, Home, Platform, SetupHost } from "./host";
import { answering } from "./models";
import { StepPage } from "./step-page";
import { about, named } from "./workspace";

/** What was set, and the way in. */
export function Ready({ host, platform, openAtLogin, home, workspace, serverUrl, onBack }: { host: SetupHost; platform: Platform; openAtLogin: boolean; home: Home; workspace: FoundWorkspace | null; serverUrl: string | null; onBack: () => void }) {
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
  const [models, setModels] = useState<string[] | null>(null);
  const [tools, setTools] = useState<ToolsHere | null>(null);
  const [atLogin, setAtLogin] = useState(openAtLogin);
  const gitHub = tools?.github.accounts.map((it) => it.login).join(", ");
  useEffect(() => {
    if (home !== "here") return;
    // Without an answer the row is left out: nothing here depends on it.
    void Promise.all([host.models.status(), host.models.providers()]).then(([now, { providers }]) => setModels(answering(now, providers)), () => {});
    void host.tools.status().then(setTools, () => {});
  }, [host, home]);
  const open = async () => {
    setState("opening");
    await host.finish(atLogin).catch(() => setState("failed"));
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
        {gitHub && <ListRow role="listitem" metaStyle="plain" title="GitHub" meta={gitHub} leading={<Icon name="git--repo" size={20} />} />}
        {tools?.synapse === "on" && <ListRow role="listitem" metaStyle="plain" title="Synapse" meta="Connected" leading={<Icon name="chart--relationship" size={20} />} />}
      </RowGroup>
      <RowGroup label="Opening">
        <ListRow
          role="listitem"
          metaStyle="plain"
          title={platform === "windows" ? "Open Warpcore when you sign in to Windows" : "Open Warpcore when you log in"}
          action={<Switch aria-label="Open Warpcore at login" checked={atLogin} onCheckedChange={setAtLogin} />}
        />
      </RowGroup>
    </StepPage>
  );
}
