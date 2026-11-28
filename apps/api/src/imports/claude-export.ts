import type { ImportArtifact, ImportBundle, ImportChat, ImportMessage, ImportProject } from "./bundle";
import type { Zip } from "./zip";

/**
 * The Claude adapter, from the claude.ai export (Settings, Privacy, Export data): `projects.json` holds each project
 * with its instructions (`prompt_template`) and knowledge files (`docs`); `conversations.json` every chat, message by
 * message. Artifacts aren't a file of their own: each is the `artifacts` tool calls in a chat, a create or rewrite
 * then updates, so the latest version is those calls played forward (older versions stay in Claude).
 *
 * The export changes shape now and then, so every field is read as optional and anything unreadable is skipped and
 * named, never fatal.
 */
type Json = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === "object") : []);

/** An artifact's file extension from its type. */
export function extensionFor(type: string, language = ""): string {
  if (type === "text/html") return "html";
  if (type === "image/svg+xml") return "svg";
  if (type === "text/markdown") return "md";
  if (type === "application/vnd.ant.react") return "jsx";
  if (type === "application/vnd.ant.mermaid") return "mmd";
  if (type === "application/vnd.ant.code") {
    const byLanguage: Record<string, string> = { python: "py", javascript: "js", typescript: "ts", tsx: "tsx", jsx: "jsx", rust: "rs", go: "go", bash: "sh", shell: "sh", json: "json", css: "css", html: "html", sql: "sql", yaml: "yaml", swift: "swift", kotlin: "kt", java: "java", ruby: "rb", c: "c", cpp: "cpp" };
    return byLanguage[language.toLowerCase()] ?? "txt";
  }
  return "txt";
}

/** A file name from a title: lower case, dashes, never empty. */
export const slug = (title: string, fallback = "untitled") =>
  title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "") || fallback;

/** A message's words: its text blocks, else its `text`. Tool calls and thinking are left out of the history. */
function messageText(m: Json): string {
  const blocks = arr(m.content);
  const texts = blocks.filter((b) => b.type === "text").map((b) => str(b.text));
  const joined = texts.join("\n\n").trim();
  return joined || str(m.text).trim();
}

/** Plays a chat's `artifacts` tool calls forward, so each artifact ends at its latest version. */
function artifactsIn(chatId: string, messages: Json[]): ImportArtifact[] {
  const found = new Map<string, { title: string; type: string; language: string; content: string; at: string | null }>();
  for (const m of messages) {
    for (const block of arr(m.content)) {
      if (block.type !== "tool_use" || block.name !== "artifacts") continue;
      const input = (block.input ?? {}) as Json;
      const id = str(input.id);
      if (!id) continue;
      const command = str(input.command) || "create";
      const at = strOrNull(m.created_at) ?? strOrNull(block.start_timestamp);
      const known = found.get(id);
      if (command === "update" && known) {
        const oldStr = str(input.old_str);
        // An update that no longer matches (the source edited it some other way) is skipped, not guessed at.
        if (oldStr && known.content.includes(oldStr)) known.content = known.content.replace(oldStr, str(input.new_str));
        known.at = at ?? known.at;
        continue;
      }
      if (command === "create" || command === "rewrite" || !known) {
        found.set(id, {
          title: str(input.title) || known?.title || "Untitled",
          type: str(input.type) || known?.type || "text/plain",
          language: str(input.language) || known?.language || "",
          content: str(input.content) || (command === "rewrite" ? "" : (known?.content ?? "")),
          at,
        });
      }
    }
  }
  return [...found.entries()].map(([id, a]) => ({
    sourceId: `${chatId}/${id}`,
    title: a.title,
    type: a.type,
    file: { name: `${slug(a.title)}.${extensionFor(a.type, a.language)}`, text: a.content },
    updatedAt: a.at,
    chatSourceId: chatId,
  }));
}

export async function readClaudeExport(zip: Zip): Promise<ImportBundle> {
  const skipped: string[] = [];
  // Exports have been zipped with and without a top folder, so the files are found by their own name.
  const named = (name: string) => zip.entries.find((e) => e.name === name || e.name.endsWith(`/${name}`));
  const parse = async (name: string): Promise<Json[]> => {
    const entry = named(name);
    if (!entry) return [];
    try {
      const value = JSON.parse((await zip.read(entry)).toString("utf8")) as unknown;
      return arr(value);
    } catch {
      skipped.push(`${name} couldn't be read`);
      return [];
    }
  };
  const rawProjects = await parse("projects.json");
  const rawChats = await parse("conversations.json");
  if (!named("conversations.json") && !named("projects.json")) throw new Error("not_claude_export");

  const projects: ImportProject[] = [];
  for (const p of rawProjects) {
    const sourceId = str(p.uuid);
    if (!sourceId || p.is_starter_project === true) continue;
    projects.push({
      sourceId,
      name: str(p.name).trim().slice(0, 120) || "Untitled project",
      description: str(p.description),
      instructions: str(p.prompt_template).slice(0, 10_000),
      files: arr(p.docs)
        .map((d) => ({ name: str(d.filename) || `${str(d.uuid)}.txt`, text: str(d.content) }))
        .filter((d) => d.text),
      createdAt: strOrNull(p.created_at),
      updatedAt: strOrNull(p.updated_at),
    });
  }

  const chats: ImportChat[] = [];
  const artifacts: ImportArtifact[] = [];
  for (const c of rawChats) {
    const sourceId = str(c.uuid);
    if (!sourceId) {
      skipped.push("A chat with no id");
      continue;
    }
    const raw = arr(c.chat_messages);
    const messages: ImportMessage[] = raw
      .map((m) => ({ role: m.sender === "human" ? ("user" as const) : ("assistant" as const), text: messageText(m), at: strOrNull(m.created_at) }))
      .filter((m) => m.text);
    if (messages.length === 0) continue;
    // Newer exports name the project; older ones don't, and those chats are loose.
    const project = (c.project ?? null) as Json | null;
    const projectSourceId = strOrNull(c.project_uuid) ?? (project ? strOrNull(project.uuid) : null);
    chats.push({
      sourceId,
      title: str(c.name).trim().slice(0, 200) || messages[0]!.text.slice(0, 60),
      createdAt: strOrNull(c.created_at),
      updatedAt: strOrNull(c.updated_at),
      projectSourceId,
      messages,
      url: `https://claude.ai/chat/${sourceId}`,
    });
    artifacts.push(...artifactsIn(sourceId, raw));
  }
  return { source: "claude", projects, chats, artifacts, skipped };
}
