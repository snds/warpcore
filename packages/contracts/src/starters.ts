/**
 * The ways to start above the chat box (Sean, 2026-12-22): a chip sends its words as the person's first message, and
 * the chat helps from there, instead of a form opening. The words are the whole protocol: the server knows a chat
 * began with a chip by its first message, so nothing hidden travels with it.
 */
export const STARTERS = {
  task: "Help me plan a task",
  doc: "Help me write a doc",
  search: "Help me look something up",
} as const;
export type Starter = keyof typeof STARTERS;

/** What a chip sends: its words, then whatever was already typed in the box. */
export const starterMessage = (starter: Starter, typed = "") => (typed.trim() ? `${STARTERS[starter]}: ${typed.trim()}` : STARTERS[starter]);

/** Which chip a message came from, and what the person had typed besides (empty: only the chip's words). */
export function starterOf(content: string): { starter: Starter; typed: string } | null {
  for (const starter of Object.keys(STARTERS) as Starter[]) {
    const words = STARTERS[starter];
    if (content === words) return { starter, typed: "" };
    if (content.startsWith(`${words}: `)) return { starter, typed: content.slice(words.length + 2).trim() };
  }
  return null;
}
