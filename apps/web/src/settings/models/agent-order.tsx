import { useEffect, useState } from "react";
import { DropdownMenuItem, EmptyState, LeftMeter, LeftRing, ListRow, moveItem, SectionHeader, SegmentedToggle, SegmentedToggleItem, Skeleton, SortableList, useAppFrame } from "@unicron/ui";
import type { AliasInfo, ProviderInfo } from "@warpcore/contracts";
import type { Budget } from "@warpcore/contracts/budgets";
import { aliasLabel } from "../../chat/auto-alias";
import { modelName } from "../../chat/provenance";
import { settingsPath } from "../../chat/route";
import { inOrder, isOwn, loadLimits, saveBudgets, useLimits } from "../../limits/store";
import { leftOf, lineName } from "../../limits/words";
import { counted, meta } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { useToast } from "../../shell/toasts";
import { list, wordsFor } from "./words";

/** What a list's order looks like once the shown rows are put in another: rows this job doesn't show keep their place. */
export function reorder(whole: readonly string[], shown: readonly string[]): string[] {
  const next = [...shown];
  return whole.map((id) => (shown.includes(id) ? next.shift()! : id));
}

/**
 * Providers on one computer: each connected agent in the order work uses them, with what's left in its own unit. Paid
 * use past a plan is a row of its own, so it has its own place in line. A row opens the agent, where its limits are.
 */
export function AgentOrder({ providers, aliases }: { providers: ProviderInfo[]; aliases: AliasInfo[] }) {
  const { data, failed } = useLimits();
  const { phone } = useAppFrame();
  const toast = useToast();
  const [alias, setAlias] = useState(aliases[0]?.alias ?? "general");
  const connected = providers.filter((it) => it.connected);
  // One that was just connected has a place in line, and something left.
  const who = connected.map((it) => it.id).join();
  useEffect(() => void loadLimits(), [who]);
  if (!data)
    return failed ? (
      <EmptyState size="sm" tone="critical" title="What's left couldn't be loaded" actionLabel="Try again" onAction={() => void loadLimits()} />
    ) : (
      <Skeleton variant="row" />
    );

  const { usage, budgets } = data;
  const rows = inOrder(budgets, alias).flatMap((budget) => {
    const provider = connected.find((it) => it.id === budget.agentId);
    const model = provider?.aliases.find((it) => it.alias === alias)?.model;
    return provider && model ? [{ id: budget.id, name: lineName(budget, { id: provider.id, name: provider.label }), budget, provider, model }] : [];
  });
  const move = (ids: string[]) => {
    const whole = inOrder(budgets, alias).map((it) => it.id);
    saveBudgets({ ...budgets, order: { ...budgets.order, [alias]: reorder(whole, ids) } }).catch((err: unknown) => toast("Couldn't change the order", { description: wordsFor(err) }));
  };
  const ids = rows.map((it) => it.id);
  const others = (own: Budget) => budgets.budgets.filter((it) => it.agentId === own.agentId && !it.pastPlan && !isOwn(it)).length;

  const jobs =
    aliases.length > 1 ? (
      <SegmentedToggle size="sm" aria-label="For" value={alias} onValueChange={setAlias}>
        {aliases.map((it) => (
          <SegmentedToggleItem key={it.alias} value={it.alias}>
            {aliasLabel(it.alias)}
          </SegmentedToggleItem>
        ))}
      </SegmentedToggle>
    ) : undefined;

  return (
    <div data-agent-order="" className="flex flex-col gap-3">
      <SectionHeader title="Used in this order" level={3} action={phone ? undefined : jobs} />
      {phone && jobs}
      <SortableList aria-label={`Used for ${aliasLabel(alias)}, in order`} items={rows} onReorder={move}>
        {({ id, name, budget, provider, model }, { handle, index }) => {
          const agent = usage.agents.find((it) => it.id === provider.id);
          const left = leftOf(agent, budget);
          const extra = isOwn(budget) ? others(budget) : 0;
          return (
            <ListRow
              data-agent={id}
              leading={handle}
              title={name}
              metaStyle="plain"
              meta={phone ? left.value : meta(!budget.pastPlan && (provider.names?.length ? list(provider.names) : modelName(model)), budget.asksFirst && "Asks first", extra > 0 && counted(extra, "more limit"))}
              status={
                phone ? (
                  left.percent !== undefined && <LeftRing percent={left.percent} level={left.level} label={null} />
                ) : (
                  <LeftMeter className="w-52" value={left.quiet ? <Quiet>{left.value}</Quiet> : left.value} percent={left.percent} level={left.level} stopAt={left.stopAt} caption={left.caption} />
                )
              }
              onClick={() => navigate(settingsPath("models", provider.id))}
              mainRender={<span id={budget.pastPlan ? undefined : `provider-row-${provider.id}`} />}
              keepStatus
              menu={
                <>
                  <DropdownMenuItem disabled={index === 0} onClick={() => move(moveItem(ids, index, index - 1))}>
                    Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={index === rows.length - 1} onClick={() => move(moveItem(ids, index, index + 1))}>
                    Move down
                  </DropdownMenuItem>
                </>
              }
            />
          );
        }}
      </SortableList>
    </div>
  );
}

/** What nobody could say, in a quieter voice (Sean, 2026-12-26). */
export const Quiet = ({ children }: { children: string }) => <em className="text-text-secondary">{children}</em>;
