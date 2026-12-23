import { lazy, type ReactNode, Suspense, useRef, useState } from "react";
import { Banner, Button, EmptyState, Icon, IconTile, ListRow, Progress, Skeleton, StatusLabel, ToggleRow, useAppFrame } from "@unicron/ui";
import { ImportPreview, ImportResponse, type ImportSource } from "@warpcore/contracts";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { APP, chatsIn, usePastWork } from "../imports/sources";
import { ONE_REQUEST_BYTES, upload } from "../imports/upload";
import { counted, rowTime } from "../shell/format";
import { onThisComputer } from "../shell/projects";
import { RowChevron, RowGroup } from "../shell/row-group";
import { useToast } from "../shell/toasts";
import { useViewer } from "../shell/status";
import { wordsFor } from "../tasks/task-block";

const PickDialog = lazy(() => import("../imports/pick-dialog").then((m) => ({ default: m.PickDialog })));
const HistoryDialog = lazy(() => import("../imports/history-dialog").then((m) => ({ default: m.HistoryDialog })));
const ExportHelp = lazy(() => import("../imports/export-help").then((m) => ({ default: m.ExportHelp })));

type Layer = { kind: "pick"; source: ImportSource; read: () => Promise<ImportPreview> } | { kind: "history"; source: ImportSource } | { kind: "help" };

const AGENTS = ["claude-code", "codex"] as const;

/**
 * Settings › Past work (canvas approved 2026-12-22): what Claude Code, Codex, and Claude left behind. Each app found
 * has one button; once it's imported the button becomes how that went, and History.
 */
export function PastWorkSettings() {
  const here = onThisComputer(useViewer());
  const { phone } = useAppFrame();
  const toast = useToast();
  const { imports, found, setFound, problem, looking, look, ready } = usePastWork(here);
  const [layer, setLayer] = useState<Layer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const act = (work: Promise<unknown>) => {
    setFailed(null);
    work.then(look, (err) => setFailed(wordsFor(err)));
  };
  const totalsOf = (source: ImportSource) => imports?.sources.find((it) => it.source === source);
  const runsOf = (source: ImportSource) => (imports?.imports ?? []).filter((v) => v.source === source && v.state !== "preview" && v.state !== "removed");
  /** Reads an app: from its own files on this computer, or through Synapse from a server. */
  const pick = (source: ImportSource) =>
    setLayer({ kind: "pick", source, read: () => (here ? apiRequest(ImportPreview, "/this-computer/past-work/preview", { source }) : apiRequest(ImportPreview, "/imports/agents", { app: source })) });
  const retry = (source: ImportSource) => {
    if (here && source !== "claude") return act(apiRequest(z.unknown(), "/this-computer/past-work/retry", { app: source }));
    const last = runsOf(source).find((v) => v.failures.length);
    if (last) act(apiRequest(ImportResponse, `/imports/${last.id}/retry`, {}));
  };
  const choose = (picked: File | undefined) => {
    if (file.current) file.current.value = "";
    if (!picked) return;
    // Sent once, before the picker opens on it, so a file that isn't an export says so on the page.
    setFailed(null);
    setSent(0);
    upload(picked, picked.size > ONE_REQUEST_BYTES ? setSent : undefined)
      .then(
        (preview) => setLayer({ kind: "pick", source: "claude", read: () => Promise.resolve(preview) }),
        (err) => setFailed(wordsFor(err)),
      )
      .finally(() => setSent(null));
  };
  const chooseFile = () => file.current?.click();

  const canRead = (source: ImportSource) => (here ? (source === "claude" ? Boolean(found?.export) : Boolean(found?.apps.some((it) => it.app === source))) : source !== "claude" && imports?.synapse === true);

  /** One app: found, coming in, or how it went. */
  const appRow = (source: ImportSource, about: { waiting: string; fresh: number }, other?: { label: string; onClick: () => void }) => {
    const { name, icon } = APP[source];
    const totals = totalsOf(source);
    const runs = runsOf(source);
    const running = runs.find((v) => v.state === "running");
    const history = () => setLayer({ kind: "history", source });
    let status: ReactNode = about.waiting;
    let progress: number | null | undefined;
    let buttons: ReactNode = null;
    if (running) {
      const { done, total } = running.progress ?? { done: 0, total: 0 };
      status = total ? `Importing ${done} of ${counted(total, "chat")}` : "Importing";
      progress = total ? done / total : null;
      buttons = (
        <Button variant="secondary" size="sm" aria-label={`Stop importing from ${name}`} onClick={() => act(apiRequest(z.unknown(), `/imports/${running.id}/stop`, {}))}>
          Stop
        </Button>
      );
    } else if (!totals) {
      buttons = (
        <Button size="sm" aria-label={`Import from ${name}`} onClick={() => pick(source)}>
          Import
        </Button>
      );
    } else {
      let next = other;
      if (totals.failed) {
        status = <StatusLabel state="needs-you">{`${counted(totals.failed, "chat")} didn't come in · ${totals.chats} did`}</StatusLabel>;
        next = { label: "Try again", onClick: () => retry(source) };
      } else if (about.fresh) {
        status = <StatusLabel state="idle">{`${counted(about.fresh, "new chat")} · ${totals.chats} here`}</StatusLabel>;
        next = { label: "Import new", onClick: () => pick(source) };
      } else if (runs[0]?.state === "failed") {
        status = <StatusLabel state="failed">{`Stopped early · ${chatsIn(totals.chats, totals.projects)}`}</StatusLabel>;
        if (canRead(source)) next = { label: "Import again", onClick: () => pick(source) };
      } else {
        status = <StatusLabel state="done">{`Up to date · ${chatsIn(totals.chats, totals.projects)}`}</StatusLabel>;
      }
      buttons = (
        <span className="flex items-center gap-2">
          {next && (
            <Button variant={next === other ? "secondary" : "default"} size="sm" aria-label={`${next.label}, ${name}`} onClick={next.onClick}>
              {next.label}
            </Button>
          )}
          <Button variant="secondary" size="sm" aria-label={`${name} history`} onClick={history}>
            History
          </Button>
        </span>
      );
    }
    // On a phone the whole row is the way in, except while it runs: then Stop is all there is to do.
    const whole = phone && !running;
    return (
      <ListRow
        key={source}
        role="listitem"
        data-app={source}
        metaStyle="plain"
        leading={<IconTile icon={icon} size="m" />}
        title={name}
        meta={status}
        progress={progress}
        onClick={whole ? (totals ? history : () => pick(source)) : undefined}
        action={whole ? <RowChevron /> : buttons}
      />
    );
  };

  if (!ready) {
    return problem ? (
      <EmptyState size="sm" tone="critical" title="Past work couldn't be loaded" body={problem} actionLabel="Try again" onAction={() => void look()} />
    ) : (
      <div role="status" aria-label="Looking for past work" className="flex flex-col gap-2">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  }

  const agents = AGENTS.filter((app) => totalsOf(app) || canRead(app) || runsOf(app).length);
  const claudeIn = Boolean(totalsOf("claude"));
  const offered = found?.export && !claudeIn ? found.export : null;
  const nothing = here && agents.length === 0 && !offered && !claudeIn;

  return (
    <div className="flex flex-col gap-6">
      <input ref={file} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1} aria-label="Claude export" onChange={(e) => choose(e.target.files?.[0])} />
      {(failed ?? problem) && <Banner tone="critical" size="compact" body={failed ?? problem} />}
      {nothing && <EmptyState size="sm" icon="search" title="No past work on this computer" body="Warpcore looked for Claude Code, Codex, and Claude exports in Downloads." actionLabel="Look again" onAction={() => void look()} />}
      {(agents.length > 0 || offered) && (
        <RowGroup
          label={here ? "On this computer" : "On your Mac"}
          title={here ? "On this computer" : "On your Mac"}
          action={
            here ? (
              <Button variant="ghost" size="sm" loading={looking} onClick={() => void look()}>
                <Icon name="renew" />
                Look again
              </Button>
            ) : undefined
          }
        >
          {agents.map((app) => {
            const it = found?.apps.find((a) => a.app === app);
            return appRow(app, { waiting: it ? chatsIn(it.chats, it.projects) : "Read through Synapse", fresh: it?.fresh ?? 0 });
          })}
          {offered && appRow("claude", { waiting: `Export from ${rowTime(offered.savedAt)}, in Downloads · ${chatsIn(offered.chats, offered.projects)}`, fresh: 0 })}
        </RowGroup>
      )}
      <RowGroup label="From a file" title="From a file">
        {claudeIn || runsOf("claude").some((v) => v.state === "running") ? (
          !offered && appRow("claude", { waiting: "", fresh: found?.export?.fresh ?? 0 }, { label: "Import newer file", onClick: () => setLayer({ kind: "help" }) })
        ) : (
          <ListRow
            role="listitem"
            metaStyle="plain"
            leading={<IconTile icon="document--import" size="m" />}
            title="Claude export"
            meta={sent !== null ? (sent ? `Uploading, ${Math.round(sent * 100)}%` : "Reading the file") : "A .zip of your Claude chats and projects"}
            onClick={phone ? () => setLayer({ kind: "help" }) : undefined}
            action={
              phone ? (
                <RowChevron />
              ) : (
                <span className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setLayer({ kind: "help" })}>
                    How to get it
                  </Button>
                  <Button variant="secondary" size="sm" loading={sent !== null} onClick={chooseFile}>
                    Choose file
                  </Button>
                </span>
              )
            }
          />
        )}
      </RowGroup>
      {sent !== null && claudeIn && <Progress value={Math.round(sent * 100)} aria-label={`Uploading, ${Math.round(sent * 100)}%`} />}
      {here && found && AGENTS.some((app) => totalsOf(app)) && (
        <ToggleRow
          label="Import new chats on their own"
          description="Claude Code deletes its own after 30 days."
          checked={found.auto}
          onCheckedChange={(auto) => {
            setFound({ ...found, auto });
            apiRequest(z.unknown(), "/this-computer/past-work", { auto }, "PUT").catch(() => {
              setFound({ ...found, auto: !auto });
              toast("That didn't save. Try again.");
            });
          }}
        />
      )}
      <Suspense fallback={null}>
        {layer?.kind === "pick" && <PickDialog source={layer.source} read={layer.read} onClose={() => setLayer(null)} onStarted={() => void look()} />}
        {layer?.kind === "help" && (
          <ExportHelp
            here={here}
            onClose={() => setLayer(null)}
            onChoose={() => {
              setLayer(null);
              chooseFile();
            }}
          />
        )}
        {layer?.kind === "history" && (
          <HistoryDialog
            source={layer.source}
            runs={runsOf(layer.source)}
            totals={totalsOf(layer.source)}
            onChanged={() => void look()}
            onChoose={canRead(layer.source) ? () => pick(layer.source) : undefined}
            onRetry={() => {
              setLayer(null);
              retry(layer.source);
            }}
            onClose={() => setLayer(null)}
          />
        )}
      </Suspense>
    </div>
  );
}
