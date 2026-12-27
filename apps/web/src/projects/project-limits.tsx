import { settingsPath } from "../chat/route";
import { useLimits } from "../limits/store";
import { lineName, stopWords, USE_WORDS } from "../limits/words";
import { onThisComputer } from "../shell/projects";
import { useViewer } from "../shell/status";
import { Line, Part } from "./about-parts";

/** The limits that count for this project's work: its own first, then those for everything. */
export function ProjectLimits({ projectId }: { projectId: string }) {
  return onThisComputer(useViewer()) ? <Limits projectId={projectId} /> : null;
}

function Limits({ projectId }: { projectId: string }) {
  const { data } = useLimits();
  if (!data) return null;
  const { budgets } = data.budgets;
  const limited = budgets.filter((it) => it.keepPercent || it.capUsd !== null || it.keepCredits !== null);
  const own = limited.filter((it) => it.projectIds.includes(projectId));
  // A limit of the project's own takes the place of its agent's, but not of what's paid past the plan.
  const rest = limited.filter((it) => it.projectIds.length === 0 && !own.some((mine) => mine.agentId === it.agentId && mine.pastPlan === it.pastPlan));
  const rows = [...own, ...rest].flatMap((it) => {
    const agent = data.usage.agents.find((other) => other.id === it.agentId);
    return agent ? [{ it, agent }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <Part title="Limits">
      <ul>
        {rows.map(({ it, agent }) => (
          <Line key={it.id} name={[lineName(it, agent), ...it.uses.map((use) => USE_WORDS[use].toLowerCase())].join(", ")} detail={stopWords(it)} href={settingsPath("models", agent.id)} />
        ))}
      </ul>
    </Part>
  );
}
