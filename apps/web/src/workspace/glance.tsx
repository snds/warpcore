import { useEffect, useState } from "react";
import {
  AppFramePageHead,
  EmptyState,
  ListRow,
  useAppFrame,
  type ListRowStatusMark,
} from "@unicron/ui";
import {
  WorkspaceGlanceResponse,
  type GlanceRow,
  type WorkspaceGlance,
} from "@warpcore/contracts";
import { apiRequest } from "../chat/api";
import { WORKSPACE_PATH } from "../chat/route";
import { meta } from "../shell/format";
import { RowChevron, RowGroup } from "../shell/row-group";

/** Read again every few minutes: Synapse checks on its own schedule, not by the second. */
const EVERY_MS = 5 * 60_000;

let kept: WorkspaceGlance | null = null;

/**
 * Synapse tray design G13 (D3): Synapse's glance, when it's set up for this server and the viewer is its owner. Kept
 * between visits so Home doesn't redraw. Null hides everything: Warpcore alone shows nothing of Synapse.
 */
export function useGlance(): WorkspaceGlance | null {
  const [glance, setGlance] = useState(kept);
  useEffect(() => {
    let live = true;
    const read = () =>
      apiRequest(WorkspaceGlanceResponse, "/workspace/glance").then(
        (r) => {
          kept = r.glance;
          if (live) setGlance(r.glance);
        },
        () => {},
      );
    void read();
    const timer = setInterval(read, EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  return glance;
}

const MARK: Record<GlanceRow["tone"], ListRowStatusMark | undefined> = {
  urgent: { icon: "warning--alt", label: "Needs a fix", tone: "critical" },
  review: { icon: "warning--alt", label: "For you", tone: "needs-you" },
  quiet: undefined,
};

/** A sign-in's day, on this device's clock: `Dec 25`. */
const day = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

/** One of Synapse's rows. Each is done on a computer, so a row says where and opens nothing. */
function ForYouRow({ row, app }: { row: GlanceRow; app: string }) {
  const title =
    row.kind === "signin" && row.endsAt && row.title.endsWith("soon")
      ? row.title.replace("soon", day(row.endsAt))
      : row.title;
  return (
    <ListRow
      role="listitem"
      data-glance={row.kind}
      metaStyle="plain"
      title={title}
      meta={meta(app, row.detail)}
      statusMark={MARK[row.tone]}
    />
  );
}

/**
 * Home's part (the tray canvas, Phone, "Together: Warpcore Home"): Synapse's items join For you, and the Workspace row
 * opens its section.
 */
export function WorkspaceOnHome() {
  const glance = useGlance();
  const { phone } = useAppFrame();
  if (!glance) return null;
  return (
    <RowGroup label="Workspace" title="Workspace" data-slot="home-workspace">
      {glance.forYou.map((row) => (
        <ForYouRow key={row.kind} row={row} app={glance.app} />
      ))}
      <ListRow
        role="listitem"
        data-glance="workspace"
        metaStyle="plain"
        href={WORKSPACE_PATH}
        title={glance.state.words}
        meta={meta(glance.app, glance.workspace)}
        statusMark={glance.state.dot ? MARK[glance.state.dot] : undefined}
        action={phone ? <RowChevron /> : undefined}
      />
    </RowGroup>
  );
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** The Workspace section (canvas, "Together: Workspace"): its state, what was handled today, and its devices. */
export function WorkspacePage() {
  const glance = useGlance();
  return (
    <div
      data-slot="workspace"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
    >
      <AppFramePageHead size="phone" title="Workspace" />
      <div className="flex w-full flex-col gap-6 px-3 pt-4 pb-8">
        {!glance ? (
          <EmptyState
            align="centred"
            icon="data--base"
            title="Synapse isn't connected"
            body="Connect it in Settings, Connectors, to see your workspace here."
          />
        ) : (
          <>
            <RowGroup label="State">
              <ListRow
                role="listitem"
                metaStyle="plain"
                title={glance.state.words}
                meta={meta(glance.app, glance.workspace)}
                statusMark={
                  glance.state.dot ? MARK[glance.state.dot] : undefined
                }
              />
              {glance.forYou.map((row) => (
                <ForYouRow key={row.kind} row={row} app={glance.app} />
              ))}
            </RowGroup>
            {!glance.locked && (
              <RowGroup label="Handled today" title="Handled today">
                <ListRow
                  role="listitem"
                  metaStyle="plain"
                  title={
                    glance.handled
                      ? `Handled ${plural(glance.handled, "thing", "things")}`
                      : "Nothing yet"
                  }
                  meta={`${glance.app} keeps things tidy on its own`}
                />
              </RowGroup>
            )}
            {glance.devices.length > 0 && (
              <RowGroup label="Devices" title="Devices">
                {glance.devices.map((d) => (
                  <ListRow
                    key={d.name}
                    role="listitem"
                    metaStyle="plain"
                    title={d.name}
                    meta={
                      d.this ? "Runs Synapse" : d.phone ? "Phone" : "Computer"
                    }
                  />
                ))}
              </RowGroup>
            )}
          </>
        )}
      </div>
    </div>
  );
}
