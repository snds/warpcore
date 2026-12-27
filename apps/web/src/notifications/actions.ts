import type { UpdateStatus } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useMonitorReview } from "../monitor/monitor-state";
import { reload } from "../shell/focus-frame";
import { navigate } from "../shell/navigation";
import { openWorkspaceItem, synapsePlace } from "../workspace/open-item";
import { useTray, type RowState, type TrayItem } from "./tray-state";

const NO_ANSWER = "That didn't go through. Check your connection.";
const FOLLOW_MS = 3_000;
/** An update that hasn't ended by then has gone wrong in a way the server can't say. */
const UPDATE_MS = 15 * 60_000;
const UPDATING = new Set<UpdateStatus["state"]>(["updating", "reloading", "waiting", "rolling_back"]);

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const why = (error: unknown) => (error instanceof ApiFailure ? error.message : NO_ANSWER);

/** The page a path opens, by the name it has there. */
const PAGES: Record<string, string> = { "/spend": "Spend", "/settings/profile": "Profile", "/settings/about": "About", "/settings/past-work": "Past work" };

/**
 * What the one button says: where it goes, by the name that place has, or what it does here (Sean, 2026-12-22: a
 * person knows where they're going and what needs them before they click).
 */
export function actionLabel(action: NonNullable<TrayItem["action"]>, phone: boolean): string {
  switch (action.kind) {
    case "open":
      if (action.path.startsWith("/tasks/")) return "Open task";
      return action.path in PAGES ? `Open ${PAGES[action.path]}` : "Open";
    case "reconnect":
      return "Reconnect";
    case "run":
      return "Run now";
    case "retry":
      return "Try again";
    case "restart":
      return "Restart";
    case "review":
      return "Open Monitor";
    case "reload":
      return "Reload";
    case "synapse":
      // Synapse isn't on a phone: there it says how to fix it here.
      return phone ? "How to fix" : `Open ${synapsePlace(action.link)}`;
  }
}

/** The title an automation's notification carries, without its ending. */
const automationName = (title: string) => title.replace(/ didn't run$/, "");

/**
 * Follows the server through its update and restart. It goes away and comes back, so a look that gets no answer only
 * means not yet.
 */
async function followUpdate(tell: (busy: string) => void): Promise<string | null> {
  const until = Date.now() + UPDATE_MS;
  while (Date.now() < until) {
    await pause(FOLLOW_MS);
    const status = await api.updates().catch(() => null);
    if (!status) continue;
    if (UPDATING.has(status.state)) {
      tell(status.state === "waiting" ? "Waiting for running tasks" : "Restarting");
      continue;
    }
    if (status.state === "available" || status.error) return status.error ?? "The update didn't install.";
    return null;
  }
  return "The update didn't finish. See Settings, About.";
}

/**
 * Does what a notification offers, in place where it can: the row says it's busy, then how it went. `reconnect` opens
 * the sign-in, which is the tray's to draw.
 */
export function useTrayActions({ index, leave, reconnect }: { index: (id: string) => number; leave: () => void; reconnect: (item: TrayItem) => void }) {
  const { look, mark, setState } = useTray();
  const review = useMonitorReview();

  return async (item: TrayItem): Promise<void> => {
    const { action } = item;
    if (!action) return;
    const say = (state: RowState) => setState(item.id, state);
    const done = (title: string, body = "") => say({ done: { title, body }, item, index: index(item.id) });
    switch (action.kind) {
      case "open":
        mark([item.id], true);
        leave();
        return navigate(action.path);
      case "review":
        mark([item.id], true);
        leave();
        return review?.();
      case "synapse":
        mark([item.id], true);
        // In Synapse where it is; elsewhere the shell offers a fix in a chat, over the page and not under the tray.
        leave();
        return openWorkspaceItem({ kind: action.item, title: item.title, detail: item.body || undefined, link: action.link });
      case "reload":
        return reload();
      case "reconnect":
        return reconnect(item);
      case "retry": {
        say({ busy: "Checking" });
        const items = await look(true);
        if (!items) return say({ failed: NO_ANSWER });
        if (items.some((it) => it.id === item.id)) return say({ failed: "Still no answer." });
        return done("Models are answering");
      }
      case "run": {
        say({ busy: "Starting" });
        try {
          const { run } = await api.runAutomation(action.automationId);
          if (run.outcome === "failed" || run.outcome === "skipped") return say({ failed: run.message });
          const name = automationName(item.title);
          if (run.outcome === "started") done(`${name} is running`);
          else if (run.outcome === "needs_approval") done(`${name} needs your OK`, "It's on Home.");
          else done(`${name} ran`);
          mark([item.id], true);
        } catch (error) {
          say({ failed: why(error) });
        }
        void look();
        return;
      }
      case "restart": {
        say({ busy: "Restarting" });
        try {
          await api.updateServer();
        } catch (error) {
          return say({ failed: why(error) });
        }
        const problem = await followUpdate((busy) => say({ busy }));
        if (problem) return say({ failed: problem });
        done("Warpcore is up to date");
        void look(true);
      }
    }
  };
}
