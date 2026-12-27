import { useEffect, useMemo, useRef, type ComponentProps } from "react";
import { LeftBars, LeftRing, type SidebarFoot } from "@unicron/ui";
import type { AgentUsage } from "@warpcore/contracts";
import { settingsPath } from "../chat/route";
import { modelName } from "../chat/provenance";
import { navigate } from "../shell/navigation";
import { inOrder, isOwn, useLimits, type Limits } from "./store";
import { agentName, leftOf, tokens, until, type Left } from "./words";

type Foot = ComponentProps<typeof SidebarFoot>;
export type SidebarLeft = { meter?: Foot["account"]["meter"]; meterTip?: Foot["account"]["meterTip"]; status?: Foot["status"] };

type Row = { agent: AgentUsage; name: string; left: Left; resets: string | null };

/** Each agent once, in the order chats use them. */
export function agentRows({ usage, budgets }: Limits): Row[] {
  return inOrder(budgets, "general")
    .filter(isOwn)
    .flatMap((own) => {
      const agent = usage.agents.find((it) => it.id === own.agentId);
      if (!agent) return [];
      const first = own.capUsd === null ? (agent.limits.find((it) => it.model === null) ?? agent.limits[0]) : undefined;
      return [{ agent, name: agentName(agent), left: leftOf(agent, own), resets: first?.resetsAt ?? null }];
    });
}

/** The line over the name, only when the agent in use is close to its limit or past it. */
export function lowWords(rows: Row[]): { text: string; left: Left } | null {
  const counted = rows.filter((it) => it.left.percent !== undefined);
  const first = rows[0];
  if (!first || first.left.percent === undefined) return null;
  const used = (it: Row) => it.left.percent !== undefined && it.left.percent <= (it.left.stopAt ?? 0);
  if (used(first)) {
    const next = rows.find((it) => !used(it) && it.agent.left !== "signed-out");
    return next ? { text: `Using ${next.name}`, left: next.left } : { text: counted.length === 1 ? `${first.name} is used up` : "Your plans are used up", left: first.left };
  }
  if (first.left.level === "ok") return null;
  const amount = first.left.value.replace(/, stops at .*/, "");
  return { text: `${first.name}: ${amount}${first.resets ? ` until ${until(first.resets)}` : ""}`, left: first.left };
}

const used = ({ used: { today } }: AgentUsage) => today.inputTokens + today.outputTokens;

/** What each agent has left, and what it did here today. */
function Tip({ rows }: { rows: Row[] }) {
  const today = rows.reduce((sum, { agent }) => sum + used(agent), 0);
  return (
    <span data-slot="whats-left" className="flex w-64 flex-col gap-2 py-0.5">
      <span className="type-label">What's left</span>
      {rows.map(({ agent, name, left }) => {
        const models = [...new Set(agent.models.map((it) => modelName(it.model)))].join(", ");
        return (
          <span key={agent.id} className="grid grid-cols-[--spacing(4)_minmax(0,1fr)_auto] items-center gap-x-2">
            <span className="flex">{left.percent !== undefined && <LeftRing percent={left.percent} level={left.level} label={null} />}</span>
            <span className="truncate type-label">{name}</span>
            <span className={`text-end ${left.quiet ? "italic opacity-80" : ""}`}>{left.value}</span>
            {used(agent) > 0 && (
              <>
                <span className="col-start-2 truncate opacity-80">{models}</span>
                <span className="text-end opacity-80">{`${tokens(used(agent))} used`}</span>
              </>
            )}
          </span>
        );
      })}
      <span className="opacity-80">{today > 0 ? `${tokens(today)} tokens used in Warpcore today. Plans count your use everywhere.` : "No tokens used today."}</span>
    </span>
  );
}

const toProviders = () => navigate(settingsPath("models"));

/** Reads what's left while the sidebar shows, and tells it what to draw at its foot. */
export function SidebarLeftWatch({ tell }: { tell: (left: SidebarLeft) => void }) {
  const { data } = useLimits();
  const foot = useMemo((): SidebarLeft => {
    if (!data) return {};
    const rows = agentRows(data);
    const bars = rows.flatMap(({ agent, name, left }) => (left.percent === undefined ? [] : [{ id: agent.id, name, percent: left.percent, level: left.level }]));
    const low = lowWords(rows);
    return {
      ...(bars.length > 0 && {
        // In the person's own row, which opens Profile: the bars have a place of their own to go.
        meter: (
          <span
            className="flex"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              toProviders();
            }}
          >
            <LeftBars items={bars} />
          </span>
        ),
        meterTip: <Tip rows={rows} />,
      }),
      ...(low && { status: { mark: low.left.percent === undefined ? undefined : <LeftRing percent={low.left.percent} level={low.left.level} label={null} />, text: low.text, onClick: toProviders } }),
    };
  }, [data]);
  const say = useRef(tell);
  say.current = tell;
  useEffect(() => say.current(foot), [foot]);
  return null;
}
