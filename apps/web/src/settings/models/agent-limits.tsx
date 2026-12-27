import { useState } from "react";
import { Banner, Button, ConfirmDialog, FieldRow, FieldRowAction, LeftMeter, SectionHeader, Skeleton } from "@unicron/ui";
import type { AgentUsage, ProviderInfo } from "@warpcore/contracts";
import type { Budget } from "@warpcore/contracts/budgets";
import { useConversation } from "../../chat/conversation-state";
import { isOwn, loadLimits, saveBudgets, useLimits } from "../../limits/store";
import { agentName, leftOf, limitLeft, money, periodWords, stopWords, USE_WORDS, usedWords } from "../../limits/words";
import { useProjects } from "../../shell/projects";
import { useToast } from "../../shell/toasts";
import { Quiet } from "./agent-order";
import { LimitForm, type Editing } from "./limit-form";
import { wordsFor } from "./words";

/** What the agent says is left, each limit of its own on a line. */
function WhatsLeft({ agent, own }: { agent: AgentUsage; own: Budget | undefined }) {
  const name = agentName(agent);
  const [checking, setChecking] = useState(false);
  const stale = agent.left === "stale";
  const first = leftOf(agent, own);
  const unknown = agent.left === "unavailable" && own?.capUsd == null;
  return (
    <div data-whats-left={agent.left} className="flex flex-col gap-4 pt-2">
      {own?.capUsd != null || agent.limits.length === 0 ? <LeftMeter value={first.quiet ? <Quiet>{first.value}</Quiet> : first.value} percent={first.percent} level={first.level} caption={first.caption} /> : null}
      {agent.limits.map((limit) => {
        const left = limitLeft(limit, limit.model === null ? own?.keepPercent : null);
        return <LeftMeter key={limit.id} value={stale ? <Quiet>{left.value}</Quiet> : left.value} percent={left.percent} level={left.level} stopAt={left.stopAt} caption={[periodWords(limit), stale ? first.caption : left.caption].filter(Boolean).join(". ")} />;
      })}
      {unknown && <Banner tone="warning" size="compact" title={`${name} doesn't share what's left, so Warpcore can't warn you before it runs out.`} />}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {stale && (
          <Button
            variant="secondary"
            size="sm"
            type="button"
            loading={checking}
            onClick={() => {
              setChecking(true);
              void loadLimits().finally(() => setChecking(false));
            }}
          >
            Check again
          </Button>
        )}
        {agent.usageUrl && (
          <Button variant="secondary" size="sm" nativeButton={false} render={<a href={agent.usageUrl} target="_blank" rel="noreferrer noopener" />}>
            {`Check in ${name}`}
          </Button>
        )}
      </div>
    </div>
  );
}

/** An agent's own part of Providers: what's left, what it did here, and how far work may go on it. */
export function AgentLimits({ provider, stacked }: { provider: ProviderInfo; stacked: boolean }) {
  const { data, failed } = useLimits();
  const { sessions } = useConversation();
  const projects = useProjects(sessions);
  const toast = useToast();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<Budget | null>(null);
  if (!data) return failed ? null : <Skeleton variant="row" />;

  const { usage, budgets } = data;
  const agent = usage.agents.find((it) => it.id === provider.id);
  if (!agent) return null;
  const mine = budgets.budgets.filter((it) => it.agentId === agent.id);
  const own = mine.find(isOwn);
  const past = mine.find((it) => it.pastPlan);
  const more = mine.filter((it) => !it.pastPlan && !isOwn(it));
  const size = stacked ? "stacked" : "default";
  const nameOf = (it: Budget) => [...it.uses.map((use) => USE_WORDS[use]), ...it.projectIds.map((id) => projects.find((p) => p.id === id)?.name ?? "A project that's gone")].join(", ");
  const said = (it: Budget) => `${stopWords(it)}${it.asksFirst ? ", asks first" : ""}`;
  const save = async (next: Budget[]) => saveBudgets({ ...budgets, budgets: next });

  return (
    <div data-agent-limits={agent.id} className="flex flex-col gap-6">
      <div>
        <SectionHeader title="What's left" level={3} />
        <WhatsLeft agent={agent} own={own} />
        <div className="pt-4">
          <FieldRow size={size} label="Used here this week">
            <span className="type-ui wrap-anywhere">{usedWords(agent.used.week, agent.cost)}</span>
          </FieldRow>
          {agent.extra && (
            <FieldRow size={size} label="Paid use this month">
              <span className="type-ui wrap-anywhere">{agent.extra.on ? (agent.extra.spentUsd === null ? "On" : `${money(agent.extra.spentUsd)}${agent.extra.limitUsd ? ` of ${money(agent.extra.limitUsd)}` : ""}`) : "Off"}</span>
            </FieldRow>
          )}
          {agent.credits !== null && (
            <FieldRow size={size} label="Credits">
              <span className="type-ui wrap-anywhere">{`${agent.credits} left`}</span>
            </FieldRow>
          )}
        </div>
      </div>
      {agent.kind !== "local" && own && (
        <div>
          <SectionHeader
            title="Your limits"
            level={3}
            action={
              <Button variant="ghost" size="sm" type="button" onClick={() => setEditing({ kind: "new" })}>
                Add a limit
              </Button>
            }
          />
          <FieldRow size={size} label={more.length > 0 ? "Everything else" : "Everything"} action={<FieldRowAction onClick={() => setEditing({ kind: "own", budget: own })}>Change</FieldRowAction>}>
            <span className="type-ui wrap-anywhere">{said(own)}</span>
          </FieldRow>
          {more.map((it) => (
            <FieldRow
              key={it.id}
              size={size}
              label={nameOf(it)}
              action={
                <>
                  <FieldRowAction onClick={() => setEditing({ kind: "own", budget: it, title: nameOf(it) })}>Change</FieldRowAction>
                  <FieldRowAction onClick={() => setRemoving(it)}>Remove</FieldRowAction>
                </>
              }
            >
              <span className="type-ui wrap-anywhere">{said(it)}</span>
            </FieldRow>
          ))}
          {agent.kind === "plan" && (
            <FieldRow
              size={size}
              label="Past the plan"
              action={
                past ? (
                  <>
                    <FieldRowAction onClick={() => setEditing({ kind: "past", budget: past })}>Change</FieldRowAction>
                    <FieldRowAction onClick={() => setRemoving(past)}>Turn off</FieldRowAction>
                  </>
                ) : (
                  <FieldRowAction onClick={() => setEditing({ kind: "past", budget: null })}>Turn on</FieldRowAction>
                )
              }
            >
              <span className="type-ui wrap-anywhere">{past ? said(past) : "Off"}</span>
            </FieldRow>
          )}
        </div>
      )}
      {editing && <LimitForm editing={editing} agent={agent} mine={mine} projects={projects} onClose={() => setEditing(null)} onSave={(it) => save([...budgets.budgets.filter((other) => other.id !== it.id), it])} />}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing?.pastPlan ? `Stop using ${agentName(agent)} past the plan?` : `Remove the limit for ${removing ? nameOf(removing) : ""}?`}
        confirmLabel={removing?.pastPlan ? "Turn off" : "Remove"}
        onConfirm={() => save(budgets.budgets.filter((it) => it.id !== removing?.id)).catch((err: unknown) => toast("That didn't save", { description: wordsFor(err) }))}
      />
    </div>
  );
}
