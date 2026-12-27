import { useEffect, useState } from "react";
import type { Automation } from "@warpcore/contracts";
import { api } from "../chat/api";

/** A project's automations, or the ones that ran in a chat. None while they're read, or when they can't be. */
export function useAutomations(of: { projectId: string } | { sessionId: string }): Automation[] {
  const [list, setList] = useState<Automation[]>([]);
  const projectId = "projectId" in of ? of.projectId : null;
  const sessionId = "sessionId" in of ? of.sessionId : null;
  useEffect(() => {
    let current = true;
    const runs = sessionId ? api.automationRuns() : Promise.resolve([]);
    Promise.all([api.automations(), runs]).then(
      ([all, ran]) => {
        const here = new Set(ran.filter((run) => run.sessionId === sessionId).map((run) => run.automationId));
        if (current) setList(all.filter((it) => (projectId ? it.projectId === projectId : here.has(it.id))));
      },
      () => current && setList([]),
    );
    return () => {
      current = false;
    };
  }, [projectId, sessionId]);
  return list;
}
