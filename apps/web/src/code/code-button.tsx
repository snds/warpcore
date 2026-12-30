import { useEffect, useState } from "react";
import { ConfirmDialog, IconButton } from "@unicron/ui";
import { ReposHere, type CodeEditor } from "@warpcore/contracts/this-computer";
import { apiRequest } from "../chat/api";
import { repoName } from "../tasks/repo-picker";
import { CodeMode } from "./code-mode";
import { Editor, size } from "./editor";

/** Closed for this long, code mode lets go of its window, and the next one opens afresh. */
const KEEP_MS = 5 * 60_000;

export type CodeAt = { remote: string; /** The work whose copy it opens, instead of the person's own folder. */ task?: string; title?: string; /** Its agent is at work: a window that's open stays, and a new one waits. */ busy?: boolean };

/** Opens code mode. Nothing where this computer has no such folder, or no VS Code to run. */
export function CodeButton({ remote, task, title, busy = false, onBack }: CodeAt & { onBack?: () => void }) {
  const repo = repoName(remote);
  const [editor, setEditor] = useState<CodeEditor | null>(null);
  const [asking, setAsking] = useState(false);
  /** `away`: back in the chat, with its files still as they were behind it. */
  const [mode, setMode] = useState<"off" | "on" | "away">("off");
  useEffect(() => {
    let live = true;
    // Work's copy is made here either way. The person's own is only where they have one.
    const has = task ? true : apiRequest(ReposHere, "/this-computer/tools/repos").then((here) => here.repos.some((it) => it.repo.toLowerCase() === repo.toLowerCase()));
    Promise.all([has, apiRequest(Editor, "/this-computer/editor")]).then(
      ([here, now]) => live && setEditor(here ? now : null),
      () => {},
    );
    return () => void (live = false);
  }, [repo, task]);
  useEffect(() => {
    if (mode !== "away") return;
    const timer = setTimeout(() => setMode("off"), KEEP_MS);
    return () => clearTimeout(timer);
  }, [mode]);
  if (!editor || editor.state === "missing" || (busy && mode === "off")) return null;
  return (
    <>
      <IconButton icon="code" size="icon-sm" label="Open code mode" onClick={() => (editor.state === "absent" ? setAsking(true) : setMode("on"))} />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Set up code mode?"
        description={`It downloads VS Code, about ${size(editor.size)}. You only do this once.`}
        confirmLabel="Set up"
        cancelLabel="Not now"
        onConfirm={() => {
          setEditor({ ...editor, state: "getting" });
          setMode("on");
        }}
      />
      {mode === "off" ? null : <CodeMode place={{ repo, ...(task && { task }) }} title={title} shown={mode === "on"} onLeave={() => (setMode("away"), onBack?.())} />}
    </>
  );
}
