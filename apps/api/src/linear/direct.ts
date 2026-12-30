import type { LinearPort } from "./port";

/** A person's sign-in has no agent sessions, so the issue stands in for one, and what happened goes on it as comments. */
const ON_ISSUE = "issue:";

/**
 * G3: the mirror's five calls straight to Linear's GraphQL API with Warpcore's own app token, for when Synapse
 * isn't on the same system. The same fixed requests and the same guards as Synapse's route
 * (crates/sy-access/src/linear_mirror.rs): only team `teamKey`, and only issues the mirror filed (their
 * description carries the task marker), so a token here can't be steered at other work.
 */
export const GRAPHQL_URL = "https://api.linear.app/graphql";
const MARKER = "Warpcore task: ";

/** Where a team without Agent states shows each status: its first state of that kind, "In Review" for a review. */
const KINDS: Record<string, string> = { todo: "unstarted", working: "started", needs_input: "started", review: "started", done: "completed" };

/** The Agent statuses, and each one's state in the team. */
const STATUSES = [
  ["todo", "Agent Todo"],
  ["working", "Agent Working"],
  ["needs_input", "Agent Needs Input"],
  ["review", "Agent Review"],
  ["done", "Agent Done"],
] as const;

type Gql = (query: string, variables: Record<string, unknown>) => Promise<Record<string, any>>;

function graphql(token: () => Promise<string>, fetchFn: typeof fetch, url: string): Gql {
  return async (query, variables) => {
    const response = await fetchFn(url, {
      method: "POST",
      headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) throw new Error("Linear refused Warpcore's sign-in. Reconnect Linear in Settings.");
    if (response.status === 429) throw new Error("Linear's rate limit: trying again later.");
    const answer = (await response.json().catch(() => ({}))) as { data?: Record<string, any>; errors?: { message?: string }[] };
    if (answer.errors?.length) throw new Error(`Linear: ${answer.errors[0]?.message ?? "an error with no message"}`);
    if (response.status !== 200) throw new Error(`Linear answered ${response.status}`);
    return answer.data ?? {};
  };
}

export function directLinear(options: { token: () => Promise<string>; teamKey: string; asPerson?: boolean; fetchFn?: typeof fetch; url?: string }): Omit<LinearPort, "signin"> {
  const ask = graphql(options.token, options.fetchFn ?? fetch, options.url ?? GRAPHQL_URL);
  const key = options.teamKey;

  async function team() {
    const d = await ask("query($key:String!){teams(filter:{key:{eq:$key}}){nodes{id states{nodes{id name type position}}}}}", { key });
    const t = d.teams?.nodes?.[0];
    if (!t?.id) throw new Error(`Linear has no team ${key} the app can see`);
    const states: { id: string; name: string; type: string; position?: number }[] = [...(t.states?.nodes ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const ids = new Map<string, string>();
    for (const [status, name] of STATUSES) {
      // The completed one may be named otherwise: the first completed state starting "Agent".
      const found = states.find((s) => s.name === name) ?? (status === "done" ? states.find((s) => s.type === "completed" && s.name.startsWith("Agent")) : undefined) ?? (status === "review" ? states.find((s) => s.type === "started" && /review/i.test(s.name)) : undefined) ?? states.find((s) => s.type === KINDS[status]);
      if (!found) throw new Error(`team ${key} has no "${name}" state`);
      ids.set(status, found.id);
    }
    return { id: t.id as string, state: (status: string) => ids.get(status)! };
  }

  /** Refuses an issue that isn't one of the mirror's: no marker, or another team. */
  const check = (issue: any) => {
    if (typeof issue?.description !== "string" || !issue.description.includes(MARKER) || issue.team?.key !== key) throw new Error("that issue isn't one the mirror filed");
  };
  const issueGuard = async (id: string) => check((await ask("query($id:String!){issue(id:$id){description team{key}}}", { id })).issue);
  const sessionGuard = async (id: string): Promise<string> => {
    const issue = (await ask("query($id:String!){agentSession(id:$id){issue{id description team{key}}}}", { id })).agentSession?.issue;
    check(issue);
    return issue.id;
  };
  /** The issue to comment on, or null when the app's own session takes it. Either sign-in goes on with what the other began. */
  const commentOn = async (sessionId: string): Promise<string | null> => {
    if (!sessionId.startsWith(ON_ISSUE)) {
      const issueId = await sessionGuard(sessionId);
      return options.asPerson ? issueId : null;
    }
    const issueId = sessionId.slice(ON_ISSUE.length);
    await issueGuard(issueId);
    return issueId;
  };

  return {
    async ensureIssue({ marker, title, description, status }) {
      const found = await ask("query($key:String!,$m:String!){issues(first:1,filter:{team:{key:{eq:$key}},description:{contains:$m}}){nodes{id url}}}", { key, m: marker });
      const hit = found.issues?.nodes?.[0];
      if (hit?.id) return { issueId: hit.id, url: hit.url ?? null };
      const t = await team();
      const d = await ask("mutation($i:IssueCreateInput!){issueCreate(input:$i){success issue{id url}}}", { i: { teamId: t.id, title, description, stateId: t.state(status) } });
      const issue = d.issueCreate?.issue;
      if (!issue?.id) throw new Error("Linear didn't file the issue");
      return { issueId: issue.id, url: issue.url ?? null };
    },
    async openSession({ issueId, links }) {
      await issueGuard(issueId);
      if (options.asPerson) return { agentSessionId: `${ON_ISSUE}${issueId}` };
      const d = await ask("mutation($i:AgentSessionCreateOnIssue!){agentSessionCreateOnIssue(input:$i){success agentSession{id}}}", { i: { issueId } });
      const id = d.agentSessionCreateOnIssue?.agentSession?.id;
      if (!id) throw new Error("Linear didn't open the agent session");
      if (links.length) await ask("mutation($id:String!,$i:AgentSessionUpdateInput!){agentSessionUpdate(id:$id,input:$i){success}}", { id, i: { externalUrls: links } });
      return { agentSessionId: id };
    },
    async activity({ agentSessionId, kind, body, ephemeral }) {
      const issueId = await commentOn(agentSessionId);
      if (issueId) {
        // Passing states are the issue's status already. The heading says the person didn't type it.
        if (!ephemeral) await ask("mutation($i:CommentCreateInput!){commentCreate(input:$i){success}}", { i: { issueId, body: `**Warpcore**\n\n${body}` } });
        return;
      }
      await ask("mutation($i:AgentActivityCreateInput!){agentActivityCreate(input:$i){success}}", { i: { agentSessionId, content: { type: kind, body }, ephemeral } });
    },
    async plan({ agentSessionId, steps }) {
      if (await commentOn(agentSessionId)) return;
      await ask("mutation($id:String!,$i:AgentSessionUpdateInput!){agentSessionUpdate(id:$id,input:$i){success}}", { id: agentSessionId, i: { plan: steps } });
    },
    async status({ issueId, status }) {
      await issueGuard(issueId);
      const t = await team();
      await ask("mutation($id:String!,$i:IssueUpdateInput!){issueUpdate(id:$id,input:$i){success}}", { id: issueId, i: { stateId: t.state(status) } });
    },
  };
}
