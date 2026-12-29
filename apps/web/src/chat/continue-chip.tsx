import { useEffect, useRef, useState } from "react";
import { Banner, Button } from "@unicron/ui";
import type { ProjectSuggestion } from "@warpcore/contracts";
import { useUndoToast } from "../shell/toasts";
import { navigate } from "../shell/navigation";
import { api } from "./api";
import { useConversation } from "./conversation-state";
import { sessionPath } from "./route";

/** The app an imported chat came from, as the banner names it. */
const IMPORTED_FROM = { claude: "Claude", "claude-code": "Claude Code", codex: "Codex" } as const;

/**
 * "Looks like Warpcore. Continue there?" (T1.6; teardown B.3, K32). One quiet line under the answer of a
 * conversation in no project, when the server finds a strong enough match. It never moves anything on its own:
 * Continue moves it, with Undo; Keep here means that project isn't offered again. A conversation that was moved
 * says where it went instead.
 */
export function ContinueChip() {
  const { session, messages, live, refreshSessions } = useConversation();
  const [suggestions, setSuggestions] = useState<ProjectSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const undoToast = useUndoToast();
  const sessionId = session?.id ?? null;
  const looseConversation = Boolean(session && !session.projectId && !session.archivedAt && !session.movedToId && session.kind === "conversation" && !session.integrations?.some((it) => it.limits));
  const answered = messages.at(-1)?.role === "assistant" && messages.at(-1)?.status === "complete";
  const turns = messages.length;
  // Asked only when an answer finishes here, not each time an old conversation opens (B.3: "after each turn").
  const wasLive = useRef(false);
  const [justAnswered, setJustAnswered] = useState(0);
  useEffect(() => {
    if (live) wasLive.current = true;
    else if (wasLive.current) {
      wasLive.current = false;
      setJustAnswered((n) => n + 1);
    }
  }, [live]);
  useEffect(() => {
    wasLive.current = false;
    setSuggestions([]);
  }, [sessionId]);

  // A failure only means no chip.
  useEffect(() => {
    if (!sessionId || !looseConversation || !answered || live || justAnswered === 0) {
      setSuggestions((s) => (s.length ? [] : s));
      return;
    }
    let current = true;
    api.suggestions(sessionId).then(
      (found) => current && setSuggestions(found),
      () => current && setSuggestions([]),
    );
    return () => {
      current = false;
    };
  }, [sessionId, looseConversation, answered, live, turns, justAnswered]);

  if (session?.movedToId) {
    return (
      <Banner
        tone="info"
        size="compact"
        title="Continued in its project"
        action={
          <Button variant="secondary" size="sm" onClick={() => navigate(sessionPath(session.movedToId!))}>
            Open it
          </Button>
        }
      />
    );
  }
  // Imported (import canvas, decision 2): a chat like any other, so a reply resumes it here. Claude's copy stays as it was.
  if (session?.imported && suggestions.length === 0) {
    const from = IMPORTED_FROM[session.imported.source];
    return (
      <Banner
        tone="info"
        size="compact"
        icon="workspace--import"
        title={`Imported from ${from}. Its copy there isn't changed.`}
        action={
          <span className="flex flex-wrap gap-2">
            {session.hasBrief && (
              <Button
                variant="secondary"
                size="sm"
                loading={busy}
                onClick={() => {
                  // Start again from the brief (decision 20): a new chat that starts from where this one stood.
                  setBusy(true);
                  api.restartFromBrief(session.id).then(
                    (made) => {
                      void refreshSessions();
                      navigate(sessionPath(made.id));
                    },
                    () => setBusy(false),
                  );
                }}
              >
                Start again from the brief
              </Button>
            )}
            {session.imported.url && (
              <Button variant="ghost" size="sm" nativeButton={false} render={<a href={session.imported.url} target="_blank" rel="noreferrer" />}>
                Open in {from}
              </Button>
            )}
          </span>
        }
      />
    );
  }
  if (!sessionId || suggestions.length === 0) return null;

  const go = async (projectId: string, name: string) => {
    setBusy(true);
    try {
      const moved = await api.continueIn(sessionId, projectId);
      navigate(sessionPath(moved.chatId));
      undoToast({
        what: `Continued in ${name}`,
        undo: () => {
          void api.undoContinue(sessionId).then(() => navigate(sessionPath(sessionId)), () => undefined);
        },
      });
    } catch {
      setBusy(false);
    }
  };
  const keep = async () => {
    setSuggestions([]);
    await Promise.all(suggestions.map((s) => api.keepHere(sessionId, s.project.id).catch(() => undefined)));
  };

  const names = suggestions.map((s) => s.project.name);
  return (
    <div data-continue-chip="">
      <Banner
        tone="info"
        size="compact"
        title={`Looks like ${names.join(" or ")}. Continue there?`}
        action={
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <Button key={s.project.id} variant="secondary" size="sm" disabled={busy} onClick={() => void go(s.project.id, s.project.name)}>
                {`Continue in ${s.project.name}`}
              </Button>
            ))}
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void keep()}>
              Keep here
            </Button>
          </div>
        }
      />
    </div>
  );
}
