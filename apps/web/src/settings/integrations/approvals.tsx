import { useEffect, useState } from "react";
import { AdaptiveDialog, Banner, Button, EmptyState, Icon, ListRow, Skeleton, useAppFrame } from "@unicron/ui";
import type { ApprovalsResponse, WaitingSource } from "@warpcore/contracts/integrations";
import { counted, meta } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { RowGroup } from "../../shell/row-group";
import { useToast } from "../../shell/toasts";
import { wordsFor } from "../models/words";
import { RiskMark, Why } from "./risk";
import { INTEGRATIONS, LastUpdated, notReady, OpenLink, Page, Tile } from "./shared";
import { approveSource, readApprovals, scanSources, undoChange, useIntegrations } from "./store";
import { GROUPS, insideRows, PART_KINDS, pinWords, reasonGroups, risky, riskOf } from "./words";

/** While a scan runs, how often to look for what it found. */
const LOOK_EVERY = 5_000;

/** What waits for approval; null until it's read, or when it can't be. */
export function useApprovals() {
  const [data, setData] = useState<ApprovalsResponse | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const read = async (ask: () => Promise<ApprovalsResponse> = readApprovals) => {
    try {
      setData(await ask());
      setFailed(null);
    } catch (err) {
      setFailed(wordsFor(err));
    }
  };
  useEffect(() => void read(), []);
  const scanning = data?.scanning ?? false;
  useEffect(() => {
    if (!scanning) return;
    const timer = setInterval(() => void read(), LOOK_EVERY);
    return () => clearInterval(timer);
  }, [scanning]);
  return { data, failed, read, scan: () => read(scanSources) };
}

/** The ones that only need a yes, the ones with something to look at, and new versions of what's in use. */
export function sorted(waiting: readonly WaitingSource[]) {
  const used = waiting.filter((w) => w.used);
  const rest = waiting.filter((w) => !w.used);
  return { ready: rest.filter((w) => risky(w).length === 0), question: rest.filter((w) => risky(w).length > 0), used };
}

const CHANGES = { changed: { icon: "edit", word: undefined }, new: { icon: "add", word: "New" }, gone: { icon: "trash-can", word: "Removed" } } as const;
const does = (group: WaitingSource["parts"][number]["group"]) => GROUPS.find((g) => g.group === group)?.title;

/** One version, before a yes: what's in it or what changed, and what the scan found. */
function BeforeApproving({ w, busy, problem, onAnswer, onClose }: { w: WaitingSource; busy: boolean; problem: string | null; onAnswer: (approve: boolean) => void; onClose: () => void }) {
  const [why, setWhy] = useState<string | null>(null);
  const flagged = risky(w);
  const explained = flagged.find((p) => p.id === why);
  const version = pinWords(w);
  if (explained)
    return (
      <AdaptiveDialog open size="form" title={explained.name} onOpenChange={(open) => !open && setWhy(null)} footer={<Button onClick={() => setWhy(null)}>Back</Button>}>
        <Why look={w} part={explained} />
      </AdaptiveDialog>
    );
  const repo = <OpenLink href={w.location}>Open the repo</OpenLink>;
  return (
    <AdaptiveDialog
      open
      size="form"
      title={`Approve ${w.name} ${version}?`}
      onOpenChange={(open) => !open && !busy && onClose()}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={() => onAnswer(false)}>
            Skip this version
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Later
          </Button>
          <Button loading={busy} onClick={() => onAnswer(true)}>
            {`Approve ${version}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {w.approved ? (
          <RowGroup label="What changed" title={`What changed since ${pinWords(w.approved)}`} action={repo}>
            {w.changes.length ? (
              w.changes.map((c) => <ListRow key={`${c.what} ${c.kind} ${c.name}`} role="listitem" size="compact" metaStyle="plain" leading={<Icon name={CHANGES[c.what].icon} tone="muted" />} title={c.name} meta={meta(CHANGES[c.what].word, c.what === "new" && does(c.group))} />)
            ) : (
              <ListRow role="listitem" size="compact" leading={<Icon name="document" tone="muted" />} title="Only files your agents don't use" />
            )}
          </RowGroup>
        ) : (
          <RowGroup label="What's inside" title="What's inside" action={repo}>
            {insideRows(w.parts.filter((p) => !riskOf(p))).map((row) => (
              <ListRow key={row.key} role="listitem" size="compact" leading={<Icon name={row.icon} tone="muted" />} title={row.title} />
            ))}
          </RowGroup>
        )}
        <RowGroup label="Checks" title="Checks">
          {flagged.length ? (
            flagged.map((p) => (
              <ListRow
                key={p.id}
                role="listitem"
                size="compact"
                metaStyle="plain"
                leading={<Icon name={PART_KINDS[p.kind].icon} tone="muted" />}
                title={p.name}
                meta={reasonGroups(p)[0]?.title}
                status={<RiskMark risk={riskOf(p)!} />}
                action={
                  <Button size="sm" variant="secondary" disabled={busy} aria-label={`See why: ${p.name}`} onClick={() => setWhy(p.id)}>
                    See why
                  </Button>
                }
              />
            ))
          ) : (
            <>
              <ListRow role="listitem" size="compact" leading={<Icon name="checkmark" tone="muted" />} title="Nothing hidden or known to be unsafe" />
              <ListRow role="listitem" size="compact" leading={<Icon name="checkmark" tone="muted" />} title="Every file was read" />
            </>
          )}
        </RowGroup>
        {problem && <Banner tone="critical" size="compact" title="It wasn't saved" body={problem} />}
      </div>
    </AdaptiveDialog>
  );
}

/** What the nightly scan proposes (canvas "Approving", approved 2026-12-28). Each yes is for one exact version. */
export function ApprovalsPage() {
  const toast = useToast();
  const { phone } = useAppFrame();
  const state = useIntegrations();
  const { data, failed, read, scan } = useApprovals();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const shell = notReady(state);
  if (shell) return <Page title="To approve">{shell}</Page>;
  if (!data)
    return (
      <Page title="To approve">
        {failed ? (
          <EmptyState icon="warning--alt" title="This page failed to load" body={failed} actionLabel="Try again" onAction={() => void read()} />
        ) : (
          <div role="status" aria-label="Loading" className="flex flex-col gap-2">
            <Skeleton variant="row" />
            <Skeleton variant="row" />
          </div>
        )}
      </Page>
    );

  const answer = async (w: WaitingSource, approve: boolean) => {
    setBusy(w.id);
    setProblem(null);
    try {
      const { undo, updated } = await approveSource({ id: w.id, commit: w.commit, skip: !approve });
      const said = updated ? `Updated ${w.name} to ${pinWords(w)}` : approve ? `Approved ${w.name} ${pinWords(w)}` : `Skipped ${w.name} ${pinWords(w)}`;
      toast(
        said,
        undo
          ? {
              action: {
                label: "Undo",
                onClick: () =>
                  void undoChange(undo).then(
                    () => read(),
                    (err: unknown) => toast(wordsFor(err)),
                  ),
              },
            }
          : undefined,
      );
      setOpen(null);
      await read();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(null);
    }
  };
  const { ready, question, used } = sorted(data.waiting);
  const looking = data.waiting.find((w) => w.id === open);
  const row = (w: WaitingSource, line: string, approve: (() => void) | null) => (
    <ListRow
      key={w.id}
      role="listitem"
      size="compact"
      metaStyle="plain"
      data-waiting={w.id}
      leading={<Tile name={w.name} />}
      title={w.name}
      meta={line}
      action={
        <span className="flex items-center gap-2">
          {/* A new version's Approve opens the same dialog, so a phone keeps the room for the line. */}
          {!(phone && w.used) && (
            <Button size="sm" variant="secondary" disabled={busy !== null} aria-label={`Look at ${w.name}`} onClick={() => setOpen(w.id)}>
              Look
            </Button>
          )}
          {approve && (
            <Button size="sm" loading={busy === w.id} disabled={busy !== null} aria-label={`Approve ${w.name}`} onClick={approve}>
              Approve
            </Button>
          )}
        </span>
      }
    />
  );
  const versions = (w: WaitingSource) => (w.approved ? `${pinWords(w.approved)} to ${pinWords(w)}` : pinWords(w));
  return (
    <Page title="To approve">
      <h1 className="sr-only">To approve</h1>
      <LastUpdated word="Last scanned" working="Scanning" at={data.scanned} busy={data.scanning} label="Scan now" onRefresh={() => void scan()} />
      {(failed ?? (!open && problem)) && <Banner tone="critical" size="compact" title={failed ? "The list may be out of date" : "It wasn't saved"} body={failed ?? problem ?? undefined} />}
      {ready.length > 0 && (
        <RowGroup label="Ready" title="Ready">
          {ready.map((w) => row(w, meta(versions(w), "nothing found"), () => void answer(w, true)))}
        </RowGroup>
      )}
      {question.length > 0 && (
        <RowGroup label="Has a question" title="Has a question">
          {question.map((w) => {
            const parts = risky(w);
            return row(w, meta(versions(w), parts.length === 1 ? reasonGroups(parts[0]!)[0]?.title : `${counted(parts.length, "part")} to look at`), null);
          })}
        </RowGroup>
      )}
      {used.length > 0 && (
        <RowGroup label="New versions of what you use" title="New versions of what you use">
          {used.map((w) => row(w, `You stay on ${w.approved ? pinWords(w.approved) : "yours"} until ${pinWords(w)} is approved`, () => setOpen(w.id)))}
        </RowGroup>
      )}
      {data.waiting.length === 0 && !data.scanning && <EmptyState icon="checkmark" title="Nothing to approve" actionLabel="See your integrations" onAction={() => navigate(INTEGRATIONS)} />}
      {looking && <BeforeApproving key={looking.id} w={looking} busy={busy !== null} problem={problem} onAnswer={(yes) => void answer(looking, yes)} onClose={() => setOpen(null)} />}
    </Page>
  );
}
