import type { Project, Session } from "@warpcore/contracts";
import { GoalsResponse, type Goal, type GoalPart } from "@warpcore/contracts/project-asks";
import { AskRow, Icon, IconTile, ListRow, StatusOrb } from "@unicron/ui";
import { useEffect, useState } from "react";
import { apiRequest, wordsFor } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { sessionPath } from "../chat/route";
import { addLabel, LEAVE_OUT, NOT_NOW, pressGoal, START } from "../chat/goal-press";
import { UNTITLED_CHAT } from "../chat/title";
import { meta } from "../shell/format";
import { useHeld } from "../shell/held";
import { navigate } from "../shell/navigation";
import { projectMark } from "../shell/projects";
import { RowGroup } from "../shell/row-group";

/** How often the goals are looked at again while Home is open. */
const CHECK_MS = 10_000;

/** What all of a project's parts come to: the one that needs the person first, then what's unfinished. */
type Standing = "needs-you" | "failed" | "working" | "waiting" | "done";
const WORDS: Record<Standing, string> = { "needs-you": "needs you", failed: "couldn’t finish", working: "working", waiting: "waiting", done: "done" };
function standingOf(parts: GoalPart[]): Standing {
  if (parts.some((it) => it.needsYou)) return "needs-you";
  if (parts.some((it) => it.state === "failed" || it.state === "stopped")) return "failed";
  if (parts.some((it) => it.state === "working")) return "working";
  return parts.every((it) => it.state === "done") ? "done" : "waiting";
}
const byProject = ({ parts }: Goal) => {
  const out = new Map<string, GoalPart[]>();
  for (const it of parts) if (it.state !== "offered" && it.state !== "left_out") out.set(it.project.id, [...(out.get(it.project.id) ?? []), it]);
  return [...out.values()];
};

/** Goals under way, each once however many projects share it (agent roles canvas, "A goal that spans projects"). */
export function SharedGoals({ projects }: { projects: readonly Project[] }) {
  const [goals, setGoals] = useState<Goal[]>([]);
  useEffect(() => {
    let live = true;
    const read = () => apiRequest(GoalsResponse, "/goals").then((r) => live && setGoals(r.goals), () => undefined);
    void read();
    const timer = setInterval(() => document.visibilityState === "visible" && void read(), CHECK_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  if (goals.length === 0) return null;
  return (
    <RowGroup label="Shared goals" title="Shared goals">
      {goals.map((goal) => (
        <ListRow
          key={goal.id}
          role="listitem"
          metaStyle="plain"
          href={sessionPath(goal.sessionId)}
          leading={<Icon name="flag" />}
          title={goal.title}
          meta={`${goal.lead.name} leads`}
          action={
            // Drawn only: the row's own link takes the tap, through it.
            <span className="pointer-events-none flex flex-wrap items-center gap-3">
              {byProject(goal).map((parts) => {
                const { id, name } = parts[0]!.project;
                const mark = projectMark(projects.find((it) => it.id === id) ?? { id });
                const standing = standingOf(parts);
                return (
                  <span key={id} className="flex items-center gap-1">
                    <IconTile icon={mark.icon} swatch={mark.swatch} size="s" />
                    {standing === "done" ? <Icon name="checkmark" size="sm" /> : standing === "waiting" ? <Icon name="hourglass" size="sm" /> : standing === "failed" ? <Icon name="warning" size="sm" /> : <StatusOrb state={standing} size="xs" tooltip={false} label="" aria-hidden />}
                    <span className="sr-only">{`${name}: ${WORDS[standing]}`}</span>
                  </span>
                );
              })}
            </span>
          }
        />
      ))}
    </RowGroup>
  );
}

/** A goal to start, or one more part for it, decided from Home. */
export function ChatGoalAsk({ chat, project }: { chat: Session; project?: string }) {
  const { refreshSessions } = useConversation();
  const [problem, setProblem] = useState<string | null>(null);
  // Kept while the press waits to go: the list may say it's gone before this row does.
  const [ask] = useState(chat.goalAsk);
  const yes = ask?.part ? addLabel(ask.part.project) : START;
  const { held, hold, undo } = useHeld<string>(async (label) => {
    try {
      await pressGoal(ask!.goalId, ask!.part ? `parts/${ask!.part.id}/${label === yes ? "add" : "leave-out"}` : label === yes ? "start" : "decline");
    } catch (err) {
      setProblem(wordsFor(err));
      throw err;
    } finally {
      await refreshSessions().catch(() => undefined);
    }
  });
  if (!ask) return null;
  return (
    <div role="listitem" data-asking={chat.id} className="flex flex-col">
      <AskRow
        question={
          ask.part ? (
            <>
              {`Add ${ask.part.project} to this goal?`}
              <span className="line-clamp-3 type-ui wrap-anywhere text-text-secondary">{ask.part.words}</span>
            </>
          ) : (
            `Start “${ask.title}”?`
          )
        }
        source={meta(project, ask.part ? ask.title : chat.title?.trim() || UNTITLED_CHAT)}
        choices={[{ label: yes, recommended: true }, { label: ask.part ? LEAVE_OUT : NOT_NOW }]}
        answer={held?.value ?? null}
        onChoose={(label) => {
          setProblem(null);
          hold(label);
        }}
        onUndo={held?.sent ? undefined : undo}
        openLabel="Open chat"
        onOpen={() => navigate(sessionPath(chat.id))}
      />
      {problem && (
        <p role="alert" className="px-3 pb-2 ps-8 type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}
