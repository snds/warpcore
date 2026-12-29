import { useCallback, useState } from "react";
import { AppFramePageHead, Banner, Button, buttonVariants, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle, FloatButton, Icon, ListRow, type IconName, Skeleton, TextField, useAppFrame } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";
import { PullReview as Pull } from "@warpcore/contracts/pulls";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { readDraft, saveDraft } from "../chat/drafts";
import { sessionPath, taskPath } from "../chat/route";
import { DetailChrome } from "../shell/detail-chrome";
import { counted, meta } from "../shell/format";
import { goBack, navigate } from "../shell/navigation";
import { useClaimPrimary } from "../shell/primary";
import { RowGroup } from "../shell/row-group";
import { lineCounts } from "./changed-files";
import { wordsFor } from "./task-block";
import { usePolling } from "./tasks-state";

const LOOK_MS = 30_000;
const PULL = /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/;
/** The pull request some work opened, once its changes were sent as one. */
export const pullUrlOf = (task: TaskView | null) => (task?.resolution === "applied" && task.resultUrl && PULL.test(task.resultUrl) ? task.resultUrl : null);

/** Where that pull request stands. Null until it's known; `undefined` when GitHub can't say. Read again on coming back from GitHub. */
export function usePull(task: TaskView | null): Pull | null | undefined {
  const [pull, setPull] = useState<Pull | null | undefined>(null);
  const id = pullUrlOf(task) && task ? task.id : null;
  const read = useCallback(() => {
    // What was known stays when one look fails.
    if (id) apiRequest(Pull, `/tasks/${id}/pull`).then(setPull, () => setPull((was) => was ?? undefined));
  }, [id]);
  usePolling(read, id && pull?.state !== "merged" ? LOOK_MS : null);
  return pull;
}

export function checksWords({ state, count }: Pull["checks"]): string {
  if (state === "failed") return "A check failed";
  if (state === "running") return "Checks are running";
  if (state === "none") return "No checks";
  return count === 1 ? "The check passed" : `All ${count} checks passed`;
}
const CHECK_ICON = { passed: "checkmark--outline", running: "renew", failed: "warning--alt", none: "subtract" } as const;

/** Every row here opens its part of the pull request on GitHub, in a new tab. */
function AwayRow({ href, icon, title, detail }: { href: string | null; icon: IconName; title: string; detail?: string }) {
  return <ListRow role="listitem" metaStyle="plain" leading={<Icon name={icon} tone="muted" />} title={title} meta={detail} href={href ?? undefined} target="_blank" rel="noreferrer noopener" action={href && <Icon name="launch" tone="muted" />} />;
}

/**
 * A pull request some work opened, for the person to approve (Sean, 2026-12-28). What needs their approval comes first.
 * The approval itself is a press on GitHub, signed in as them: an agent working here could press a button in Warpcore.
 */
export function PullReviewPage({ task }: { task: TaskView }) {
  const pull = usePull(task);
  const [turning, setTurning] = useState(false);
  const { phone } = useAppFrame();
  const url = pullUrlOf(task)!;
  const back = () => goBack(task.sessionId ? sessionPath(task.sessionId) : taskPath(task.id));
  const canApprove = Boolean(pull?.waits && !pull.own);
  const open = pull?.state === "open";
  useClaimPrimary(canApprove);

  const approve = (
    <a className={buttonVariants({ variant: canApprove ? "default" : "secondary" })} href={canApprove ? `${url}/files` : url} target="_blank" rel="noreferrer noopener">
      <Icon name="launch" data-icon="inline-start" />
      {canApprove ? "Approve on GitHub" : "Open on GitHub"}
    </a>
  );
  const actions = (
    <>
      {open && (
        <Button variant="secondary" onClick={() => setTurning(true)}>
          Turn down
        </Button>
      )}
      {approve}
    </>
  );

  return (
    <div data-pull-review={task.id} className={phone ? "flex flex-col" : "flex min-h-0 flex-1 flex-col"}>
      {phone && <DetailChrome title="Review" back={{ onBack: back, label: "Back" }} />}
      <div className={phone ? "px-4 pb-6" : "min-h-0 flex-1 overflow-y-auto px-6 pt-(--page-top) pb-8"}>
        <div className="mx-auto flex w-full max-w-(--c-app-frame-reading) flex-col gap-6">
          {/* On a phone the head brings its own 16 px. */}
          <div className={phone ? "-mx-4" : undefined}>
            <AppFramePageHead size="sm" gap="none" overline={meta(pull?.repo ?? null, pull && `Pull request ${pull.number}`)} title={pull?.title ?? task.title} actions={phone ? undefined : <FloatButton size="m" icon="close" label="Back" onClick={back} />} />
          </div>
          {pull === null && (
            <div role="status" aria-label="Loading the pull request" className="flex flex-col gap-2">
              <Skeleton variant="row" />
              <Skeleton variant="row" />
            </div>
          )}
          {pull === undefined && <Banner tone="warning" title="GitHub couldn't be reached" />}
          {pull && (
            <>
              {pull.state !== "open" && <Banner tone={pull.state === "merged" ? "success" : "info"} title={pull.state === "merged" ? "The changes are in" : "Closed without the changes"} />}
              {pull.waits && pull.own && <Banner tone="warning" title="You opened this one, so GitHub won't let you approve it" />}
              {pull.waits && pull.changedSince && (
                <Banner
                  tone="warning"
                  title="Changed since you approved it"
                  action={
                    <a className={buttonVariants({ variant: "secondary", size: "sm" })} href={pull.changedSince} target="_blank" rel="noreferrer noopener">
                      See what changed
                    </a>
                  }
                />
              )}
              {pull.protected.length > 0 && (
                <RowGroup label="Needs your approval" title="Needs your approval">
                  {pull.protected.flatMap(({ group, files }) =>
                    files.map((file) => <AwayRow key={file.path} href={file.url} icon="document" title={file.path} detail={meta(group, lineCounts(file.additions, file.deletions))} />),
                  )}
                </RowGroup>
              )}
              {pull.ordinary > 0 && (
                <RowGroup label="Ordinary changes" title={pull.protected.length > 0 ? "Ordinary changes" : "Changes"}>
                  <AwayRow href={`${url}/files`} icon="document" title={counted(pull.ordinary, "file")} />
                </RowGroup>
              )}
              {open && (
                <RowGroup label="Checks" title="Checks">
                  <AwayRow href={pull.checks.state === "none" ? null : `${url}/checks`} icon={CHECK_ICON[pull.checks.state]} title={checksWords(pull.checks)} />
                </RowGroup>
              )}
            </>
          )}
          {pull !== null && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
        </div>
      </div>
      {turning && <TurnDown task={task} number={pull?.number ?? null} onClose={() => setTurning(false)} />}
    </div>
  );
}

/** Closes the pull request. With words about what should change, they go into the chat's box, ready to send. */
function TurnDown({ task, number, onClose }: { task: TaskView; number: number | null; onClose: () => void }) {
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chat = task.sessionId;
  const close = () => {
    setBusy(true);
    setProblem(null);
    apiRequest(z.undefined(), `/tasks/${task.id}/pull/close`, {}).then(
      () => {
        const said = words.trim();
        if (chat && said) {
          const typed = readDraft(chat);
          saveDraft(chat, `${typed ? `${typed}\n\n` : ""}I turned down${number ? ` pull request ${number}` : " that pull request"}. ${said}`);
        }
        navigate(chat ? sessionPath(chat) : taskPath(task.id));
      },
      (err: unknown) => {
        setBusy(false);
        setProblem(wordsFor(err));
      },
    );
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Turn down these changes?</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            {chat && <TextField label="What should change?" multiline minRows={3} maxLength={10_000} value={words} onChange={(event) => setWords(event.target.value)} />}
            {problem && <Banner tone="critical" size="compact" body={problem} />}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={close}>
            Turn down
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
