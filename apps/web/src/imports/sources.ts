import { useCallback, useEffect, useState } from "react";
import type { IconName } from "@unicron/ui";
import { type ImportSource, ImportsResponse, type ImportView, PastWork } from "@warpcore/contracts";
import { apiRequest } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { counted, meta } from "../shell/format";
import { projectsChanged } from "../shell/projects";
import { wordsFor } from "../tasks/task-block";

/** What each app is called, and the icon that stands in for its mark. */
export const APP: Record<ImportSource, { name: string; icon: IconName }> = {
  "claude-code": { name: "Claude Code", icon: "terminal" },
  codex: { name: "Codex", icon: "code" },
  claude: { name: "Claude", icon: "chat" },
};

export const chatsIn = (chats: number, projects: number) => (projects ? `${counted(chats, "chat")} in ${counted(projects, "project")}` : counted(chats, "chat"));

/** One import in a few words. The first brought everything; the ones after, what was new. */
export function broughtWords(v: ImportView, first: boolean): string {
  if (v.state === "running") return "Importing";
  const { chats, artifacts } = v.counts;
  if (v.state === "failed" && !chats) return "Stopped";
  if (!chats && !artifacts) return "Nothing new";
  return meta(chats ? (first ? chatsIn(chats, v.into.length) : counted(chats, "new chat")) : null, artifacts ? counted(artifacts, "artifact") : null);
}

const POLL_MS = 1_500;

/** What's here to import, and what has been. Looks again while something runs, and when `look` is called. */
export function usePastWork(here: boolean) {
  const [imports, setImports] = useState<ImportsResponse | null>(null);
  const [found, setFound] = useState<PastWork | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const { refreshSessions } = useConversation();

  const readImports = useCallback(
    () =>
      apiRequest(ImportsResponse, "/imports").then((r) => {
        setImports(r);
        setProblem(null);
      }),
    [],
  );
  const look = useCallback(async () => {
    setLooking(true);
    try {
      await Promise.all([readImports(), here ? apiRequest(PastWork, "/this-computer/past-work").then(setFound) : null]);
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setLooking(false);
    }
  }, [here, readImports]);
  useEffect(() => void look(), [look]);

  const running = imports?.imports.some((v) => v.state === "running") ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void readImports().catch(() => undefined), POLL_MS);
    return () => {
      clearInterval(timer);
      // It ended: its projects and chats are in the sidebar now, and less is new.
      projectsChanged();
      void refreshSessions();
      void look();
    };
  }, [running, readImports, look, refreshSessions]);

  return { imports, found, setFound, problem, looking, look, ready: imports !== null && (!here || found !== null || problem !== null) };
}
