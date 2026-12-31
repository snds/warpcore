import { useEffect, useState } from "react";
import { AppFrameColumn, AppFrameInset, StatusLabel, useAppFrame, Banner, Button, EmptyState, Icon, ListRow, SectionHeader, Skeleton } from "@unicron/ui";
import { isLocalModel, type AliasInfo, type FoundComputer, type ProviderInfo } from "@warpcore/contracts";
import { ThisComputer } from "@warpcore/contracts/this-computer";
import { api, apiRequest } from "../../chat/api";
import { onThisComputer } from "../../shell/projects";
import { useViewer } from "../../shell/status";
import { HELPER_POLL_MS, helperComing, helperLine, helperShare } from "./helper-words";
import { modelName } from "../../chat/provenance";
import { useConversation } from "../../chat/conversation-state";
import { HELPER_PAGE, settingsPath } from "../../chat/route";
import { DetailChrome } from "../../shell/detail-chrome";
import { goBack, navigate, useRoute } from "../../shell/navigation";
import { useToast } from "../../shell/toasts";
import { openSignIn } from "../../shell/open-sign-in";
import { takeSignInOutcome } from "../open-settings";
import { AddEndpoint } from "./add-endpoint";
import { AddProvider, type EndpointKind } from "./add-provider";
import { LookForComputers } from "./look-for-computers";
import { ProviderDetail } from "./provider-detail";
import { AgentOrder } from "./agent-order";
import { NotConnected } from "./not-connected";
import { JobGroupOrder, movable } from "./job-group-order";
import { RowChevron } from "../../shell/row-group";
import { applyProviders, loadProviders, useProviders } from "./providers-store";
import { aliasLabel } from "../../chat/auto-alias";
import { aliasesOf, CAPTION, chainOf, GROUP_ORDER, GROUP_WORDS, groupOf, providerMeta, READ_ONLY, rowName, SIGN_IN_FAILED, SIGNED_IN, TRAINS, wordsFor } from "./words";

const MODELS = settingsPath("models");
const ADD_ID = "add-provider";
const rowId = (id: string) => `provider-row-${id}`;

/** The provider a detail was open for, so focus goes back to its row once it closes, here or after a pushed screen. */
let returnTo: string | null = null;
/** The toast for a finished sign-in is raised once, however often the section is drawn. */
let announced = false;

/** The provider the address names: `/settings/models/<id>`. */
export function useProviderAddress(): string | null {
  const route = useRoute();
  return route.kind === "settings" && route.section === "models" ? route.item : null;
}

/** Back to the list; the browser's Back when the detail was pushed from it. */
export const closeProvider = (id: string) => {
  returnTo = id;
  goBack(MODELS);
};

function ProviderRow({ provider, canEdit }: { provider: ProviderInfo; canEdit: boolean }) {
  return (
    <ListRow
      render={<li />}
      data-provider={provider.id}
      data-plan={provider.plan}
      title={provider.label}
      meta={providerMeta(provider)}
      detail={provider.trains ? TRAINS : undefined}
      status={<StatusLabel state={provider.connected ? "done" : "idle"}>{provider.connected ? "Connected" : "Not connected"}</StatusLabel>}
      onClick={() => navigate(settingsPath("models", provider.id))}
      mainRender={<span id={rowId(provider.id)} aria-label={rowName(provider, canEdit)} />}
    />
  );
}

/**
 * Built in › Helper model (held-back item, 2026-11-30). The helper is the small model Warpcore keeps for its
 * own background jobs, separate from providers: nothing to edit or disconnect. The desktop app brings its own. A server
 * borrows the desktop's General model, local only, so a sleeping desktop pauses briefs and suggestions
 * rather than sending them to the cloud. The row says which, in place.
 */
export function HelperRow({ general }: { general: AliasInfo | undefined }) {
  const here = onThisComputer(useViewer());
  const [helper, setHelper] = useState<ThisComputer["helper"] | null>(null);
  const [asked, setAsked] = useState(0);
  const coming = helper !== null && helperComing(helper);
  useEffect(() => {
    if (!here) return;
    let left = false;
    // Without an answer the row keeps what it said.
    const look = () => void apiRequest(ThisComputer, "/this-computer").then((now) => !left && setHelper(now.helper), () => {});
    look();
    const timer = coming ? setInterval(look, HELPER_POLL_MS) : undefined;
    return () => {
      left = true;
      clearInterval(timer);
    };
  }, [here, coming, asked]);
  if (here && !helper) return null;
  if (helper && helper.state !== "missing") {
    return (
      <div data-built-in="" className="pt-6">
        <SectionHeader title="Built in" level={3} />
        <ul role="list" className="row-group">
          <ListRow
            render={<li />}
            data-helper-model=""
            leading={<Icon name="locked" tone="muted" />}
            title="Helper model"
            href={settingsPath("models", HELPER_PAGE)}
            meta={helperLine(helper)}
            status={helper.state === "no-space" ? undefined : <StatusLabel state={helper.state === "ready" ? "done" : "idle"}>{helper.state === "ready" ? "Ready" : helper.state === "off" ? "Off" : helper.state === "paused" ? "Paused" : `${helperShare(helper)}%`}</StatusLabel>}
            action={
              helper.state === "no-space" ? (
                <Button variant="secondary" size="sm" onClick={() => void apiRequest(ThisComputer, "/this-computer/helper", {}).then((now) => setHelper(now.helper), () => setAsked(asked + 1))}>
                  Try again
                </Button>
              ) : undefined
            }
          />
        </ul>
      </div>
    );
  }
  const local = general && isLocalModel(general.model) ? modelName(general.model) : null;
  return (
    <div data-built-in="" className="pt-6">
      <SectionHeader title="Built in" level={3} />
      <ul role="list" className="row-group">
        <ListRow
          render={<li />}
          data-helper-model=""
          leading={<Icon name="locked" tone="muted" />}
          title="Helper model"
          href={settingsPath("models", HELPER_PAGE)}
          meta={local ? `Your desktop's ${local} writes briefs and suggests projects. Nothing is sent to the cloud.` : "To get briefs and project suggestions, add a model on your computer."}
          status={<StatusLabel state={local ? "done" : "idle"}>{local ? "On your desktop" : "Not set up"}</StatusLabel>}
        />
      </ul>
    </div>
  );
}

/**
 * The Models section (Warpcore U-22): every provider as a row in its group (your computers, accounts,
 * then free cloud), its plan, the models it backs and whether it's connected; the detail opens over the list at the provider's own address. Removed
 * providers can be added back; Add provider (one picker for every kind) and Restore defaults sit under the lists. Someone who
 * isn't an owner opens each one read only. Back from OpenRouter's sign-in, a toast says so, or a
 * banner offers another go.
 */
export function ProviderSettings() {
  const { data, failed } = useProviders();
  const { refreshAliases, aliases } = useConversation();
  const toast = useToast();
  // On one computer the agents are used in one order, each within its own limits. A server's gateway has job groups and caps.
  const here = onThisComputer(useViewer());
  const open = useProviderAddress();
  const [outcome] = useState(takeSignInOutcome);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState<EndpointKind | null>(null);
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<FoundComputer | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [ordering, setOrdering] = useState<string | null>(null);
  const orderable = (info: { alias: string; model: string; fallback: string; description: string }) => !!data?.canEdit && movable(data, info).length > 1;

  useEffect(() => {
    void loadProviders();
  }, []);

  useEffect(() => {
    if (outcome !== "connected" || announced) return;
    announced = true;
    toast(SIGNED_IN);
  }, [outcome, toast]);

  // Focus goes back to the row a detail was opened from.
  useEffect(() => {
    if (open || !returnTo || !data) return;
    const id = returnTo;
    returnTo = null;
    requestAnimationFrame(() => (document.getElementById(rowId(id)) ?? document.getElementById(ADD_ID))?.focus());
  }, [open, data]);

  const shown = open && data ? data.providers.find((p) => p.id === open) : undefined;
  // An address for a provider that isn't listed (removed, or never there): the list.
  useEffect(() => {
    if (open && data && !shown) navigate(MODELS, { replace: true });
  }, [open, data, shown]);

  const act = (work: () => Promise<Parameters<typeof applyProviders>[0]>) => {
    setBusy(true);
    setActionError(null);
    work().then(
      (next) => {
        applyProviders(next);
        void refreshAliases();
        setBusy(false);
      },
      (err: unknown) => {
        setActionError(wordsFor(err));
        setBusy(false);
      },
    );
  };

  const signInAgain = async () => {
    setSignInError(null);
    try {
      await openSignIn(await api.startOpenRouterSignIn());
    } catch (err) {
      setSignInError(wordsFor(err));
    }
  };

  const tryAgain = (
    <Button variant="secondary" size="sm" onClick={() => void loadProviders()}>
      Try again
    </Button>
  );

  // On a phone each group is a rounded card, as every phone list is (page review, shared fix 2).
  const { phone } = useAppFrame();
  // Rounded groups on every size, as every list (visual QA, 2026-11-29).
  const list = "row-group";

  return (
    <section aria-label="Model providers" className="flex flex-col">
      {/* A phone drops the intro line: the page's own subtitle already says it (page review, Providers on a phone). */}
      {!phone && <p className="type-caption pb-2 text-text-secondary">{CAPTION}</p>}
      {data && !data.canEdit && <p className="type-caption pb-2 text-text-secondary">{READ_ONLY}</p>}
      {outcome === "failed" && (
        <Banner
          tone="critical"
          title={SIGN_IN_FAILED}
          body={signInError ?? undefined}
          action={
            <Button variant="secondary" size="sm" onClick={() => void signInAgain()}>
              Try again
            </Button>
          }
        />
      )}
      {failed && data && <Banner tone="critical" title={failed} action={tryAgain} />}
      {failed && !data && <EmptyState tone="critical" title="Couldn't load the providers" body={failed} action={tryAgain} />}
      {!data && !failed && (
        <div aria-label="Loading providers" className="flex flex-col gap-5 pt-4">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </div>
      )}
      {data && (
        <>
          {here && aliases && <AgentOrder providers={data.providers} aliases={aliases} />}
          {here && <NotConnected providers={data.providers} canEdit={data.canEdit} />}
          <div className="flex flex-col gap-6">
            {(here ? [] : GROUP_ORDER).map((group) => {
              const rows = data.providers.filter((p) => groupOf(p) === group);
              if (rows.length === 0) return null;
              return (
                <div key={group} data-provider-group={group}>
                  <SectionHeader title={GROUP_WORDS[group]} level={3} />
                  <ul role="list" className={list}>
                    {rows.map((provider) => (
                      <ProviderRow key={provider.id} provider={provider} canEdit={data.canEdit} />
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          {aliases && <HelperRow general={aliases.find((a) => a.alias === "general")} />}
          {!here && (aliases ?? []).length > 0 && (
            <div data-job-groups className="pt-6">
              <SectionHeader title="Job groups" level={3} />
              <ul role="list" className={list}>
                {(aliases ?? []).map((info) => (
                  <ListRow
                    key={info.alias}
                    render={<li />}
                    data-job-group={info.alias}
                    title={aliasLabel(info.alias)}
                    meta={chainOf(info, data.providers).join(", then ")}
                    // Only a group with two or more providers to put in order opens: Edit on a desktop, the row on a phone (page review canvas).
                    onClick={orderable(info) && phone ? () => setOrdering(info.alias) : undefined}
                    mainRender={orderable(info) && phone ? <span id={`job-group-${info.alias}`} aria-label={`Edit ${aliasLabel(info.alias)}`} /> : undefined}
                    action={
                      !orderable(info) ? undefined : phone ? (
                        <RowChevron />
                      ) : (
                        <Button id={`job-group-${info.alias}`} variant="secondary" size="sm" aria-label={`Edit ${aliasLabel(info.alias)}`} onClick={() => setOrdering(info.alias)}>
                          Edit
                        </Button>
                      )
                    }
                  />
                ))}
              </ul>
            </div>
          )}
          {data.canEdit && data.hidden.length > 0 && (
            <div className="pt-6">
              <SectionHeader title="Removed" level={3} />
              <ul role="list" className={list}>
                {data.hidden.map((p) => (
                  <ListRow
                    key={p.id}
                    render={<li />}
                    data-hidden-provider={p.id}
                    title={p.label}
                    action={
                      <Button variant="ghost" size="sm" disabled={busy} aria-label={`Add back ${p.label}`} onClick={() => act(() => api.restoreProviders(p.id))}>
                        Add back
                      </Button>
                    }
                  />
                ))}
              </ul>
            </div>
          )}
          {data.canEdit && (
            <div className="flex flex-col gap-2 pt-6">
              <div className="flex flex-wrap items-center gap-2">
                <Button id={ADD_ID} onClick={() => setPicking(true)}>
                  Add provider
                </Button>
                <Button variant="ghost" loading={busy} onClick={() => act(() => api.restoreProviders())}>
                  Restore defaults
                </Button>
              </div>
              {actionError && (
                <p role="alert" className="type-caption text-critical-text">
                  {actionError}
                </p>
              )}
            </div>
          )}
        </>
      )}
      {ordering && data && (aliases ?? []).some((a) => a.alias === ordering) && (
        <JobGroupOrder
          info={(aliases ?? []).find((a) => a.alias === ordering)!}
          data={data}
          onSaved={() => void refreshAliases()}
          onClose={() => {
            const id = ordering;
            setOrdering(null);
            requestAnimationFrame(() => document.getElementById(`job-group-${id}`)?.focus());
          }}
        />
      )}
      {shown && data && <ProviderDetail key={shown.id} provider={shown} canEdit={data.canEdit} screen={false} onClose={() => closeProvider(shown.id)} />}
      <AddProvider
        open={picking}
        state={data}
        onClose={() => {
          setPicking(false);
          requestAnimationFrame(() => document.getElementById(ADD_ID)?.focus());
        }}
        onEndpoint={setAdding}
        onLook={() => setLooking(true)}
      />
      <LookForComputers
        open={looking}
        onClose={() => {
          setLooking(false);
          requestAnimationFrame(() => document.getElementById(ADD_ID)?.focus());
        }}
        onPick={(computer) => {
          setLooking(false);
          setFound(computer);
          setAdding("computer");
        }}
        onByAddress={() => {
          setLooking(false);
          setAdding("computer");
        }}
      />
      <AddEndpoint
        open={adding !== null}
        kind={adding ?? "address"}
        found={found}
        aliases={aliasesOf(data)}
        onClose={() => {
          setAdding(null);
          setFound(null);
          requestAnimationFrame(() => document.getElementById(ADD_ID)?.focus());
        }}
      />
    </section>
  );
}

/**
 * A provider's detail as a pushed screen on a phone (U-22): its own address, the shell's top bar with
 * Back, and the page in place of Settings. Until the list has come, the screen waits.
 */
export function ProviderScreen({ id }: { id: string }) {
  const { data, failed } = useProviders();
  useEffect(() => {
    if (!data) void loadProviders();
  }, [data]);
  const provider = data?.providers.find((p) => p.id === id);
  useEffect(() => {
    if (data && !provider) navigate(MODELS, { replace: true });
  }, [data, provider]);
  const back = <DetailChrome back={{ onBack: () => goBack(MODELS), label: "Back to Providers" }} />;
  if (!data || !provider)
    return (
      <AppFrameColumn aria-label="Provider">
        {failed ? (
          <AppFrameInset>
            {back}
            <EmptyState
              tone="critical"
              title="Couldn't load the providers"
              body={failed}
              action={
                <Button variant="secondary" onClick={() => void loadProviders()}>
                  Try again
                </Button>
              }
            />
          </AppFrameInset>
        ) : (
          <AppFrameInset>
            {back}
            <div aria-label="Loading providers" className="flex flex-col gap-5 pt-4">
              <Skeleton />
              <Skeleton />
            </div>
          </AppFrameInset>
        )}
      </AppFrameColumn>
    );
  return <ProviderDetail key={provider.id} provider={provider} canEdit={data.canEdit} screen onClose={() => closeProvider(provider.id)} />;
}
