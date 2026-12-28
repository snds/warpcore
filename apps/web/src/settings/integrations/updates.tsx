import { useState } from "react";
import { AdaptiveDialog, Banner, Button, EmptyState, Icon, ListRow, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@unicron/ui";
import type { Integration, PartAsk, PartChange, PartChoice } from "@warpcore/contracts/integrations";
import { counted, meta } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { RowGroup } from "../../shell/row-group";
import { useToast } from "../../shell/toasts";
import { wordsFor } from "../models/words";
import { INTEGRATIONS, LastUpdated, notReady, OpenLink, Page, Tile } from "./shared";
import { checkIntegrations, updateIntegration, useIntegrations } from "./store";
import { CHOICE_WORDS, licenseWords, startingChoice, toDecide, updatesOf } from "./words";

/** One part's answer, or the same for all of them; each says what it does. */
function Answer({ label, value, can, disabled, onChange }: { label: string; value: PartChoice | null; can: readonly PartChoice[]; disabled: boolean; onChange: (next: PartChoice) => void }) {
  return (
    <Select items={Object.fromEntries(can.map((c) => [c, CHOICE_WORDS[c].word]))} value={value} disabled={disabled} onValueChange={(next) => next && onChange(next as PartChoice)}>
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue placeholder="Set all" />
      </SelectTrigger>
      <SelectContent align="end">
        {can.map((c) => (
          <SelectItem key={c} value={c}>
            <span className="flex flex-col">
              {CHOICE_WORDS[c].word}
              {CHOICE_WORDS[c].does && <span className="type-caption text-text-secondary">{CHOICE_WORDS[c].does}</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** `Skill and 2 packages changed`, or the versions when one part moved. */
function whatChanged(i: Integration): string {
  const changes = i.update?.changes ?? [];
  const moved = changes.filter((c) => c.what === "changed");
  const one = moved.length === 1 ? moved[0]! : null;
  if (one?.now?.version && one.to?.version && one.now.version !== one.to.version) return `${one.name} ${one.now.version} to ${one.to.version}`;
  const fresh = changes.filter((c) => c.what === "new").length;
  return meta(moved.length > 0 && `${counted(moved.length, "part")} changed`, fresh > 0 && `${fresh} new`);
}
function whyWaits(changes: PartChange[]): string {
  const license = changes.filter((c) => c.decide === "licence").length;
  const gone = changes.filter((c) => c.decide === "gone").length;
  return meta(license > 0 && `${counted(license, "part")} with a new license`, gone > 0 && `${counted(gone, "part")} gone from the repo`);
}

/** Each integration in turn: an answer for each part that needs one, and a yes for anything new that would run. */
export function DecideUpdates({ list, onClose }: { list: Integration[]; onClose: () => void }) {
  const toast = useToast();
  // The list as it was asked about: each answer changes what the server says next.
  const [steps] = useState(list);
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<Record<string, PartChoice>>({});
  const [asks, setAsks] = useState<PartAsk[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const i = steps[step]!;
  const decide = toDecide(i);
  const choices = Object.fromEntries(decide.map((c) => [c.part, picked[c.part] ?? startingChoice(c, i.parts.find((p) => p.id === c.part)?.group)]));
  const shared = (decide[0]?.can ?? []).filter((x) => decide.every((c) => c.can.includes(x)));
  const relicensed = decide.find((c) => c.decide === "licence");
  const last = step === steps.length - 1;
  const next = () => {
    setPicked({});
    setAsks([]);
    setProblem(null);
    if (last) onClose();
    else setStep(step + 1);
  };
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await updateIntegration(i, choices, asks.map((a) => a.id));
      if (answer.asks.length) setAsks([...asks, ...answer.asks]);
      else {
        toast(`Updated ${i.name}`);
        next();
      }
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AdaptiveDialog
      open
      size="form"
      overline={steps.length > 1 ? `${step + 1} of ${steps.length}` : undefined}
      title={asks.length ? `Let ${i.name} bring these?` : relicensed ? `${i.name} has a new license` : decide.length ? `Parts of ${i.name} are gone` : `Update ${i.name}?`}
      description={asks.length ? "They can run code on your computer." : undefined}
      onOpenChange={(open) => !open && !busy && onClose()}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={next}>
            {decide.length ? "Decide later" : "Not now"}
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {asks.length ? "Allow and update" : decide.length ? "Save" : "Update"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {asks.length > 0 ? (
          <RowGroup label="What it brings">
            {asks.map((a) => (
              <ListRow key={a.id} role="listitem" leading={<Icon name="terminal" tone="muted" />} title={a.tool.name ?? a.id.split("/").pop()} />
            ))}
          </RowGroup>
        ) : (
          <>
            {relicensed && (
              <div className="flex items-center gap-4 rounded-xl bg-surface-sunken px-4 py-3">
                <span className="flex flex-col">
                  <span className="type-caption text-text-secondary">Was</span>
                  <span className="type-ui text-text-body">{licenseWords(relicensed.now?.licence)}</span>
                </span>
                <Icon name="arrow--right" tone="muted" />
                <span className="flex flex-1 flex-col">
                  <span className="type-caption text-text-secondary">Now</span>
                  <span className="type-ui text-text-body">{licenseWords(relicensed.to?.licence)}</span>
                </span>
                {i.location && <OpenLink href={i.location}>Open the repo</OpenLink>}
              </div>
            )}
            {decide.length > 0 ? (
              <RowGroup label="Parts" title={counted(decide.length, "part")} action={decide.length > 2 && shared.length > 1 && <Answer label="Set all" value={null} can={shared} disabled={busy} onChange={(to) => setPicked(Object.fromEntries(decide.map((c) => [c.part, to])))} />}>
                {decide.map((c) => (
                  <ListRow
                    key={c.part}
                    role="listitem"
                    title={c.name}
                    action={<Answer label={c.name} value={choices[c.part]!} can={c.can} disabled={busy} onChange={(to) => setPicked({ ...picked, [c.part]: to })} />}
                  />
                ))}
              </RowGroup>
            ) : (
              <RowGroup label="What changed">
                {(i.update?.changes ?? []).map((c) => (
                  <ListRow key={c.part} role="listitem" size="compact" metaStyle="plain" title={c.name} meta={c.what === "new" ? "New, starts off" : c.now?.version && c.to?.version && c.now.version !== c.to.version ? `${c.now.version} to ${c.to.version}` : undefined} />
                ))}
              </RowGroup>
            )}
            {decide.length > 0 && (
              <p className="flex items-center gap-2 type-caption text-text-secondary">
                <Icon name="devices" />
                Saved for all your devices
              </p>
            )}
          </>
        )}
        {problem && <Banner tone="critical" size="compact" title="It wasn't updated" body={problem} />}
      </div>
    </AdaptiveDialog>
  );
}

/** Every integration with something new: the ones that only need a press, and the ones that need an answer. */
export function UpdatesPage() {
  const state = useIntegrations();
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<Integration[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = notReady(state);
  if (waiting) return <Page title="Updates">{waiting}</Page>;
  const all = state.data!.integrations.filter((i) => i.on);
  const { ready, decide } = updatesOf(all);
  const checked = all.map((i) => i.update?.checked).filter((t): t is string => Boolean(t)).sort()[0];
  const failures = all.filter((i) => i.update?.failed).map((i) => ({ name: i.name, why: `${i.name} couldn't be checked`, again: "Will try again tomorrow" }));
  const updateAll = async () => {
    setProblem(null);
    // One at a time: what would bring something that runs opens as a question instead.
    const ask: Integration[] = [];
    for (const i of ready) {
      setUpdating(i.id);
      try {
        if ((await updateIntegration(i)).asks.length) ask.push(i);
      } catch (err) {
        setProblem(`${i.name}: ${wordsFor(err)}`);
      }
    }
    setUpdating(null);
    if (ask.length || decide.length) setDeciding([...ask, ...decide]);
  };
  const row = (i: Integration, line: string, button: string) => (
    <ListRow
      key={i.id}
      role="listitem"
      size="compact" metaStyle="plain"
      leading={<Tile name={i.name} />}
      title={i.name}
      meta={line}
      action={
        <Button size="sm" variant="secondary" loading={updating === i.id} disabled={updating !== null} onClick={() => setDeciding([i])}>
          {button}
        </Button>
      }
    />
  );
  return (
    <Page title="Updates">
      <h1 className="sr-only">Updates</h1>
      <div className="flex items-center justify-between gap-4">
        <LastUpdated
          word="Last checked"
          at={checked}
          busy={checking}
          failures={failures}
          label="Check for updates"
          onRefresh={() => {
            setChecking(true);
            void checkIntegrations().finally(() => setChecking(false));
          }}
        />
        {ready.length + decide.length > 1 && (
          <Button loading={updating !== null} onClick={() => void updateAll()}>
            Update all
          </Button>
        )}
      </div>
      {problem && <Banner tone="critical" size="compact" title="Not everything updated" body={problem} />}
      {ready.length > 0 && (
        <RowGroup label="Ready" title="Ready">
          {ready.map((i) => row(i, whatChanged(i), "Update"))}
        </RowGroup>
      )}
      {decide.length > 0 && (
        <RowGroup label="Needs a decision" title="Needs a decision">
          {decide.map((i) => row(i, whyWaits(toDecide(i)), "Decide"))}
        </RowGroup>
      )}
      {ready.length + decide.length === 0 && <EmptyState icon="checkmark" title="Everything is up to date" actionLabel="See your integrations" onAction={() => navigate(INTEGRATIONS)} />}
      {deciding && <DecideUpdates list={deciding} onClose={() => setDeciding(null)} />}
    </Page>
  );
}
