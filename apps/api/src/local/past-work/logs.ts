import { createReadStream } from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import type { AgentApp } from "@warpcore/contracts";
import type { ImportMessage } from "../../imports/bundle";

/**
 * The chats Claude Code and Codex keep on this computer, read straight from their own logs. The same rules as
 * Synapse's reader (sy-service/transcripts.rs): words only, so tool calls, their output, and what the app says in the
 * person's name are left out, and a log that's a link is skipped.
 */
export type Chat = { id: string; cwd: string; title: string; updatedAt: string; messages: ImportMessage[] };
export type LogFile = { path: string; size: number; at: number };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");

const root = (app: AgentApp, home: string, env: NodeJS.ProcessEnv) => (app === "claude-code" ? env.CLAUDE_CONFIG_DIR || join(home, ".claude") : env.CODEX_HOME || join(home, ".codex"));

/** Every log an app has. Claude Code's are one folder deep (a subagent's are deeper); Codex's are by year, month, and day. */
export async function findLogs(app: AgentApp, { home = homedir(), env = process.env }: { home?: string; env?: NodeJS.ProcessEnv } = {}): Promise<LogFile[]> {
  const at = root(app, home, env);
  const found: LogFile[] = [];
  const walk = async (dir: string, deeper: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const it of entries) {
      const path = join(dir, it.name);
      if (it.isDirectory() && deeper > 0) await walk(path, deeper - 1);
      else if (it.isFile() && it.name.endsWith(".jsonl")) {
        const stat = await lstat(path).catch(() => null);
        if (stat?.isFile()) found.push({ path, size: stat.size, at: stat.mtimeMs });
      }
    }
  };
  if (app === "claude-code") await walk(join(at, "projects"), 1);
  else for (const dir of ["sessions", "archived_sessions"]) await walk(join(at, dir), 3);
  return found;
}

/** The names Codex gave its chats, kept apart from their logs. */
export async function codexNames({ home = homedir(), env = process.env }: { home?: string; env?: NodeJS.ProcessEnv } = {}): Promise<Map<string, string>> {
  const text = await readFile(join(root("codex", home, env), "session_index.jsonl"), "utf8").catch(() => "");
  return new Map(
    text.split("\n").flatMap((line): [string, string][] => {
      const v = parse(line);
      const [id, name] = [str(v?.id), str(v?.thread_name).trim()];
      return id && name ? [[id, name]] : [];
    }),
  );
}

function parse(line: string): Json | null {
  try {
    const v = JSON.parse(line) as unknown;
    return v && typeof v === "object" ? (v as Json) : null;
  } catch {
    return null;
  }
}

/** The app's own words in the person's name: commands, reminders, and what it says about the computer. */
const PREAMBLE = ["<command-", "<local-command-", "<system-reminder>", "<environment_context>", "<user_instructions>", "<permissions", "<turn_aborted>", "<task-notification>", "# AGENTS.md instructions", "Caveat: The messages below", "[Request interrupted by user"];
const spoken = (role: string, text: string) => text.trim() !== "" && !(role === "user" && PREAMBLE.some((it) => text.trimStart().startsWith(it)));

/** Claude's projects wrap what a person wrote in an envelope for the agent. */
const ENVELOPE = /^\s*<(?:wake\s|coordinator-relay>)/;
const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#34;": '"', "&#39;": "'", "&apos;": "'", "&amp;": "&" };
/** Only the person's words from one. Empty: it was an event, or another agent's note. */
const unwrapped = (text: string) =>
  ENVELOPE.test(text)
    ? [...text.matchAll(/<message\b(?=[^>]*\btrigger="true")(?=[^>]*\bfrom="human")[^>]*>([\s\S]*?)<\/message>|<cited author="user"[^>]*>([\s\S]*?)<\/cited>/g)]
        .map((it) => (it[1] ?? it[2] ?? "").replace(/&(?:lt|gt|quot|apos|amp|#34|#39);/g, (e) => ENTITIES[e]!).trim())
        .filter(Boolean)
        .join("\n\n")
    : text;

const textOf = (content: unknown, kinds: readonly string[]) =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .map(obj)
          .filter((it) => kinds.includes(str(it.type)))
          .map((it) => str(it.text))
          .filter(Boolean)
          .join("\n\n")
      : "";

const TITLE = 80;
const firstLine = (messages: readonly ImportMessage[]) =>
  messages
    .find((m) => m.role === "user")
    ?.text.split("\n")
    .map((it) => it.trim())
    .find(Boolean)
    ?.slice(0, TITLE) ?? "Untitled";

/** One log as a chat. Null when nobody said anything in it. Throws when it can't be read, or nothing in it makes sense. */
export async function readLog(app: AgentApp, file: LogFile): Promise<Chat | null> {
  let [id, cwd, named, given] = ["", "", "", ""];
  let [lines, understood, helper] = [0, 0, false];
  const messages: ImportMessage[] = [];
  const add = (role: string, said: string, at: unknown) => {
    const text = role === "user" ? unwrapped(said) : said;
    if ((role === "user" || role === "assistant") && spoken(role, text)) messages.push({ role, text, at: str(at) || null });
  };
  for await (const line of createInterface({ input: createReadStream(file.path, "utf8"), crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    lines++;
    const v = parse(line);
    if (!v) continue;
    understood++;
    if (app === "claude-code") {
      id ||= str(v.sessionId);
      cwd ||= str(v.cwd);
      if (v.type === "custom-title") named = str(v.customTitle);
      else if (v.type === "ai-title") given = str(v.aiTitle);
      if (v.isMeta === true || v.isSidechain === true || v.isCompactSummary === true || v.isApiErrorMessage === true) continue;
      add(str(v.type), textOf(obj(v.message).content, ["text"]), v.timestamp);
    } else {
      const p = obj(v.payload);
      if (v.type === "session_meta" && !id) {
        id = str(p.id);
        cwd = str(p.cwd);
        // A helper another chat started: its words are in that chat.
        helper = typeof p.source === "object" && p.source !== null && "subagent" in p.source;
      } else if (v.type === "response_item" && p.type === "message") add(str(p.role), textOf(p.content, ["input_text", "output_text"]), v.timestamp);
    }
  }
  if (lines > 0 && understood === 0) throw new Error("the file is damaged");
  if (helper || messages.length === 0) return null;
  // Codex's id is also the end of its file's name; Claude Code's is the whole name.
  id ||= app === "claude-code" ? basename(file.path, ".jsonl") : (/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?=\.jsonl$)/.exec(file.path)?.[0] ?? basename(file.path, ".jsonl"));
  return {
    id,
    cwd,
    title: (named || given).trim().slice(0, 200) || firstLine(messages),
    updatedAt: messages.filter((m) => m.at).at(-1)?.at ?? new Date(file.at).toISOString(),
    messages,
  };
}
