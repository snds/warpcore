import { useMemo, useState } from "react";
import { BranchMark, Button, Icon, StatusOrb, ListRow } from "@unicron/ui";
import type { Session, UpdateSessionRequest } from "@warpcore/contracts";
import { nextWords } from "../../automations/words";
import { useAutomations } from "../../automations/use-automations";
import { Fact, Line, Part } from "../../projects/about-parts";
import { openBeside } from "../../shell/navigation";
import { orbOf, standsAt } from "../../tasks/work-card";
import { repoPath } from "../../tasks/task-words";
import { standing, useBranches } from "../branches";
import { useConversation } from "../conversation-state";
import { ProjectDialog } from "../list-dialogs";
import { projectsIn } from "../list-view";
import { AUTOMATIONS_PATH } from "../route";
import { useChatTasks } from "./data";
import { readByTask } from "./state";

/** What this chat runs on, what it's doing, and what it read. */
export function AboutTab({ session }: { session: Session }) {
  const { sessions, changeSession, repo } = useConversation();
  const { tasks } = useChatTasks();
  const branches = useBranches(repo);
  const automations = useAutomations({ sessionId: session.id });
  const [changing, setChanging] = useState(false);
  const work = useMemo(() => [...(tasks ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [tasks]);
  const read = useMemo(() => [...new Set(work.flatMap((task) => readByTask(task).map((file) => file.path)))], [work]);

  return (
    <div data-tab="about" className="flex flex-col">
      <Part title="This chat">
        <dl>
        <Fact label="Project" action={<Button variant="ghost" size="sm" onClick={() => setChanging(true)}>Change</Button>}>
          <span className="truncate type-ui">{session.projectTag ?? "None"}</span>
        </Fact>
        {repo && (
          <Fact label="Repo">
            <span className="flex min-w-0 items-center gap-2 type-ui">
              <BranchMark state={standing(repo.baseRef, branches)} size="sm" aria-hidden />
              <span className="min-w-0 truncate">{`${repoPath(repo.remote).split("/").at(-1)} · ${repo.baseRef}`}</span>
            </span>
          </Fact>
        )}
        {session.partition === "work" && (
          <Fact label="Work">
            <span className="type-ui">This chat stays on your desktop</span>
          </Fact>
        )}
        </dl>
      </Part>
      {work.length > 0 && (
        <Part title="Work">
          <div role="list" aria-label="Work" className="flex flex-col overflow-hidden rounded-lg rule-box">
            {work.map((task) => (
              <ListRow
                key={task.id}
                role="listitem"
                data-task={task.id}
                metaStyle="plain"
                leading={<StatusOrb state={orbOf(task)} tooltip={false} aria-hidden />}
                title={task.title}
                meta={standsAt(task)}
                onClick={() => openBeside(task.waiting?.kind === "proposal" ? "diff" : "task", task.id)}
              />
            ))}
          </div>
        </Part>
      )}
      {automations.length > 0 && (
        <Part title="Automations">
          <div role="list" aria-label="Automations" className="flex flex-col overflow-hidden rounded-lg rule-box">
            {automations.map((it) => (
              <ListRow key={it.id} role="listitem" metaStyle="plain" leading={<Icon name="timer" />} title={it.title} meta={nextWords(it)} href={AUTOMATIONS_PATH} />
            ))}
          </div>
        </Part>
      )}
      {read.length > 0 && (
        <Part title="What it read">
          <ul>
            {read.map((path) => (
              <Line key={path} icon="document" name={path.split("/").at(-1)!} detail={path.split("/").slice(0, -1).join("/")} />
            ))}
          </ul>
        </Part>
      )}
      {changing && <ProjectDialog session={session} projects={projectsIn(sessions)} onClose={() => setChanging(false)} onChange={(id: string, patch: UpdateSessionRequest) => changeSession(id, patch)} />}
    </div>
  );
}
