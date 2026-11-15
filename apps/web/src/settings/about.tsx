import { useState } from "react";
import { FieldRow, FieldRowAction, SectionHeader, ToggleRow, useAppFrame } from "@unicron/ui";
import { readAutoUpdate, saveAutoUpdate, thisVersion } from "../shell/new-version";
import { ServerUpdates } from "./server-updates";

/**
 * About (Warpcore U-25; decisions §3 renames Updates): which version runs, and taking a new one.
 *
 * - "This app": Version, with Reload app; "New version ready" while a newer build is on offer (the
 *   same mark shows on the way into Settings, never a toast or a banner). Update automatically decides
 *   whether the app reloads by itself when the person comes back (departure 6.4.4 keeps its name).
 * - "Server", for its owners only: the one-click updates of decision D12 (./server-updates.tsx).
 */
export function AboutSettings({ newerBuild }: { newerBuild: string | null }) {
  const { phone } = useAppFrame();
  const [auto, setAuto] = useState(readAutoUpdate);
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
        <ToggleRow
          label="Update automatically"
          description="Loads a new version when you come back, unless you're typing."
          checked={auto}
          onCheckedChange={(on: boolean) => {
            setAuto(on);
            saveAutoUpdate(on);
          }}
        />
      </div>
      <ServerUpdates onVersion={setServerVersion} />
    </div>
  );
}
