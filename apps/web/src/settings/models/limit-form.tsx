import { useId, useState } from "react";
import { AdaptiveDialog, Button, FilterChip, FilterChipGroup, NativeSelect, NativeSelectOption, TextField, ToggleRow } from "@unicron/ui";
import type { AgentUsage } from "@warpcore/contracts";
import type { Budget, BudgetUse } from "@warpcore/contracts/budgets";
import { agentName, USE_WORDS } from "../../limits/words";
import { wordsFor } from "./words";

/** `new`: one more, for some of the work. `past`: what's paid once the plan is used up. */
export type Editing = { kind: "new" } | { kind: "own"; budget: Budget; title?: string } | { kind: "past"; budget: Budget | null };

const USES: BudgetUse[] = ["automations", "helpers", "chats"];
const MAX_USD = 10_000;

/** A share of a plan, dollars, or credits: whichever the agent counts in. */
type Unit = "percent" | "dollars" | "credits";
const FIELD: Record<Unit, { label: string; bad: string }> = {
  percent: { label: "Stop when this much is left (%)", bad: "A whole number, 1 to 99." },
  dollars: { label: "Most to spend ($)", bad: `More than $0, up to $${MAX_USD.toLocaleString("en-US")}.` },
  credits: { label: "Stop when this many credits are left", bad: "A number, 0 or more." },
};

/** What was typed, or null when it isn't a limit. */
export function typed(text: string, unit: Unit): number | null {
  const plain = text.trim().replace(/^\$|%$/g, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  const n = Number(plain);
  if (unit === "percent") return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
  return unit === "credits" ? n : n > 0 && n <= MAX_USD ? n : null;
}

/** One limit: what it's for, where it stops, and whether work asks before it moves on to this agent. */
export function LimitForm({ editing, agent, mine, projects, onSave, onClose }: { editing: Editing; agent: AgentUsage; mine: Budget[]; projects: { id: string; name: string }[]; onSave: (it: Budget) => Promise<void>; onClose: () => void }) {
  const formId = useId();
  const selectId = useId();
  const was = editing.kind === "new" ? null : editing.budget;
  const past = editing.kind === "past";
  // Only ChatGPT sells credits ahead; the others bill the month.
  const unit: Unit = past ? (agent.id === "chatgpt" ? "credits" : "dollars") : agent.kind === "plan" ? "percent" : "dollars";
  const taken = (it: { use?: BudgetUse; project?: string }) => mine.some((other) => !other.pastPlan && (it.use ? other.uses.includes(it.use) : other.projectIds.includes(it.project!)));
  const free = [...USES.filter((use) => !taken({ use })).map((use) => ({ value: `use:${use}`, words: USE_WORDS[use] })), ...projects.filter((it) => !taken({ project: it.id })).map((it) => ({ value: `project:${it.id}`, words: it.name }))];
  const [target, setTarget] = useState(free[0]?.value ?? "");
  const start = was && (unit === "percent" ? was.keepPercent : unit === "credits" ? was.keepCredits : was.capUsd);
  const [amount, setAmount] = useState(start ? String(start) : "");
  const [every, setEvery] = useState<Budget["capEvery"]>(past ? "month" : (was?.capEvery ?? "week"));
  const [asks, setAsks] = useState(was?.asksFirst ?? false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const name = agentName(agent);
  // An agent's own limit may be left empty: then it has none.
  const optional = editing.kind === "own" && !editing.title;
  const n = typed(amount, unit);
  const empty = amount.trim() === "";
  const bad = n === null && !(optional && empty);
  const title = past ? `${name}, past the plan` : editing.kind === "new" ? `Add a limit for ${name}` : (editing.title ?? name);

  const save = async () => {
    if (busy) return;
    setTried(true);
    if (bad || (editing.kind === "new" && !target)) return;
    setBusy(true);
    setProblem(null);
    const [kind, value] = [target.slice(0, target.indexOf(":")), target.slice(target.indexOf(":") + 1)];
    try {
      await onSave({
        ...(was ?? { id: crypto.randomUUID(), name: name.slice(0, 60), agentId: agent.id, pastPlan: past, uses: !past && kind === "use" ? [value as BudgetUse] : [], projectIds: !past && kind === "project" ? [value] : [] }),
        keepPercent: unit === "percent" ? n : null,
        capUsd: unit === "dollars" ? n : null,
        keepCredits: unit === "credits" ? n : null,
        capEvery: every,
        asksFirst: asks,
      });
      onClose();
    } catch (err) {
      setProblem(wordsFor(err));
      setBusy(false);
    }
  };

  return (
    <AdaptiveDialog
      open
      size="form"
      title={title}
      onOpenChange={(open) => !open && !busy && onClose()}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label={title}
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          // It opens over the agent's own form.
          e.stopPropagation();
          void save();
        }}
      >
        {editing.kind === "new" && (
          <div className="flex flex-col gap-1">
            <label className="type-caption text-text-secondary" htmlFor={selectId}>
              For
            </label>
            <NativeSelect id={selectId} value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}>
              {free.map((it) => (
                <NativeSelectOption key={it.value} value={it.value}>
                  {it.words}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
        <TextField label={FIELD[unit].label} inputMode="decimal" autoComplete="off" value={amount} placeholder={optional ? "No limit" : undefined} disabled={busy} required={!optional} onChange={(e) => setAmount(e.target.value)} error={tried && bad ? FIELD[unit].bad : undefined} />
        {unit === "dollars" && !past && (
          <FilterChipGroup type="single" label="Every" value={every} onValueChange={(next) => (next === "week" || next === "month") && setEvery(next)}>
            <FilterChip value="week">A week</FilterChip>
            <FilterChip value="month">A month</FilterChip>
          </FilterChipGroup>
        )}
        {/* Setting a paid limit is the OK to spend up to it (Sean, 2026-12-29). */}
        <ToggleRow label="Ask before moving on to it" description={unit !== "percent" && !(optional && empty) ? "When this is off, work spends up to your limit without asking." : undefined} checked={asks} disabled={busy} onCheckedChange={setAsks} />
        {past && agent.extra?.on === false && (
          <p className="type-caption text-text-secondary">
            {`Paid use is off in ${name}. `}
            {agent.usageUrl && (
              <a className="underline" href={agent.usageUrl} target="_blank" rel="noreferrer noopener">
                Turn on paid use
              </a>
            )}
          </p>
        )}
        {problem && (
          <p role="alert" className="type-caption text-critical-text">
            {problem}
          </p>
        )}
      </form>
    </AdaptiveDialog>
  );
}
