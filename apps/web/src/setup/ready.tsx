import { useState } from "react";
import { Banner, Icon, ListRow } from "@unicron/ui";
import { RowGroup } from "../shell/row-group";
import type { Home, SetupHost } from "./host";
import { StepPage } from "./step-page";

/** What was set, and the way in. */
export function Ready({ host, home, serverUrl, onBack }: { host: SetupHost; home: Home; serverUrl: string | null; onBack: () => void }) {
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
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
      </RowGroup>
    </StepPage>
  );
}
