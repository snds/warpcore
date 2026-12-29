import { and, desc, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import type { MonitorAttention, Spend, UpdateStatus } from "@warpcore/contracts";
import { linearView } from "../connectors/routes";
import type { Db } from "../db/client";
import { automationRuns, automations, imports, projects, tasks } from "../db/schema";
import type { LinearHub } from "../linear/connection";
import type { LinearPort } from "../linear/port";
import { type GlancePort, readGlance } from "../workspace/glance";
import type { Fact, Source } from "./tray";

/** The server's own state is asked for at most this often, however many devices look. */
const KEEP_MS = 60_000;
const ANSWER_MS = 5_000;
/** The models have to be gone this long before it's said: a restart isn't news. */
export const DOWN_MS = 60_000;

/** One answer shared by everyone for a minute. One that fails or takes too long is an error, and isn't kept. */
function kept<T>(ask: () => Promise<T>, clock: () => number) {
  let last: { at: number; answer: Promise<T> } | null = null;
  return (fresh: boolean): Promise<T> => {
    if (last && !fresh && clock() - last.at < KEEP_MS) return last.answer;
    let timer: NodeJS.Timeout;
    const slow = new Promise<never>((_, refuse) => {
      timer = setTimeout(() => refuse(new Error("took too long")), ANSWER_MS);
    });
    const mine = { at: clock(), answer: Promise.race([ask(), slow]).finally(() => clearTimeout(timer)) };
    last = mine;
    mine.answer.catch(() => {
      if (last === mine) last = null;
    });
    return mine.answer;
  };
}

const list = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const some = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
const money = (usd: number) => `$${usd.toFixed(2)}`;

/** A sign-in that's running out, or has. Everyone's: what it does stops for everyone. */
export function signinSource(linear: LinearPort | LinearHub, clock = Date.now): Source {
  const ask = kept(async () => {
    const answer = linear.signin ? await linear.signin() : null;
    return { answer, used: !("source" in linear) || linear.owners().length > 0 };
  }, clock);
  return {
    name: "signin",
    async read({ fresh, now }) {
      const { answer, used } = await ask(fresh);
      const view = linearView(answer, now.getTime());
      if (view.state === "unknown") return null;
      if (view.state === "connected" || (view.state === "needs_signin" && !used)) return [];
      const soon = view.state === "expiring";
      return [
        {
          id: view.id,
          stamp: `${view.state}:${view.expiresAt ?? ""}`,
          kind: "signin",
          tone: soon ? "soon" : "stopped",
          title: soon ? `${view.name} signs out` : `${view.name} signed out`,
          body: soon ? `Then your work stops showing in ${view.name}.` : "Your work has stopped showing there.",
          dueAt: soon ? new Date(view.expiresAt!) : null,
          canSnooze: soon,
          action: { kind: "reconnect", connector: view.id },
        },
      ];
    },
  };
}

/** The desktop app's sign-in to the person's own server ran out, so the two have stopped matching. */
export function yourServerSource(server: () => { state: string; url: string | null }): Source {
  return {
    name: "your-server",
    async read() {
      const { state, url } = server();
      if (state !== "expired" || !url) return [];
      return [{ id: "sign-in", stamp: url, kind: "signin", tone: "stopped", title: `Signed out of ${new URL(url).host}`, body: "Projects and chats have stopped matching your phone's.", action: { kind: "open", path: "/settings/profile" } }];
    },
  };
}

/** The model gateway can't be reached, so nothing answers. */
export function modelsSource(reachable: () => Promise<boolean>, clock = Date.now): Source {
  const ask = kept(reachable, clock);
  let downSince: number | null = null;
  return {
    name: "models",
    async read({ fresh }) {
      if (await ask(fresh).catch(() => false)) {
        downSince = null;
        return [];
      }
      downSince ??= clock();
      if (clock() - downSince < DOWN_MS) return null;
      return [{ id: "gateway", stamp: "down", kind: "models", tone: "stopped", title: "Models can't be reached", body: "Chats and work wait until they answer.", canSnooze: true, action: { kind: "retry" } }];
    },
  };
}

/** Near today's spending cap, or at it. The gateway's day is UTC's. */
export function spendingSource(spend: () => Promise<Spend | null>, clock = Date.now): Source {
  const ask = kept(spend, clock);
  return {
    name: "spending",
    async read({ fresh, now }) {
      const today = await ask(fresh);
      if (!today) return null;
      if (today.state === "ok") return [];
      const paused = today.state === "paused";
      return [
        {
          id: "today",
          stamp: `${now.toISOString().slice(0, 10)}:${today.state}`,
          kind: "spending",
          tone: paused ? "stopped" : "soon",
          title: paused ? "Paid models are paused" : "Near today's spending cap",
          body: `${money(today.todayUsd)} of ${money(today.capUsd)} spent today.`,
          action: { kind: "open", path: "/spend" },
        },
      ];
    },
  };
}

/** A newer server build, ready to install. Its owners' alone. */
export function updateSource(status: () => Promise<UpdateStatus>, clock = Date.now): Source {
  const ask = kept(status, clock);
  return {
    name: "update",
    async read({ fresh, owner }) {
      if (owner === null) return null;
      if (!owner) return [];
      const now = await ask(fresh);
      // One that went in, or didn't, with nobody watching: said once, until something newer is ready.
      const last = now.history[0];
      if (now.enabled && now.serviceApp?.host && ["failed", "rolled_back"].includes(now.state) && last && !last.ok && last.version === now.offered)
        return [
          {
            id: "server",
            stamp: `${now.offered} ${last.at}`,
            kind: "update",
            tone: "stopped",
            title: "Warpcore didn't update",
            body: last.error ?? "It's still on the version before.",
            canSnooze: true,
            action: { kind: "open", path: "/settings/about" },
          },
        ];
      // Checking, or part way through one: it isn't known yet.
      if (!["available", "up_to_date"].includes(now.state)) return null;
      // It goes in by itself, so there's nothing to say.
      if (now.serviceApp?.host && now.serviceApp.mode.mode !== "manual" && !now.serviceApp.host.database) return [];
      if (!now.enabled || now.state !== "available" || !now.offered || (now.serviceApp && !now.serviceApp.downloaded)) return [];
      const oneClick = now.install?.kind === "helper" || now.install?.kind === "service-app";
      return [
        {
          id: "server",
          stamp: now.offered,
          kind: "update",
          tone: "info",
          title: "Warpcore update is ready",
          body: now.serviceApp?.host?.database ? "It changes the database, so it waits for you." : oneClick ? "Restarting takes a few seconds." : "It needs a step on the server.",
          canSnooze: true,
          action: oneClick ? { kind: "restart" } : { kind: "open", path: "/settings/about" },
        },
      ];
    },
  };
}

/** What the monitor flags as urgent, as one: they all open in its one review. What it paused waits on the person's answer, so that's Home's. */
export function monitorSource(attention: (sub: string) => Promise<MonitorAttention>): Source {
  return {
    name: "monitor",
    async read({ sub }) {
      const { flagged } = await attention(sub);
      const urgent = flagged.filter((it) => it.severity === "urgent");
      const [first] = urgent;
      if (!first) return [];
      return [
        {
          id: "urgent",
          // A newer one is news, even when another was settled in the meantime.
          stamp: urgent.map((it) => it.issueId).sort().at(-1)!,
          kind: "monitor",
          tone: "soon",
          title: urgent.length === 1 ? first.title : `${urgent.length} urgent problems to triage`,
          body: urgent.length === 1 ? "Flagged as urgent in Monitor." : `The newest: ${first.title}`,
          count: urgent.length,
          canSnooze: true,
          action: { kind: "review" },
        },
      ];
    },
  };
}

const GLANCE_TONE = { urgent: "stopped", review: "soon", quiet: "info" } as const;

/**
 * What Synapse has for the person in their workspace (Sean, 2026-12-22: here, not on Home), with the tray's own marks.
 * Its owner's alone. `signinHere`: Synapse holds the sign-in the tray already speaks for, so it isn't said twice.
 */
export function synapseSource(glance: GlancePort, signinHere: () => Promise<boolean>, clock = Date.now): Source {
  const ask = kept(glance, clock);
  return {
    name: "workspace",
    async read({ fresh, owner }) {
      if (owner === null) return null;
      if (!owner) return [];
      const answer = readGlance(await ask(fresh));
      if (!answer || answer.locked) return null;
      const said = await signinHere();
      return answer.forYou
        .filter((row) => !(said && row.kind === "signin"))
        .map((row): Fact => {
          const due = row.endsAt ? new Date(row.endsAt * 1000) : null;
          return {
            id: row.kind,
            stamp: `${row.tone}:${row.endsAt ?? ""}`,
            kind: "workspace",
            tone: GLANCE_TONE[row.tone],
            title: due ? row.title.replace(/ soon$/, "") : row.title,
            body: row.detail,
            count: row.count,
            dueAt: due,
            canSnooze: row.tone !== "urgent",
            action: { kind: "synapse", item: row.kind, link: row.link ?? null },
          };
        });
    },
  };
}

/** Automations whose last run failed, or was missed. Their next good run clears it. */
export function automationSource(db: Db): Source {
  return {
    name: "automation",
    async read({ sub, now }) {
      const month = new Date(now.getTime() - 30 * 86_400_000);
      const rows = await db
        .select({ id: automations.id, title: automations.title, at: automations.lastRunAt, outcome: automations.lastOutcome })
        .from(automations)
        .leftJoin(projects, eq(projects.id, automations.projectId))
        .where(and(eq(automations.ownerSub, sub), inArray(automations.lastOutcome, ["failed", "skipped"]), gt(automations.lastRunAt, month), isNull(projects.archivedAt)));
      if (!rows.length) return [];
      const runs = await db
        .selectDistinctOn([automationRuns.automationId], { automationId: automationRuns.automationId, message: automationRuns.message, seenAt: automationRuns.seenAt })
        .from(automationRuns)
        .where(inArray(automationRuns.automationId, rows.map((it) => it.id)))
        .orderBy(automationRuns.automationId, desc(automationRuns.at));
      const last = new Map(runs.map((it) => [it.automationId, it]));
      return rows.map((it): Fact => ({
        id: it.id,
        stamp: it.at!.toISOString(),
        kind: "automation",
        tone: "soon",
        title: `${it.title} didn't run`,
        body: last.get(it.id)?.message ?? "",
        at: it.at!,
        canSnooze: true,
        // A missed run is written down as seen, since nobody was told: here they are.
        seenAt: it.outcome === "failed" ? last.get(it.id)?.seenAt : null,
        action: { kind: "run", automationId: it.id },
      }));
    },
  };
}

/** Tasks that finished on their own. One the person just accepted or turned down isn't news to them. */
export function taskSource(db: Db): Source {
  return {
    name: "task",
    async read({ sub, since }) {
      const rows = await db
        .select({ id: tasks.id, title: tasks.title, endedAt: tasks.endedAt, updatedAt: tasks.updatedAt, seenAt: tasks.seenAt, project: projects.name, unsorted: projects.unsorted })
        .from(tasks)
        .innerJoin(projects, eq(projects.id, tasks.projectId))
        .where(and(eq(tasks.ownerSub, sub), eq(tasks.state, "done"), isNull(tasks.resolution), gt(tasks.endedAt, since), or(isNull(projects.notify), ne(projects.notify, "nothing"))))
        .orderBy(desc(tasks.endedAt))
        .limit(100);
      return rows.map((it): Fact => ({
        id: it.id,
        stamp: it.endedAt!.toISOString(),
        kind: "task",
        tone: "info",
        title: `${it.title} finished`,
        body: it.unsorted ? "" : it.project,
        at: it.endedAt!,
        seenAt: it.seenAt && it.seenAt >= it.updatedAt ? it.seenAt : null,
        action: { kind: "open", path: `/tasks/${it.id}` },
      }));
    },
  };
}

const IMPORT_FROM = { claude: "Claude import", "claude-code": "Claude Code import", codex: "Codex import", agents: "Agent apps import" } as const;

/** Imports that ended, either way. */
export function importSource(db: Db): Source {
  return {
    name: "import",
    async read({ sub, since }) {
      const rows = await db
        .select()
        .from(imports)
        .where(and(eq(imports.ownerSub, sub), inArray(imports.state, ["done", "failed"]), gt(imports.finishedAt, since)))
        .orderBy(desc(imports.finishedAt))
        .limit(50);
      return rows.map((it): Fact => {
        const failed = it.state === "failed";
        const { projects: p, chats, artifacts, files } = it.counts;
        const brought = list([...some(p, "project"), ...some(chats, "chat"), ...some(artifacts + files, "file")]);
        return {
          id: it.id,
          stamp: it.finishedAt!.toISOString(),
          kind: "import",
          tone: failed ? "soon" : "info",
          title: `${IMPORT_FROM[it.source]} ${failed ? "stopped" : "finished"}`,
          body: failed ? (it.error ?? "") : `${brought || "Nothing new"} brought in${it.counts.failed ? `, ${it.counts.failed} couldn't be` : ""}.`,
          at: it.finishedAt!,
          action: { kind: "open", path: "/settings/past-work" },
        };
      });
    },
  };
}
