import { useEffect, useRef, useState } from "react";
import { AppLockup, Button, EmptyState, Icon, StepRail, StepRailItem } from "@unicron/ui";
import type { FoundWorkspace, Home, SetupHost, SetupStatus } from "./host";
import { Models } from "./models";
import { Ready } from "./ready";
import { ReportDialog } from "./report";
import { STEP_NAMES, stepsFor, type StepId } from "./steps";
import { Tools } from "./tools";
import { Welcome } from "./welcome";
import { Workspace, type Looked } from "./workspace";

/**
 * The desktop app's setup window (canvas 2026-12-21, approved): a rail of named steps, one page at a
 * time, Back on every step, and Report a problem always at the rail's foot.
 */
export function Setup({ host }: { host: SetupHost }) {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [reporting, setReporting] = useState(false);

  const read = () => {
    setFailed(false);
    host.status().then(setStatus, () => setFailed(true));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the window opens
  useEffect(read, [host]);

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      {/* The window has no title bar of its own on a Mac: this strip moves it, and clears its buttons. */}
      <div data-tauri-drag-region="" className="h-12 shrink-0" />
      {failed ? (
        <EmptyState
          tone="critical"
          title="Setup couldn't start"
          body="Try again, or report a problem."
          action={
            <div className="flex gap-2">
              <Button onClick={read}>Try again</Button>
              <Button variant="secondary" onClick={() => setReporting(true)}>
                Report a problem
              </Button>
            </div>
          }
        />
      ) : (
        status && <Steps host={host} status={status} onReport={() => setReporting(true)} />
      )}
      {reporting && <ReportDialog host={host} versions={status?.versions ?? ""} onClose={() => setReporting(false)} />}
    </div>
  );
}

function Steps({ host, status, onReport }: { host: SetupHost; status: SetupStatus; onReport: () => void }) {
  const [home, setHome] = useState<Home>(status.canRunHere ? (status.home ?? "here") : "server");
  const [serverUrl, setServerUrl] = useState(status.serverUrl);
  const [at, setAt] = useState<StepId>("welcome");
  const [looked, setLooked] = useState<Looked | null>(null);
  const [workspace, setWorkspace] = useState<FoundWorkspace | null>(null);
  const [fix, setFix] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const steps = stepsFor(home);
  const here = steps.indexOf(at);

  const go = (step: StepId) => {
    setFix(false);
    setAt(step);
  };

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    page.current?.querySelector<HTMLElement>("[data-step-title]")?.focus();
  }, [at]);

  return (
    <div className="flex min-h-0 flex-1">
      <header className="flex w-66 shrink-0 flex-col gap-4 px-4 pb-6">
        <div className="px-3">
          <AppLockup name="Warpcore" size="s" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pointer-fine:fade-y">
          <StepRail aria-label="Setup steps">
            {steps.map((step, i) => (
              <StepRailItem
                key={step}
                title={STEP_NAMES[step]}
                status={i < here ? "done" : i > here ? "upcoming" : fix ? "failed" : "current"}
                onClick={i < here ? () => go(step) : undefined}
              />
            ))}
          </StepRail>
        </div>
        <div>
          <Button variant="ghost" size="sm" onClick={onReport}>
            <Icon name="user--feedback" size={16} />
            Report a problem
          </Button>
        </div>
      </header>
      <div ref={page} className="flex min-w-0 flex-1">
        {at === "welcome" && (
          <Welcome
            host={host}
            canRunHere={status.canRunHere}
            home={home}
            serverUrl={serverUrl}
            onHome={setHome}
            onFailed={setFix}
            onDone={(choice) => {
              setServerUrl(choice.serverUrl);
              void host.save(choice).then(
                () => go(stepsFor(choice.home)[1]!),
                () => setFix(true),
              );
            }}
          />
        )}
        {at === "workspace" && (
          <Workspace
            host={host}
            platform={status.platform}
            before={status.workspace}
            looked={looked}
            onLooked={setLooked}
            onDone={(it) => {
              setWorkspace(it);
              go(steps[here + 1]!);
            }}
            onBack={() => go(steps[here - 1]!)}
            onFailed={setFix}
          />
        )}
        {at === "models" && <Models host={host.models} platform={status.platform} onDone={() => go(steps[here + 1]!)} onBack={() => go(steps[here - 1]!)} onFailed={setFix} />}
        {at === "tools" && <Tools host={host.tools} server={host.server} platform={status.platform} onDone={() => go(steps[here + 1]!)} onBack={() => go(steps[here - 1]!)} onFailed={setFix} />}
        {at === "ready" && <Ready host={host} openAtLogin={status.openAtLogin} platform={status.platform} home={home} workspace={workspace} serverUrl={serverUrl} onBack={() => go(steps[here - 1]!)} />}
      </div>
    </div>
  );
}
