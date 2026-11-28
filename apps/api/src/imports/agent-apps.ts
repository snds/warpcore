import type { ChatSource, ImportBundle, ImportChat, ImportProject } from "./bundle";

/** One agent-app session, as Synapse on the Mac lists it (`/v1/transcripts/list`). */
export type AgentSession = { app: "claude-code" | "codex"; id: string; cwd: string; repo: string; title: string; updated: number; messages: number };
export type AgentTranscript = { session: AgentSession; turns: { role: "user" | "assistant"; text: string; at: string | null }[]; cut: boolean };

/** What the import reads agent apps through: Synapse's remote listener on the Mac. */
export type TranscriptsPort = {
  list(params: { apps?: string[]; since?: number }): Promise<AgentSession[]>;
  read(app: string, id: string): Promise<AgentTranscript | null>;
};

/**
 * Synapse's transcripts door (`remote_transcripts: "on"` there). It answers only for sessions in repositories its
 * access policy classes personal, so an employer's chats never reach this server.
 */
export function syTranscriptsRemote(options: { url: string; token: string; fetchFn?: typeof fetch }): TranscriptsPort {
  const doFetch = options.fetchFn ?? fetch;
  const base = `${options.url.replace(/\/+$/, "")}/v1/transcripts`;
  const call = async (method: "list" | "read", params: unknown) => {
    const response = await doFetch(`${base}/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.token}`, "content-type": "application/json" },
      body: JSON.stringify(params),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404 && method === "read") return null;
    if (response.status === 404) throw new AgentAppsUnavailable("Turn on agent apps in Synapse on your Mac.");
    if (response.status === 423) throw new AgentAppsUnavailable("Synapse is locked on your Mac.");
    if (!response.ok) throw new AgentAppsUnavailable(`Synapse answered ${response.status}.`);
    return response.json() as Promise<unknown>;
  };
  return {
    async list(params) {
      const body = (await call("list", params)) as { sessions?: AgentSession[] };
      return body.sessions ?? [];
    },
    async read(app, id) {
      return (await call("read", { app, id })) as AgentTranscript | null;
    },
  };
}

/** Synapse isn't there, is off, or is locked: the words say which, for the person. */
export class AgentAppsUnavailable extends Error {}

const iso = (seconds: number) => (seconds > 0 ? new Date(seconds * 1000).toISOString() : null);

/**
 * Agent apps on the Mac (import canvas, Sources): Claude Code and Codex chats, one project per repository they worked
 * in. A chat Synapse won't read (gone since the list, or no longer personal) is skipped and said; one that was cut
 * to fit says so too.
 */
export async function readAgentApps(port: TranscriptsPort, opts: { since?: number } = {}): Promise<ImportBundle> {
  const listed = await port.list(opts.since ? { since: opts.since } : {});
  const projects = new Map<string, ImportProject>();
  const chats: ImportChat[] = [];
  const skipped: string[] = [];
  for (const s of listed) {
    const t = await port.read(s.app, s.id).catch(() => null);
    if (!t || t.turns.length === 0) {
      skipped.push(`${s.title}: couldn't be read`);
      continue;
    }
    if (t.cut) skipped.push(`${s.title}: only its newest messages fit`);
    const projectId = `repo:${s.repo}`;
    const at = iso(s.updated);
    const p = projects.get(projectId);
    if (!p) projects.set(projectId, { sourceId: projectId, name: s.repo, description: "", instructions: "", files: [], createdAt: t.turns[0]?.at ?? at, updatedAt: at });
    else if (at && (!p.updatedAt || at > p.updatedAt)) p.updatedAt = at;
    chats.push({
      sourceId: `${s.app}:${s.id}`,
      title: s.title,
      createdAt: t.turns[0]?.at ?? at,
      updatedAt: at,
      projectSourceId: projectId,
      messages: t.turns.map((m) => ({ role: m.role, text: m.text, at: m.at })),
      url: null,
      app: s.app satisfies ChatSource,
    });
  }
  return { source: "agents", projects: [...projects.values()], chats, artifacts: [], skipped };
}
