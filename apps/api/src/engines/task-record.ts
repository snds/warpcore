/** What a Claude Code run's raw stream says about where its time went. Read after the run, for finding stalls. */
export type RecordedTool = { name: string; input: string; startedAt: number; finishedAt: number | null };
export type RunStory = {
  tools: RecordedTool[];
  /** A tool that was asked for and never answered. Whatever the run was doing when it ended. */
  unfinished: RecordedTool | null;
  slowest: RecordedTool | null;
  /** The most times one tool was called with the same input. */
  mostRepeated: number;
  /** The longest quiet spell in the stream, in milliseconds, wherever it fell. */
  longestSilence: number;
};

type Part = { type?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string };
type Line = { type?: string; message?: { content?: Part[] | string } };

const parse = (text: string): Line | null => {
  try {
    return JSON.parse(text) as Line;
  } catch {
    return null;
  }
};

/** `lines` are the stream's own lines with the time each arrived. */
export function readRun(lines: { at: number; text: string }[], endedAt: number): RunStory {
  const tools: RecordedTool[] = [];
  const open = new Map<string, RecordedTool>();
  const times = new Map<string, number>();
  let longestSilence = 0;
  let previous = lines[0]?.at ?? endedAt;

  for (const { at, text } of lines) {
    longestSilence = Math.max(longestSilence, at - previous);
    previous = at;
    const line = parse(text);
    const content = line?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (part.type === "tool_use" && part.id) {
        const tool: RecordedTool = { name: part.name ?? "?", input: JSON.stringify(part.input ?? {}), startedAt: at, finishedAt: null };
        tools.push(tool);
        open.set(part.id, tool);
        const key = `${tool.name} ${tool.input}`;
        times.set(key, (times.get(key) ?? 0) + 1);
      } else if (part.type === "tool_result" && part.tool_use_id) {
        const tool = open.get(part.tool_use_id);
        if (tool) tool.finishedAt = at;
        open.delete(part.tool_use_id);
      }
    }
  }
  longestSilence = Math.max(longestSilence, endedAt - previous);

  const took = (tool: RecordedTool) => (tool.finishedAt ?? endedAt) - tool.startedAt;
  return {
    tools,
    unfinished: [...open.values()].at(-1) ?? null,
    slowest: tools.reduce<RecordedTool | null>((worst, tool) => (!worst || took(tool) > took(worst) ? tool : worst), null),
    mostRepeated: Math.max(0, ...times.values()),
    longestSilence,
  };
}
