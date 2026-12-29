import { useState } from "react";
import { AdaptiveDialog, Button, ConfirmDialog, ConfirmDialogConsequence, ConfirmDialogConsequences, Icon, ListRow, StatusLabel } from "@unicron/ui";
import type { Integration, IntegrationPart } from "@warpcore/contracts/integrations";
import { RowGroup } from "../../shell/row-group";
import { useToast } from "../../shell/toasts";
import { wordsFor } from "../models/words";
import { LimitRows } from "./limits";
import { RiskMark, Why } from "./risk";
import { cleanCopy, removePart, unlockPart } from "./store";
import { PART_KINDS, reasonGroups } from "./words";

const rated = (part: IntegrationPart) => ({ rating: "clear-risk" as const, reasons: part.reasons });

/** What unlocking lets it do, from why it was a clear risk. */
const ALLOWS: Record<string, string> = {
  "takes-secrets": "It can read and send your saved passwords.",
  "disguised-command": "It can run commands you can't see.",
  "runs-download": "It can download something and run it.",
  "turns-off-protection": "It can turn off your computer's protection.",
};
const allows = (part: IntegrationPart) => [...new Set(part.reasons.map((r) => ALLOWS[r.what] ?? "It can do what makes it a clear risk."))];

/** A clear risk the person added: used only in chats with limits, until they unlock it. */
export function LockedRow({ i, part }: { i: Integration; part: IntegrationPart }) {
  const [view, setView] = useState<"closed" | "manage" | "why" | "limits" | "unlock">("closed");
  const [busy, setBusy] = useState<"clean" | "remove" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const toast = useToast();
  const changed = part.copy === "changed";
  const act = (what: "clean" | "remove", work: () => Promise<unknown>, done: string) => {
    setBusy(what);
    work().then(
      () => {
        setView("closed");
        toast(done);
      },
      (err: unknown) => toast(wordsFor(err)),
    ).finally(() => setBusy(null));
  };
  const clean = (
    <Button size="sm" loading={busy === "clean"} aria-label={`Get a clean copy of ${part.name}`} onClick={() => act("clean", () => cleanCopy(i.id, part.id), `${part.name} is back to the copy you added`)}>
      Get a clean copy
    </Button>
  );
  const close = (open: boolean) => !open && setView("closed");
  const back = (
    <Button variant="secondary" onClick={() => setView("manage")}>
      Back
    </Button>
  );
  return (
    <>
      <ListRow
        role="listitem"
        size="compact"
        metaStyle="plain"
        leading={<Icon name={PART_KINDS[part.kind].icon} tone="muted" />}
        title={part.name}
        meta={changed ? "Its copy changed, so it isn't used" : reasonGroups(rated(part))[0]?.title}
        status={<RiskMark risk="clear-risk" locked />}
        action={
          <span className="flex items-center gap-2">
            {changed && clean}
            <Button size="sm" variant="secondary" aria-label={`Manage ${part.name}`} onClick={() => setView("manage")}>
              Manage
            </Button>
          </span>
        }
      />
      {view === "manage" && (
        <AdaptiveDialog
          open
          size="form"
          title={`${part.name} is locked`}
          onOpenChange={close}
          footer={
            <>
              <Button variant="ghost-destructive" loading={busy === "remove"} onClick={() => act("remove", () => removePart(i.id, part.id), `Removed ${part.name}`)}>
                Remove
              </Button>
              <Button variant="secondary" onClick={() => setView("unlock")}>
                Unlock…
              </Button>
              <Button onClick={() => setView("closed")}>Done</Button>
            </>
          }
        >
          <RowGroup label="Why, and what the lock does">
            {reasonGroups(rated(part)).map((g) => {
              const at = g.shown[0];
              return (
                <ListRow
                  key={g.what}
                  role="listitem"
                  size="compact"
                  metaStyle="plain"
                  leading={<Icon name="warning--alt" tone="muted" />}
                  title={g.title}
                  meta={at ? `${at.file}, line ${(at.lines.find((l) => l.hit) ?? at.lines[0]!).line}` : g.files[0]?.file}
                  action={
                    <Button size="sm" variant="secondary" aria-label={`Show: ${g.title}`} onClick={() => setView("why")}>
                      Show
                    </Button>
                  }
                />
              );
            })}
            {changed ? (
              <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="locked" tone="muted" />} title={<StatusLabel state="failed">Its copy changed, so it isn't used</StatusLabel>} action={clean} />
            ) : (
              <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="locked" tone="muted" />} title="Nothing can change this copy" />
            )}
            <ListRow
              role="listitem"
              size="compact"
              metaStyle="plain"
              leading={<Icon name="rule" tone="muted" />}
              title="Extra limits apply in any chat that reads it"
              action={
                <Button size="sm" variant="secondary" onClick={() => setView("limits")}>
                  See them
                </Button>
              }
            />
          </RowGroup>
        </AdaptiveDialog>
      )}
      {view === "why" && (
        <AdaptiveDialog open size="form" title={part.name} onOpenChange={close} footer={back}>
          <Why look={{ location: i.location ?? "", commit: part.commit ?? undefined }} part={{ ...rated(part), id: part.id }} />
        </AdaptiveDialog>
      )}
      {view === "limits" && (
        <AdaptiveDialog open size="question" title="Limits in a chat that reads it" onOpenChange={close} footer={back}>
          <LimitRows parts={[part.name]} />
        </AdaptiveDialog>
      )}
      {view === "unlock" && (
        <ConfirmDialog
          open
          onOpenChange={close}
          title={`Unlock ${part.name}?`}
          confirmLabel="Unlock it"
          cancelLabel="Keep it locked"
          tone="destructive"
          error={problem ?? undefined}
          onConfirm={async () => {
            setProblem(null);
            try {
              await unlockPart(i.id, part.id);
              toast(`Unlocked ${part.name}`);
            } catch (err) {
              setProblem(wordsFor(err));
              throw err;
            }
          }}
        >
          <ConfirmDialogConsequences>
            {allows(part).map((words) => (
              <ConfirmDialogConsequence key={words} icon="warning--alt">
                {words}
              </ConfirmDialogConsequence>
            ))}
            <ConfirmDialogConsequence icon="devices">It unlocks on all your devices.</ConfirmDialogConsequence>
            <ConfirmDialogConsequence icon="renew">The next version is checked again.</ConfirmDialogConsequence>
          </ConfirmDialogConsequences>
        </ConfirmDialog>
      )}
    </>
  );
}
