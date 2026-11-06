import type { CommentData, ThreadData } from "@blocknote/core/comments";

/**
 * Between BlockNote's threads and what's shown. A comment's body is stored as a BlockNote document,
 * which leaves room for formatting later. Today it's written and read as plain text.
 */

type Inline = { text?: unknown; content?: unknown };
type Block = { content?: unknown; children?: unknown };

function inlineText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return (content as Inline[]).map((run) => (typeof run.text === "string" ? run.text : inlineText(run.content))).join("");
}

function blockLines(blocks: unknown): string[] {
  if (!Array.isArray(blocks)) return [];
  return (blocks as Block[]).flatMap((block) => [inlineText(block.content), ...blockLines(block.children)]);
}

export function textFromBody(body: unknown): string {
  return blockLines(body).join("\n").trim();
}

export function bodyFromText(text: string) {
  return text
    .trim()
    .split("\n")
    .map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line, styles: {} }] : [] }));
}

/** The comments still standing. A thread with none left is as good as deleted. */
export function standing(thread: ThreadData): CommentData[] {
  return thread.comments.filter((comment) => !comment.deletedAt);
}

type Positions = ReadonlyMap<string, { from: number; to: number }>;

/** In the order they come in the document. Those whose text has gone come last, newest first. */
export function sortThreads(threads: Iterable<ThreadData>, positions: Positions): { open: ThreadData[]; resolved: ThreadData[] } {
  const shown = [...threads].filter((thread) => !thread.deletedAt && standing(thread).length > 0);
  const order = (a: ThreadData, b: ThreadData) => {
    const from = (positions.get(a.id)?.from ?? Infinity) - (positions.get(b.id)?.from ?? Infinity);
    return Number.isNaN(from) || from === 0 ? b.createdAt.getTime() - a.createdAt.getTime() : from;
  };
  return {
    open: shown.filter((thread) => !thread.resolved).sort(order),
    resolved: shown.filter((thread) => thread.resolved).sort(order),
  };
}
