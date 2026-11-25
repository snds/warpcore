import type { ActivityKind, AgentStatus, LinearPort, PlanStep } from "./port";

/** Linear in memory, for tests and the dev server. `fail` makes the next N calls throw. */
export function fakeLinear() {
  let n = 0;
  const issues = new Map<string, { id: string; marker: string; title: string; description: string; status: AgentStatus; history: AgentStatus[] }>();
  const sessions = new Map<string, { issueId: string; links: { label: string; url: string }[]; plan: PlanStep[]; activities: { kind: ActivityKind; body: string; ephemeral: boolean }[] }>();
  const calls: string[] = [];
  let failing = 0;
  const step = (name: string) => {
    calls.push(name);
    if (failing > 0) {
      failing -= 1;
      throw new Error("Linear is unreachable");
    }
  };
  const port: LinearPort = {
    async ensureIssue({ marker, title, description, status }) {
      step("ensureIssue");
      const found = [...issues.values()].find((i) => i.marker === marker);
      if (found) return { issueId: found.id, url: `https://linear.app/sea/issue/${found.id}` };
      const id = `SEA-${++n}`;
      issues.set(id, { id, marker, title, description, status, history: [status] });
      return { issueId: id, url: `https://linear.app/sea/issue/${id}` };
    },
    async openSession({ issueId, links }) {
      step("openSession");
      const id = `as-${++n}`;
      sessions.set(id, { issueId, links, plan: [], activities: [] });
      return { agentSessionId: id };
    },
    async activity({ agentSessionId, kind, body, ephemeral }) {
      step("activity");
      sessions.get(agentSessionId)!.activities.push({ kind, body, ephemeral });
    },
    async plan({ agentSessionId, steps }) {
      step("plan");
      sessions.get(agentSessionId)!.plan = steps;
    },
    async status({ issueId, status }) {
      step("status");
      const issue = issues.get(issueId)!;
      issue.status = status;
      issue.history.push(status);
    },
  };
  return { port, issues, sessions, calls, fail: (times = 1) => void (failing = times) };
}
