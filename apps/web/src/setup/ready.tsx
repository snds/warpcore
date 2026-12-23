import { useEffect, useState } from "react";
import { Banner, Icon, ListRow, Switch } from "@unicron/ui";
import type { ThisComputer, ToolsHere } from "@warpcore/contracts/this-computer";
import { RowGroup } from "../shell/row-group";
import type { FoundWorkspace, Home, Platform, SetupHost } from "./host";
import { HELPER_POLL_MS, helperComing } from "../settings/models/helper-words";
import { answering, HELPER_ICON, HelperRow, PLACE } from "./models";
import { StepPage } from "./step-page";
import { about, named } from "./workspace";

/** What was set, and the way in. */
export function Ready({ host, platform, openAtLogin, home, workspace, serverUrl, onBack }: { host: SetupHost; platform: Platform; openAtLogin: boolean; home: Home; workspace: FoundWorkspace | null; serverUrl: string | null; onBack: () => void }) {
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
  const [models, setModels] = useState<string[] | null>(null);
  const [helper, setHelper] = useState<ThisComputer["helper"] | null>(null);
  const [tools, setTools] = useState<ToolsHere | null>(null);
  const [server, setServer] = useState<string | null>(null);
  const [atLogin, setAtLogin] = useState(openAtLogin);
  const gitHub = tools?.github.accounts.map((it) => it.login).join(", ");
  useEffect(() => {
    if (home !== "here") return;
    // Without an answer the row is left out: nothing here depends on it.
    void Promise.all([host.models.status(), host.models.providers()]).then(
      ([now, { providers }]) => {
        setModels(answering(now, providers));
        setHelper(now.helper);
      },
      () => {},
    );
    void host.server.status().then((now) => setServer(now.state === "on" && now.url ? new URL(now.url).host : null), () => {});
    void host.tools.status().then(setTools, () => {});
  }, [host, home]);
  const coming = home === "here" && helper !== null && helperComing(helper);
  useEffect(() => {
    if (!coming) return;
    const timer = setInterval(() => void host.models.status().then((now) => setHelper(now.helper), () => {}), HELPER_POLL_MS);
    return () => clearInterval(timer);
  }, [coming, host]);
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
        {/* Once it's here there is nothing to say about it. */}
        {coming && <HelperRow leading={<Icon name={HELPER_ICON} size={20} />} helper={helper} place={PLACE[platform]} onRetry={() => void host.models.helper().then((now) => setHelper(now.helper), () => {})} />}
        {gitHub && <ListRow role="listitem" metaStyle="plain" title="GitHub" meta={gitHub} leading={<Icon name="git--repo" size={20} />} />}
        {server && <ListRow role="listitem" metaStyle="plain" title="Your server" meta={server} leading={<Icon name="bare-metal-server" size={20} />} />}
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
