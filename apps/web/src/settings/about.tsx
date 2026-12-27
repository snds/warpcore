import { useState } from "react";
import { FieldRow, FieldRowAction, SectionHeader, useAppFrame } from "@unicron/ui";
import { thisVersion } from "../shell/new-version";
import { ServerUpdates } from "./server-updates";

/**
 * About (Warpcore U-25; decisions §3 renames Updates): which version runs, and taking a new one.
 *
 * - "This app": Version, with Reload app; "New version ready" while a newer build is on offer (the
 *   same mark shows on the way into Settings, never a toast or a banner). Whether it updates by itself
 *   is in General.
 * - "Server", for its owners only: the one-click updates of decision D12 (./server-updates.tsx).
 */
export function AboutSettings({ newerBuild }: { newerBuild: string | null }) {
  const { phone } = useAppFrame();
  // The server's version, for its owners; this page's build otherwise.
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const version = serverVersion ?? thisVersion() ?? "Development build";
  const size = phone ? "stacked" : "default";

  return (
    <div className="flex flex-col gap-8">
      <div>
        <SectionHeader title="This app" level={3} />
        <FieldRow size={size} label="Version" action={<FieldRowAction onClick={() => window.location.reload()}>Reload app</FieldRowAction>}>
          {newerBuild ? "New version ready" : version}
        </FieldRow>
      </div>
      <ServerUpdates onVersion={setServerVersion} />
    </div>
  );
}
