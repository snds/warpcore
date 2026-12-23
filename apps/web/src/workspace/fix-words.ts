import type { WorkspaceItem } from "./open-item";

/**
 * What a chat is asked when Synapse isn't here. The rules are Synapse's own for a fix it hands to an agent
 * (synapse, crates/sy-plan/src/handoff.rs `RULES`), and the checks are the ones it runs (crates/sy-check), so a fix
 * made here is the fix Synapse would have made. Synapse sends counts only, never file names, so the chat looks first.
 */
const RULES = [
  "Before changing anything, tell me what you found, worst first, and ask which to fix.",
  "Change only what each problem needs, one file at a time. Keep everything else in the file as it is.",
  "Don't rename, move or delete files.",
  "Show me every change to approve before it's saved.",
];

const LOOK_FOR = "Look for links that go nowhere, handoff notes that are too long or missing parts, and skills with a missing, vague or overlong description.";

const list = (lines: string[]) => lines.map((line) => `- ${line}`).join("\n");

/** The chat's first message. Its first line names the chat. */
export function fixWords(item: WorkspaceItem, workspace?: string): string {
  const known = item.kind === "checks" || item.kind === "proposals";
  const first = item.kind === "checks" ? "Fix the problems in my workspace" : item.kind === "proposals" ? "Draft fixes for my workspace" : `Help me with my workspace: ${item.title}`;
  const said = `Synapse says: "${item.title}"${!known && item.detail ? ` (${item.detail})` : ""}. Synapse isn't on this device, so work the way it does.`;
  return [
    first,
    known ? `${said} ${LOOK_FOR}` : said,
    list(RULES),
    `${workspace ? `The workspace's folder is called "${workspace}". ` : ""}If you can't open its files from here, ask me for its repo's address and start a task on it.`,
  ].join("\n\n");
}
