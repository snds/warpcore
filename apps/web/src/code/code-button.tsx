import { useEffect, useState } from "react";
import { ConfirmDialog, IconButton } from "@unicron/ui";
import { ReposHere, type CodeEditor } from "@warpcore/contracts/this-computer";
import { apiRequest } from "../chat/api";
import { repoName } from "../tasks/repo-picker";
import { Editor, size } from "./editor";

export type CodeAt = { remote: string; /** The work whose copy it opens, instead of the person's own folder. */ task?: string; title?: string; /** Its agent is at work: a window that's open stays, and a new one waits. */ busy?: boolean };

/** Opens code mode. Nothing where this computer has no such folder, or no VS Code to run. */
export function CodeButton({ remote, task, busy = false, kept, onOpen }: CodeAt & { /** Its window is still there, behind the chat. */ kept: boolean; onOpen: () => void }) {
  const repo = repoName(remote);
  const [editor, setEditor] = useState<CodeEditor | null>(null);
  const [asking, setAsking] = useState(false);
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
  if (!editor || editor.state === "missing" || (busy && !kept)) return null;
  return (
    <>
      <IconButton icon="code" size="icon-sm" label="Open code mode" onClick={() => (editor.state === "absent" ? setAsking(true) : onOpen())} />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Set up code mode?"
        description={`It downloads VS Code, about ${size(editor.size)}. You only do this once.`}
        confirmLabel="Set up"
        cancelLabel="Not now"
        onConfirm={() => {
          setEditor({ ...editor, state: "getting" });
          onOpen();
        }}
      />
    </>
  );
}
