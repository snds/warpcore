import { useEffect, useState } from "react";
import {
  AppFrameColumn,
  AppFrameInset,
  AppFramePageHead,
  Button,
  EmptyState,
  Icon,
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
import { openWorkspaceItem } from "./open-item";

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

/** A row's title, with a sign-in's day in place of "soon". */
const rowTitle = (row: GlanceRow) =>
  row.kind === "signin" && row.endsAt && row.title.endsWith("soon")
    ? row.title.replace("soon", day(row.endsAt))
    : row.title;

/** The computer Synapse runs on, by name. */
export const synapseComputer = (glance: WorkspaceGlance) =>
  glance.devices.find((d) => d.this)?.name ?? "the computer that runs it";

/**
 * One of Synapse's rows (SCR-workspace, "Open an item that needs attention"). One click opens the item in Synapse.
 * Where Synapse isn't (a phone, another computer), the shell offers a fix here instead (./item-offer).
 */
function ForYouRow({
  row,
  glance,
}: {
  row: GlanceRow;
  glance: WorkspaceGlance;
}) {
  const { phone } = useAppFrame();
  const title = rowTitle(row);
  return (
    <ListRow
      role="listitem"
      data-glance={row.kind}
      metaStyle="plain"
      title={title}
      meta={meta(glance.app, row.detail)}
      statusMark={MARK[row.tone]}
      onClick={() =>
        void openWorkspaceItem({
          kind: row.kind,
          title,
          detail: row.detail,
          link: row.link,
        })
      }
      action={phone ? <RowChevron /> : undefined}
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
        <ForYouRow key={row.kind} row={row} glance={glance} />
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
  const { phone } = useAppFrame();
  // Framed as Projects is: the column, a page head with its bar, then the inset groups.
  return (
    <AppFrameColumn aria-label="Workspace" list={!phone}>
      <div data-slot="workspace" className="flex flex-col gap-6 pb-6">
        <AppFramePageHead
          bar
          size={phone ? "md" : "lg"}
          title="Workspace"
          // Upkeep is done in Synapse, on a computer (SCR-workspace, "Go to Synapse for upkeep"). A phone can't open it.
          actions={
            glance && !phone ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  void openWorkspaceItem({
                    kind: "upkeep",
                    title: glance.state.words,
                  })
                }
              >
                <Icon name="launch" size="sm" data-icon="inline-start" />
                Open {glance.app}
              </Button>
            ) : undefined
          }
        />
        <AppFrameInset>
          <div className="flex flex-col gap-8">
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
                    <ForYouRow key={row.kind} row={row} glance={glance} />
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
                    {glance.devices.map((d, i) => (
                      <ListRow
                        key={`${i} ${d.name}`}
                        role="listitem"
                        metaStyle="plain"
                        title={d.name}
                        meta={
                          d.this
                            ? "Runs Synapse"
                            : d.phone
                              ? "Phone"
                              : "Computer"
                        }
                      />
                    ))}
                  </RowGroup>
                )}
              </>
            )}
          </div>
        </AppFrameInset>
      </div>
    </AppFrameColumn>
  );
}
