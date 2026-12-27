import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Automation, AutomationRun } from "@warpcore/contracts";
import type { WorkPull } from "@warpcore/contracts/pulls";
import { api, AUTOMATIONS_CHANGED } from "../chat/api";
import { readPulls } from "../chat/pulls-api";
import { useConversation } from "../chat/conversation-state";
import { TASKS_CHANGED, useNeedsYou, usePolling } from "../tasks/tasks-state";
import { placesOf, type Places } from "./place-status";
import { useRunningTasks } from "./running";

/** An automation or a pull request that changes by itself shows within this. */
const LOOK_MS = 60_000;
const LOOKED_KEY = "warpcore.automationsLooked";

/** When the person last opened Automations on this device. The first look starts with everything known. */
function lastLooked(): number {
  try {
    const kept = Number(localStorage.getItem(LOOKED_KEY));
    if (kept) return kept;
  } catch {
    // Not kept: what's there now isn't new.
  }
  return keepLooked();
}
function keepLooked(): number {
  const now = Date.now();
  try {
    localStorage.setItem(LOOKED_KEY, String(now));
  } catch {
    // Lasts as long as the page does.
  }
  return now;
}

/** Works out what every place in the sidebar is doing, and says so whenever that changes. It draws nothing. */
export function PlacesWatch({ onAutomations, tell }: { /** The Automations page is showing. */ onAutomations: boolean; tell: (places: Places) => void }) {
  const { sessions, unread } = useConversation();
  const { tasks: waiting } = useNeedsYou();
  const { running } = useRunningTasks(true);
  const [plans, setPlans] = useState<{ automations: Automation[]; runs: AutomationRun[] }>({ automations: [], runs: [] });
  const [pulls, setPulls] = useState<WorkPull[]>([]);
  const [looked, setLooked] = useState(lastLooked);

  // Opening the page clears what was new. One made while it's open is new until the next time.
  useEffect(() => {
    if (onAutomations) setLooked(keepLooked());
  }, [onAutomations]);

  // Quiet when either fails: the row keeps what it had, and the next look will do.
  const readPlans = useCallback(() => void Promise.all([api.automations(), api.automationRuns()]).then(([automations, runs]) => setPlans({ automations, runs }), () => undefined), []);
  const lookAtPulls = useCallback(() => void readPulls().then(setPulls, () => undefined), []);
  usePolling(readPlans, LOOK_MS);
  usePolling(lookAtPulls, LOOK_MS);
  useEffect(() => {
    window.addEventListener(AUTOMATIONS_CHANGED, readPlans);
    window.addEventListener(TASKS_CHANGED, lookAtPulls);
    return () => {
      window.removeEventListener(AUTOMATIONS_CHANGED, readPlans);
      window.removeEventListener(TASKS_CHANGED, lookAtPulls);
    };
  }, [readPlans, lookAtPulls]);

  const places = useMemo(() => placesOf({ sessions, unread, waiting, running: running?.tasks ?? [], ...plans, pulls, looked }), [sessions, unread, waiting, running, plans, pulls, looked]);
  const say = useRef(tell);
  say.current = tell;
  useEffect(() => say.current(places), [places]);
  return null;
}
