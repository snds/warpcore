import { useEffect, useState } from "react";
import { AdaptivePopover, Command, CommandGroup, CommandItem, CommandList, CommandSeparator, FilterChip, Icon, LeftRing, Tooltip, TooltipContent, TooltipDetail, TooltipTrigger } from "@unicron/ui";
import type { AgentUsage } from "@warpcore/contracts";
import type { Budget, ChatBudget } from "@warpcore/contracts/budgets";
import { inOrder, nextBudget, useLimits } from "../limits/store";
import { leftOf, lineName, type Left } from "../limits/words";
import { navigate } from "../shell/navigation";
import { useToast } from "../shell/toasts";
import { wordsFor } from "./api";
import { useConversation } from "./conversation-state";
import { settingsPath } from "./route";

const Ring = ({ left }: { left: Left }) => (left.percent === undefined ? null : <LeftRing percent={left.percent} level={left.level} label={null} />);

/** Whose turn it is to answer, and what they have left (canvas, "The default always shows"). Picking another is for this chat. */
export function AgentPicker() {
  const { alias, projectId, repo, budgetId, setBudgetId, live } = useConversation();
  const { data } = useLimits();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState<ChatBudget | null>(null);
  const inRepo = repo !== null;
  // A reply that ended used some, so it's asked again then too.
  const answering = live !== null;
  useEffect(() => {
    if (!alias || !data) return;
    let current = true;
    nextBudget({ alias, projectId, budgetId, repo: inRepo }).then(
      (it) => current && setNext(it),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [alias, answering, budgetId, data, inRepo, projectId]);

  const shown = next?.budget ?? next?.paused?.budget;
  const agentOf = (it: Budget): AgentUsage | undefined => data?.usage.agents.find((agent) => agent.id === it.agentId);
  const agent = shown && agentOf(shown);
  if (!data || !alias || !next || !shown || !agent) return null;

  const left = leftOf(agent, shown);
  const name = lineName(shown, agent);
  // Past a plan there's nothing to use until the plan is used up.
  const rows = inOrder(data.budgets, alias).filter((it) => next.agents.includes(it.agentId) && agentOf(it) && (!it.pastPlan || agentOf(it)!.limits.some((limit) => limit.model === null && limit.leftPercent <= 0)));
  const first = rows[0]?.id;
  // A limit of the project's own stands for its agent here.
  const on = rows.find((it) => it.agentId === shown.agentId && it.pastPlan === shown.pastPlan)?.id;
  const pick = (it: Budget) => {
    setOpen(false);
    void setBudgetId(it.id === first ? null : it.id).catch((err: unknown) => toast("Couldn't change the agent", { description: wordsFor(err) }));
  };
  const chip = (
    <FilterChip kind="trigger" mark={left.percent === undefined ? undefined : <Ring left={left} />} icon={left.percent === undefined ? "machine-learning-model" : undefined} keepCase data-agent-chip="" aria-label={`Agent: ${name}, ${left.value}`}>
      {name}
    </FilterChip>
  );
  return (
    <Tooltip disabled={open}>
      <AdaptivePopover open={open} onOpenChange={setOpen} title="Agent" side="top" align="start" trigger={<TooltipTrigger render={chip} />}>
        <Command label="Agent">
          <CommandList>
            <CommandGroup>
              {rows.map((it) => {
                const its = leftOf(agentOf(it), it);
                return (
                  <CommandItem key={it.id} value={it.id} onSelect={() => pick(it)} aria-current={it.id === on ? "true" : undefined}>
                    <span className="flex size-5 shrink-0 items-center justify-center">
                      <Ring left={its} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{lineName(it, agentOf(it)!)}</span>
                      <span className={`truncate type-caption text-text-secondary ${its.quiet ? "italic" : ""}`}>{its.value}</span>
                    </span>
                    {it.id === first && <span className="shrink-0 type-caption text-text-secondary">Default</span>}
                    {it.id === on && <Icon name="checkmark" size="sm" />}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              <CommandItem
                value="providers"
                onSelect={() => {
                  setOpen(false);
                  navigate(settingsPath("models"));
                }}
              >
                <Icon name="settings--adjust" />
                <span className="min-w-0 flex-1 truncate">Order and limits</span>
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </AdaptivePopover>
      <TooltipContent>
        <TooltipDetail title={name} detail={left.value}>
          {left.caption}
        </TooltipDetail>
      </TooltipContent>
    </Tooltip>
  );
}
