import { useEffect, useState } from "react";
import { Banner, Button, FloatButton, Icon, ListRow, StatusLabel, Switch, useAppFrame } from "@unicron/ui";
import type { Integration } from "@warpcore/contracts/integrations";
import { FIND_INTEGRATIONS, INTEGRATION_APPROVALS, INTEGRATION_SAFETY, INTEGRATION_UPDATES, settingsPath } from "../../chat/route";
import { DetailChrome } from "../../shell/detail-chrome";
import { counted, meta } from "../../shell/format";
import { goBack, navigate } from "../../shell/navigation";
import { RowChevron, RowGroup } from "../../shell/row-group";
import { sorted, useApprovals } from "./approvals";
import { FindLists } from "./find";
import { accountOf, hosted, useAccounts, useSignIn } from "./accounts";
import { IssueCount } from "./issues";
import { notReady, Tile } from "./shared";
import { changeIntegration, useIntegrations } from "./store";
import { wordsFor } from "../models/words";
import { pausedParts, shortLocation, updatesOf } from "./words";

const FIND = settingsPath("integrations", FIND_INTEGRATIONS);
const SAFETY = settingsPath("integrations", INTEGRATION_SAFETY);

function IntegrationRow({ i, onProblem }: { i: Integration; onProblem: (words: string | null) => void }) {
  const { phone } = useAppFrame();
  const paused = pausedParts(i).length;
  const connections = hosted(i);
  const accounts = useAccounts(connections.length > 0);
  const out = i.on ? connections.find((p) => accountOf(p, accounts) === "out") : undefined;
  const { start, busy, problem, waiting } = useSignIn(i);
  useEffect(() => {
    if (problem) onProblem(problem);
  }, [problem, onProblem]);
  return (
    <>
    <ListRow
      role="listitem"
      size="compact" metaStyle="plain"
      data-integration={i.id}
      leading={<Tile name={i.name} />}
      title={i.name}
      meta={paused && i.on ? <StatusLabel state="needs-you">{`${paused} of ${counted(i.parts.filter((p) => p.on).length, "part")} paused`}</StatusLabel> : out ? <StatusLabel state="needs-you">Signed out</StatusLabel> : i.location ? shortLocation(i.location) : undefined}
      href={settingsPath("integrations", i.id)}
      action={
        phone ? (
          <span className="flex items-center gap-2">
            <IssueCount i={i} />
            <RowChevron />
          </span>
        ) : (
          <span className="flex items-center gap-3">
            <IssueCount i={i} />
            {out && (
              <Button size="sm" aria-label={`Reconnect ${i.name}`} loading={busy !== null} onClick={() => void start(out)}>
                Reconnect
              </Button>
            )}
            <Switch
              aria-label={`Use ${i.name}`}
              checked={i.on}
              onCheckedChange={(on) => {
                onProblem(null);
                changeIntegration(i.id, { on }).catch((err: unknown) => onProblem(wordsFor(err)));
              }}
            />
          </span>
        )
      }
    />
    {waiting}
    </>
  );
}

/** Settings › Integrations (canvas approved 2026-12-27): what's been added, in the order it was. With nothing added, it opens on the lists to add from. */
export function IntegrationsList() {
  const { phone } = useAppFrame();
  const state = useIntegrations();
  const [problem, setProblem] = useState<string | null>(null);
  const approve = useApprovals().data?.waiting ?? [];
  const waiting = notReady(state);
  if (waiting) return waiting;
  const all = state.data!.integrations;
  if (all.length === 0) return <FindLists />;

  const on = all.filter((i) => i.on);
  const off = all.filter((i) => !i.on);
  const updates = updatesOf(on);
  const questions = sorted(approve).question.length;
  // A phone has it in the top bar.
  const add = phone ? undefined : (
    <span className="flex items-center gap-2">
      <Button size="sm" variant="secondary" onClick={() => navigate(SAFETY)}>
        Safety
      </Button>
      <Button size="sm" variant={updates.waiting.length ? "secondary" : "default"} onClick={() => navigate(FIND)}>
        <Icon name="add" />
        Add
      </Button>
    </span>
  );
  return (
    <div className="flex flex-col gap-6">
      {phone && <DetailChrome title="Integrations" back={{ onBack: () => goBack(settingsPath()), label: "Back to Settings" }} actions={
            <>
              <FloatButton size="l" icon="security" label="Safety" onClick={() => navigate(SAFETY)} />
              <FloatButton size="l" icon="add" label="Add an integration" onClick={() => navigate(FIND)} />
            </>
          } />}
      {problem && <Banner tone="critical" size="compact" title="That didn't change" body={problem} />}
      {updates.waiting.length > 0 && (
        <Banner
          tone={updates.decide.length ? "warning" : "info"}
          icon="renew"
          title={counted(updates.waiting.length, "update")}
          body={updates.decide.length ? meta(updates.ready.length > 0 && `${updates.ready.length} ready`, `${updates.decide.length} to decide`) : undefined}
          action={
            <Button size="sm" variant="secondary" onClick={() => navigate(settingsPath("integrations", INTEGRATION_UPDATES))}>
              Review
            </Button>
          }
        />
      )}
      {approve.length > 0 && (
        <Banner
          tone="info"
          icon="security"
          title={`${approve.length} to approve`}
          body={questions ? (questions === 1 ? "1 has a question" : `${questions} have a question`) : undefined}
          action={
            <Button size="sm" variant="secondary" aria-label="Review sources to approve" onClick={() => navigate(settingsPath("integrations", INTEGRATION_APPROVALS))}>
              Review
            </Button>
          }
        />
      )}
      {on.length > 0 && (
        <RowGroup label="On" title="On" action={add}>
          {on.map((i) => (
            <IntegrationRow key={i.id} i={i} onProblem={setProblem} />
          ))}
        </RowGroup>
      )}
      {off.length > 0 && (
        <RowGroup label="Off" title="Off" action={on.length ? undefined : add}>
          {off.map((i) => (
            <IntegrationRow key={i.id} i={i} onProblem={setProblem} />
          ))}
        </RowGroup>
      )}
    </div>
  );
}
