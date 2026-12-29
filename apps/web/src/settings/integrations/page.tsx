import { useEffect, useState } from "react";
import { AdaptiveDialog, AdaptivePopover, Banner, Button, Checkbox, ConfirmDialog, ConfirmDialogConsequence, ConfirmDialogConsequences, EmptyState, Icon, IconButton, ListRow, RadioGroup, RadioRow, SegmentedToggle, SegmentedToggleItem, StatusLabel, Switch, useAppFrame } from "@unicron/ui";
import { PartRule, type Integration, type IntegrationPart, type IntegrationSettings, type OnInProjects, type PartGroup } from "@warpcore/contracts/integrations";
import { counted, meta } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { useProjectNames } from "../../shell/projects";
import { RowGroup } from "../../shell/row-group";
import { useToast, useUndoToast } from "../../shell/toasts";
import { wordsFor } from "../models/words";
import { Account, accountOf, hosted, severalOf, signOutOf, useAccounts } from "./accounts";
import { CheckRow, goingOn } from "./checks";
import { Issues } from "./issues";
import { Choice, INTEGRATIONS, notReady, OpenLink, Page, Tile } from "./shared";
import { LockedRow } from "./locked";
import { changeIntegration, checkNow, loadIntegrations, removeIntegration, restorePart, undoChange, updateIntegration, useIntegrations } from "./store";
import { DecideUpdates } from "./updates";
import { GROUP_RULE_WORDS, GROUPS, groupRule, hasUpdate, keptParts, licensed, PART_KINDS, partsOf, pausedParts, REVIEW_WORDS, RULE_WORDS, shortLocation, toDecide, whereWords } from "./words";

type Change = (settings: IntegrationSettings) => void;

/** Every project, some, or none. "Only these" is saved once one is ticked. */
function Projects({ value, onChange }: { value: OnInProjects; onChange: (next: OnInProjects) => void }) {
  const names = useProjectNames();
  const some = Array.isArray(value) && value.length > 0;
  const [picking, setPicking] = useState(some);
  const picked = new Set(Array.isArray(value) ? value : []);
  const at = picking || some ? "some" : value === "all" ? "all" : "none";
  return (
    <AdaptivePopover
      title="Projects"
      align="end"
      trigger={
        <Button size="sm" variant="secondary" aria-label={`Projects, ${whereWords(value, (id) => names.get(id))}`}>
          {whereWords(value, (id) => names.get(id))}
          <Icon name="chevron--down" />
        </Button>
      }
    >
      <RadioGroup
        aria-label="Projects"
        value={at}
        onValueChange={(next) => {
          setPicking(next === "some");
          if (next === "all" || next === "none") onChange(next);
        }}
      >
        <RadioRow value="all" label="All projects" />
        <RadioRow value="some" label="Only these" />
        {at === "some" && (
          <div role="group" aria-label="Only these" className="flex flex-col pl-7">
            {[...names].map(([id, name]) => (
              <label key={id} className="flex min-h-8 items-center gap-2 type-ui text-text-body">
                <Checkbox
                  checked={picked.has(id)}
                  onCheckedChange={(on) => {
                    const next = [...names.keys()].filter((p) => (p === id ? on : picked.has(p)));
                    onChange(next.length ? next : "none");
                  }}
                />
                {name}
              </label>
            ))}
          </div>
        )}
        <RadioRow value="none" label="No projects" />
      </RadioGroup>
    </AdaptivePopover>
  );
}

/** One part: whether it's used, and its own rule when it isn't its group's. */
function PartRow({ i, part, onChange }: { i: Integration; part: IntegrationPart; onChange: Change }) {
  const account = accountOf(part, useAccounts(false));
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (part.lock === "locked") return <LockedRow i={i} part={part} />;
  if (part.held) {
    const back = async () => {
      setBusy(true);
      try {
        // A quarantined part still has its copy; a removed one is read from its source again.
        const answer = await (part.held === "removed" ? updateIntegration(i, { [part.id]: "take" }) : restorePart(i.id, part.id));
        if (answer.asks.length) toast(`${part.name} brings something that runs. Add it from Updates.`);
      } catch (err) {
        toast(wordsFor(err));
      } finally {
        setBusy(false);
      }
    };
    return (
      <ListRow
        role="listitem"
        size="compact" metaStyle="plain"
        title={part.name}
        meta={PART_KINDS[part.kind].one}
        action={
          <span className="flex items-center gap-2">
            <StatusLabel state="paused">{part.held === "removed" ? "Removed" : "Quarantined"}</StatusLabel>
            <Button size="sm" variant="secondary" aria-label={`${part.held === "removed" ? "Add back" : "Restore"} ${part.name}`} loading={busy} onClick={() => void back()}>
              {part.held === "removed" ? "Add back" : "Restore"}
            </Button>
          </span>
        }
      />
    );
  }
  return (
    <ListRow
      role="listitem"
      size="compact" metaStyle="plain"
      leading={<Checkbox aria-label={`Use ${part.name}`} checked={part.on} onCheckedChange={(on) => onChange({ parts: { [part.id]: { on } } })} />}
      title={part.name}
      meta={meta(PART_KINDS[part.kind].one, part.lock === "unlocked" ? "unlocked by you" : part.kept ? "your fork" : null)}
      action={
        !part.on ? undefined : part.paused ? (
          <StatusLabel state="paused">Paused</StatusLabel>
        ) : account === "none" || account === "out" ? (
          <StatusLabel state="paused">Not connected</StatusLabel>
        ) : (
          <Choice label={`${part.name} may be used`} value={part.allowed} words={RULE_WORDS} onChange={(permission) => onChange({ parts: { [part.id]: { permission } } })} />
        )
      }
    />
  );
}

/** One control sets everything in a group; a part with a rule of its own makes it Custom. */
function Group({ i, group, title, icon, onChange }: { i: Integration; onChange: Change } & (typeof GROUPS)[number]) {
  const { phone } = useAppFrame();
  const [open, setOpen] = useState(false);
  const parts = partsOf(i, group);
  if (parts.length === 0) return null;
  const rule = groupRule(i, group);
  const setAll = (next: PartRule | "custom") => {
    if (next === "custom") return;
    onChange({ permissions: { [group]: next } as Partial<Record<PartGroup, PartRule>>, parts: Object.fromEntries(parts.filter((p) => p.permission !== undefined).map((p) => [p.id, { permission: null }])) });
  };
  const words = rule === "custom" ? { ...GROUP_RULE_WORDS, custom: "Custom" } : GROUP_RULE_WORDS;
  const rows = parts.map((p) => <PartRow key={p.id} i={i} part={p} onChange={onChange} />);
  // Always holds in cloud chats and from a phone too (Sean, 2026-12-27). Reading everywhere surprises nobody.
  const everywhere = rule === "always" && group !== "reads" ? "Also in cloud chats and on your phone" : undefined;
  if (phone)
    return (
      <>
        <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name={icon} tone="muted" />} title={title} meta={meta(words[rule as PartRule], everywhere && "cloud chats too")} onClick={() => setOpen(true)} action={<Icon name="chevron--right" tone="muted" />} />
        <AdaptiveDialog open={open} onOpenChange={setOpen} title={title} footer={<Button onClick={() => setOpen(false)}>Done</Button>}>
          <div className="flex flex-col gap-4">
            <SegmentedToggle aria-label="All of these" value={rule} onValueChange={(next) => setAll(PartRule.parse(next))}>
              {PartRule.options.map((r) => (
                <SegmentedToggleItem key={r} value={r}>
                  {RULE_WORDS[r]}
                </SegmentedToggleItem>
              ))}
            </SegmentedToggle>
            <RowGroup label={title}>{rows}</RowGroup>
          </div>
        </AdaptiveDialog>
      </>
    );
  return (
    <>
      <ListRow
        role="listitem"
        size="compact" metaStyle="plain"
        leading={<IconButton size="icon-sm" icon={open ? "chevron--down" : "chevron--right"} label={`${title}, show parts`} aria-expanded={open} onClick={() => setOpen(!open)} />}
        title={
          <span className="flex items-center gap-2">
            <Icon name={icon} tone="muted" />
            {title}
          </span>
        }
        meta={everywhere}
        action={<Choice<PartRule | "custom"> label={title} value={rule} words={words} onChange={setAll} />}
      />
      {open && (
        <div role="listitem" className="pl-10">
          <div role="list" aria-label={`${title} parts`}>
            {rows}
          </div>
        </div>
      )}
    </>
  );
}

/** Its repository, its license, and the parts kept at an older version. */
function Source({ i, onChange }: { i: Integration; onChange: (work: Promise<unknown>) => void }) {
  const licenses = [...new Set(i.parts.filter((p) => licensed(p.licence)).map((p) => p.licence))];
  const without = i.parts.filter((p) => !licensed(p.licence));
  return (
    <RowGroup label="Source" title="Source">
      {i.location && <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="git--repo" tone="muted" />} title={shortLocation(i.location)} action={<OpenLink href={i.location}>Open</OpenLink>} />}
      <ListRow
        role="listitem"
        size="compact" metaStyle="plain"
        leading={<Icon name="license" tone="muted" />}
        title={licenses.length ? `${licenses.join(", ")} license` : "No license"}
        meta={licenses.length && without.length ? (without.length === 1 ? `${without[0]!.name} has none` : `${without.length} parts have none`) : undefined}
      />
      {keptParts(i).map((p) => (
        <ListRow
          key={p.id}
          role="listitem"
          size="compact" metaStyle="plain"
          leading={<Icon name="direction--fork" tone="muted" />}
          title={p.name}
          meta={`Your fork since ${new Date(`${p.kept}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
          action={
            <Button size="sm" variant="secondary" onClick={() => onChange(updateIntegration(i, { [p.id]: "take" }))}>
              Go back to live
            </Button>
          }
        />
      ))}
    </RowGroup>
  );
}

/** The helper's check, while there's something to say about it. */
function Checks({ i }: { i: Integration }) {
  const [seen] = useState(() => goingOn(i.check) || i.check?.state === "failed");
  if (!i.check || (!seen && !goingOn(i.check))) return null;
  if (i.check.state === "none" || (i.check.state === "done" && i.check.noticed.length > 0)) return null;
  return (
    <RowGroup label="Checks" title="Checks">
      <CheckRow check={i.check} onFirst={() => void checkNow(i.id)} />
    </RowGroup>
  );
}

/** How often its page asks how the check is going. */
const CHECKING_MS = 5_000;

/** One integration's own page: where it's on, what it may do, and where it came from. */
export function IntegrationPage({ id }: { id: string }) {
  const { phone } = useAppFrame();
  const state = useIntegrations();
  const toast = useToast();
  const undoToast = useUndoToast();
  const [problem, setProblem] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeProblem, setRemoveProblem] = useState<string | null>(null);
  const waiting = notReady(state);
  const i = state.data?.integrations.find((x) => x.id === id);
  const connections = i ? hosted(i).length : 0;
  const accounts = useAccounts(connections > 0);
  const checking = goingOn(i?.check);
  useEffect(() => {
    if (!checking) return;
    const timer = setInterval(() => void loadIntegrations(), CHECKING_MS);
    return () => clearInterval(timer);
  }, [checking]);
  if (waiting || !i)
    return (
      <Page title="Integration">
        {waiting ?? (removing ? null : <EmptyState icon="cube" title="This integration isn't here" actionLabel="See your integrations" onAction={() => navigate(INTEGRATIONS)} />)}
      </Page>
    );

  const watch = (work: Promise<unknown>) => {
    setProblem(null);
    work.catch((err: unknown) => setProblem(wordsFor(err)));
  };
  const change: Change = (settings) => watch(changeIntegration(i.id, settings));
  const paused = pausedParts(i);
  const decide = toDecide(i);
  const line = meta(i.description, i.location && !phone && shortLocation(i.location));
  return (
    <Page title={i.name}>
      <div className="flex items-center gap-4">
        <Tile name={i.name} size="m" />
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="type-title text-text-body">{i.name}</h1>
          {line && <p className="type-body text-text-secondary">{line}</p>}
        </div>
        <Switch aria-label={`Use ${i.name}`} checked={i.on} onCheckedChange={(on) => change({ on })} />
      </div>
      {problem && <Banner tone="critical" size="compact" title="That didn't change" body={problem} />}
      {decide.length > 0 ? (
        <Banner
          tone="warning"
          icon="license"
          title={paused.length ? "Partly unavailable" : "Needs a decision"}
          body={paused.length ? `${counted(paused.length, "part")} paused by a new license.` : undefined}
          action={
            <Button size="sm" onClick={() => setDeciding(true)}>
              Decide
            </Button>
          }
        />
      ) : hasUpdate(i) ? (
        <Banner
          tone="info"
          icon="renew"
          title="Update ready"
          action={
            <Button size="sm" variant="secondary" onClick={() => setDeciding(true)}>
              Update
            </Button>
          }
        />
      ) : null}
      {/* Off keeps its settings, dimmed and out of reach. */}
      <div inert={!i.on} className={`flex flex-col gap-6 ${i.on ? "" : "opacity-50"}`}>
        <Account i={i} all={accounts} />
        <Issues i={i} onChange={watch} />
        <Checks i={i} />
        <RowGroup label="Where it's on" title="Where it's on">
          <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="folder" tone="muted" />} title="Projects" action={<Projects value={i.projects} onChange={(projects) => change({ projects })} />} />
          <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="chat" tone="muted" />} title="Chats outside projects" action={<Switch aria-label="Chats outside projects" checked={i.chats} onCheckedChange={(chats) => change({ chats })} />} />
        </RowGroup>
        <RowGroup label="What it may do" title="What it may do">
          {GROUPS.map((g) => (
            <Group key={g.group} i={i} {...g} onChange={change} />
          ))}
        </RowGroup>
        <RowGroup label="Background review" title="Background review">
          <ListRow
            role="listitem"
            size="compact" metaStyle="plain"
            leading={<Icon name="review" tone="muted" />}
            title="Review my work"
            meta="Each review counts toward your limits"
            action={<Choice label="Background review" value={i.review} words={REVIEW_WORDS} onChange={(review) => change({ review })} />}
          />
        </RowGroup>
        <Source i={i} onChange={watch} />
      </div>
      <div className="flex">
        <Button variant="ghost-destructive" onClick={() => setRemoving(true)}>
          Remove…
        </Button>
      </div>
      {deciding && <DecideUpdates list={[i]} onClose={() => setDeciding(false)} />}
      {removing && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setRemoving(false)}
          title={`Remove ${i.name}?`}
          description="To pause it, turn it off instead."
          confirmLabel="Remove"
          tone="destructive"
          error={removeProblem ?? undefined}
          onConfirm={async () => {
            setRemoveProblem(null);
            try {
              const rest = state.data!.integrations;
              const { undo } = await removeIntegration(i.id);
              if (connections) await signOutOf(i, rest).catch((err: unknown) => toast(wordsFor(err)));
              const what = `Removed ${i.name}`;
              if (undo) undoToast({ what, undo: () => void undoChange(undo).catch((err: unknown) => toast(wordsFor(err))) });
              else toast(what);
            } catch (err) {
              setRemoveProblem(wordsFor(err));
              throw err;
            }
            navigate(INTEGRATIONS, { replace: true });
          }}
        >
          <ConfirmDialogConsequences>
            {hosted(i).some((p) => !severalOf(p, accounts) && ["in", "out"].includes(accountOf(p, accounts) ?? "")) && <ConfirmDialogConsequence icon="logout">Warpcore signs out and forgets the account.</ConfirmDialogConsequence>}
            <ConfirmDialogConsequence icon="checkmark">Files you edited stay in your workspace.</ConfirmDialogConsequence>
          </ConfirmDialogConsequences>
        </ConfirmDialog>
      )}
    </Page>
  );
}
