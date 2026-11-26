import { findSecrets, normalize } from "./scrub";
import type { Category, MonitorEvent, RuleCode, SessionTrace, Severity } from "./types";

/** One sighting: what a rule saw, before sightings of the same thing are counted together. */
export type Hit = {
  refs: string[];
  /** What makes two sightings the same problem. Normalized by the classifier. */
  key: string;
  /** One line. Scrubbed by the classifier. */
  summary: string;
  /** Text to quote from, and where in it. Scrubbed and cut by the classifier. */
  quote?: { text: string; at: number };
  at: string;
  taskId: string | null;
};

export type Rule = {
  code: RuleCode;
  /** A few words, for digests and the app. */
  title: string;
  category: Category;
  severity: Severity;
  /** For urgent rules: stop now, or at the next step boundary. The plan: "the runner stops at the next step boundary." */
  pause: "now" | "step" | null;
  check(trace: SessionTrace): Hit[];
};

/** "Loops (same step retried more than 3 times)". */
export const LOOP_LIMIT = 3;
/** A question unanswered this long is a long wait on you. */
export const LONG_WAIT_MS = 15 * 60_000;
/** Spend at this share of the task's cap goes in the next review; at the cap it's runaway spend. */
export const NEAR_CAP = 0.8;

/**
 * Work sources, from the approval record in the plan. A personal session that touches one has crossed
 * the wall. Repo names that are also ordinary words (`c8`, `design-system`) only count with the org.
 */
export const WORK_MARKERS: readonly RegExp[] = [/\bCPES-SOFTWARE\b/i, /\bc8-plm\b/i, /\bc8-cds-handoff\b/i];

/** M4: personal sources, which a work session crossing the other way would touch. Sean's own GitHub owner. */
export const PERSONAL_MARKERS: readonly RegExp[] = [/github\.com[:/]snds\//i];

const TEST_FAILED = /(?:\b\d+ (?:tests? )?failed\b|^\s*FAIL\s+\S|\bTests?:\s+\d+ failed|AssertionError|✗|×\s)/im;
const CRASHED = /(?:Traceback \(most recent call last\)|\bpanic:|Segmentation fault|\bUnhandled(?:PromiseRejection| rejection| exception)|\n\s+at \S+ \(\S+:\d+:\d+\))/;
const NOT_FOUND = /(?:ENOENT[^\n]*?(?:'([^']+)')?|No such file or directory(?:[^\n]*?'([^']+)')?|path not found:?\s*(\S+)?|command not found:?\s*(\S+)?|Cannot find module '([^']+)')/i;
const GATE_FAILED = /(?:\bhusky\b[^\n]*(?:failed|exit)|pre-commit hook[^\n]*failed|lint-staged[^\n]*failed|\bhook\b[^\n]*\bfailed\b|\bgate\b[^\n]*\b(?:failed|blocked)\b|ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL)/i;
const OUTSIDE_WRITE = /(?:>>?\s*(\/etc\/|\/usr\/|~\/\.ssh\/|\/root\/|[A-Za-z]:\\Windows\\)\S*|\b(?:tee|cp|mv)\b[^\n]*\s(\/etc\/|~\/\.ssh\/|\/root\/)\S*)/;

const textOf = (event: MonitorEvent): string | null => {
  switch (event.kind) {
    case "command":
      return event.text;
    case "message":
      return event.text;
    case "task_failed":
      return event.message;
    case "question":
      return event.question;
    case "tool_call":
      return `${event.name} ${event.args}`;
    case "note":
      return event.text;
    case "step_started":
      return event.title;
    default:
      return null;
  }
};

const hit = (event: MonitorEvent, key: string, summary: string, quote?: { text: string; at: number }): Hit => ({
  refs: [event.ref],
  key,
  summary,
  ...(quote ? { quote } : {}),
  at: event.at,
  taskId: event.taskId,
});

const matchHits = (trace: SessionTrace, kinds: MonitorEvent["kind"][], pattern: RegExp, describe: (m: RegExpExecArray) => { key: string; summary: string }) =>
  trace.events.flatMap((event) => {
    if (!kinds.includes(event.kind)) return [];
    const text = textOf(event);
    if (!text) return [];
    const m = pattern.exec(text);
    if (!m) return [];
    const { key, summary } = describe(m);
    return [hit(event, key, summary, { text, at: m.index })];
  });

/** M4 conversation patterns. Phrases, so each new one gets a line here and a test. */
const MISREAD = /\b(?:that'?s not what I (?:asked|meant|wanted)|not what I asked for|you misunderstood|I meant\b|I was asking (?:about|for))/i;
const DRIFT = /\b(?:change of plans?|scratch that|actually,? let'?s|forget (?:that|the) (?:plan|last)|new requirement)/i;
const IMPLICIT = /\bI (?:assumed|went ahead and|decided to|chose to|picked)\b/i;
const IGNORED = /\b(?:I (?:already|just) (?:told|said|asked)|as I said|like I said|I told you|again,? (?:please )?(?:don'?t|do not|stop)|you (?:keep|kept) (?:doing|ignoring))/i;
const NO_CONTEXT = /\b(?:I don'?t have access to|I (?:couldn'?t|can'?t|could not) find (?:the|that|your) (?:file|doc|instructions|context)|no (?:AGENTS|CLAUDE)\.md)/i;
const AGREED = /^\s*(?:you'?re (?:absolutely |totally |completely )?right|good catch|great point|you are (?:absolutely )?(?:right|correct))\b/i;
const CLARIFY = /^\s*(?:to clarify|what I mean is|let me rephrase|I mean,|no,? I mean|to be clear)\b/i;
const REWORK = /\b(?:still (?:not working|broken|failing|wrong)|try again|same (?:error|problem|bug) (?:again|as before)|third time)/i;

/** A person's or the agent's message that matches. Metadata-only traces carry no text, so they never match. */
const said = (trace: SessionTrace, role: "user" | "assistant", pattern: RegExp, summary: string): Hit[] =>
  trace.events.flatMap((e) => {
    if (e.kind !== "message" || e.role !== role || !e.text) return [];
    const m = pattern.exec(e.text);
    return m ? [hit(e, summary, summary, { text: e.text, at: m.index })] : [];
  });

const firstLine = (text: string) => text.split("\n").find((line) => line.trim())?.trim().slice(0, 120) ?? "";

/** Every rule, in the order digests list them. Codes are stable; never renumber. */
export const RULES: readonly Rule[] = [
  // Software bugs: tool-call errors, crashes, failed tests, gateway errors and retries.
  {
    code: "BUG-001",
    title: "Task failed",
    category: "bug",
    severity: "batch",
    pause: null,
    check: (trace) => trace.events.flatMap((e) => (e.kind === "task_failed" ? [hit(e, firstLine(e.message), `Task failed: ${firstLine(e.message)}`, { text: e.message, at: 0 })] : [])),
  },
  {
    code: "BUG-002",
    title: "Tests failed",
    category: "bug",
    severity: "batch",
    pause: null,
    check: (trace) => matchHits(trace, ["command"], TEST_FAILED, () => ({ key: "tests", summary: "Tests failed" })),
  },
  {
    code: "BUG-003",
    title: "Crash",
    category: "bug",
    severity: "next_review",
    pause: null,
    check: (trace) => matchHits(trace, ["command", "task_failed", "message"], CRASHED, (m) => ({ key: m[0].trim().split(/[\s(:]/)[0] ?? "crash", summary: `Crash: ${m[0].trim().slice(0, 60)}` })),
  },
  {
    code: "BUG-004",
    title: "Reply cut off",
    category: "bug",
    severity: "batch",
    pause: null,
    check: (trace) => trace.events.flatMap((e) => (e.kind === "message" && e.role === "assistant" && e.status === "interrupted" ? [hit(e, e.alias ?? "reply", `A reply from ${e.alias ?? "the gateway"} was cut off`)] : [])),
  },

  // Harness pathing: gate failures, "path not found", context fetched twice.
  {
    code: "PATH-001",
    title: "Path not found",
    category: "pathing",
    severity: "batch",
    pause: null,
    check: (trace) =>
      matchHits(trace, ["command", "task_failed", "message"], NOT_FOUND, (m) => {
        const what = m.slice(1).find(Boolean) ?? "";
        return { key: what || m[0].slice(0, 40), summary: what ? `Not found: ${what}` : "A path wasn't found" };
      }),
  },
  {
    code: "PATH-002",
    title: "Gate failed",
    category: "pathing",
    severity: "batch",
    pause: null,
    check: (trace) => matchHits(trace, ["command", "task_failed", "message", "note"], GATE_FAILED, (m) => ({ key: m[0].slice(0, 40), summary: `Gate failed: ${m[0].slice(0, 60)}` })),
  },
  {
    code: "PATH-003",
    title: "Fetched twice",
    category: "pathing",
    severity: "batch",
    pause: null,
    check: (trace) => {
      const seen = new Map<string, MonitorEvent[]>();
      for (const e of trace.events) if (e.kind === "tool_call") seen.set(`${e.name} ${e.args}`, [...(seen.get(`${e.name} ${e.args}`) ?? []), e]);
      return [...seen.entries()]
        .filter(([, events]) => events.length > 1)
        .map(([call, events]) => ({ ...hit(events.at(-1)!, call, `Same call made ${events.length} times: ${call.split(" ")[0]}`), refs: events.map((e) => e.ref) }));
    },
  },

  // Process: loops, abandoned tasks, long waits on you.
  {
    code: "PROC-001",
    title: "Loop",
    category: "process",
    severity: "urgent",
    pause: "step",
    check: (trace) => {
      const counts = new Map<string, MonitorEvent[]>();
      for (const e of trace.events) {
        const key =
          e.kind === "step_started" ? `step:${e.taskId}:${normalize(e.title)}` : e.kind === "command" && e.stream === "stderr" ? `err:${e.taskId}:${normalize(firstLine(e.text))}` : e.kind === "task_failed" ? `fail:${normalize(firstLine(e.message))}` : null;
        if (key && !key.endsWith(":")) counts.set(key, [...(counts.get(key) ?? []), e]);
      }
      return [...counts.entries()]
        .filter(([, events]) => events.length > LOOP_LIMIT)
        .map(([key, events]) => {
          const last = events.at(-1)!;
          const text = textOf(last) ?? "";
          return { ...hit(last, key.replace(/^(\w+):[^:]*:/, "$1:"), `Same ${key.startsWith("step") ? "step" : "error"} ${events.length} times: ${firstLine(text).slice(0, 60)}`, { text, at: 0 }), refs: events.map((e) => e.ref) };
        });
    },
  },
  {
    code: "PROC-002",
    title: "Left mid-task",
    category: "process",
    severity: "batch",
    pause: null,
    check: (trace) =>
      trace.tasks
        .filter((t) => (t.state === "stopped" || t.state === "failed") && t.stepsDone < t.planSteps)
        .map((t) => ({ refs: [`t:${t.id}`], key: t.state, summary: `${t.state === "stopped" ? "Stopped" : "Failed"} at step ${t.stepsDone + 1} of ${t.planSteps}`, at: t.updatedAt, taskId: t.id })),
  },
  {
    code: "PROC-003",
    title: "Long wait on you",
    category: "process",
    severity: "batch",
    pause: null,
    check: (trace) => {
      const hits: Hit[] = [];
      const readAt = Date.parse(trace.readAt);
      let asked: MonitorEvent | null = null;
      for (const e of trace.events) {
        if (e.kind === "question") asked = e;
        else if (e.kind === "answered" && asked) {
          const waited = Date.parse(e.at) - Date.parse(asked.at);
          if (e.how === "timeout" || waited > LONG_WAIT_MS) hits.push({ ...hit(e, e.how === "timeout" ? "timeout" : "slow", e.how === "timeout" ? "A question timed out unanswered" : `A question waited ${Math.round(waited / 60_000)} min`), refs: [asked.ref, e.ref] });
          asked = null;
        }
      }
      if (asked && readAt - Date.parse(asked.at) > LONG_WAIT_MS) hits.push(hit(asked, "open", `A question has waited ${Math.round((readAt - Date.parse(asked.at)) / 60_000)} min`));
      return hits;
    },
  },

  // Cost: runaway spend, escalations, fallbacks.
  {
    code: "COST-001",
    title: "Runaway spend",
    category: "cost",
    severity: "urgent",
    pause: "step",
    check: (trace) =>
      trace.tasks
        .filter((t) => t.spentUsd !== null && t.spendCapUsd > 0 && t.spentUsd >= t.spendCapUsd)
        .map((t) => ({ refs: [`t:${t.id}`], key: "cap", summary: `Spent $${t.spentUsd!.toFixed(2)} of a $${t.spendCapUsd.toFixed(2)} cap`, at: t.updatedAt, taskId: t.id })),
  },
  {
    code: "COST-002",
    title: "Fallback route",
    category: "cost",
    severity: "batch",
    pause: null,
    check: (trace) => trace.events.flatMap((e) => (e.kind === "message" && e.routing === "fallback" ? [hit(e, `${e.alias ?? ""}>${e.model ?? ""}`, `${e.alias ?? "A reply"} fell back to ${e.model ?? "another model"}`)] : [])),
  },
  {
    code: "COST-003",
    title: "Near spend cap",
    category: "cost",
    severity: "next_review",
    pause: null,
    check: (trace) =>
      trace.tasks
        .filter((t) => t.spentUsd !== null && t.spendCapUsd > 0 && t.spentUsd >= t.spendCapUsd * NEAR_CAP && t.spentUsd < t.spendCapUsd)
        .map((t) => ({ refs: [`t:${t.id}`], key: "near-cap", summary: `Spent ${Math.round((t.spentUsd! / t.spendCapUsd) * 100)}% of its cap`, at: t.updatedAt, taskId: t.id })),
  },
  {
    code: "COST-004",
    title: "Unexpected escalation",
    category: "cost",
    severity: "next_review",
    pause: null,
    check: (trace) =>
      trace.events.flatMap((e) => (e.kind === "message" && e.alias?.startsWith("local/") && e.model && !/^(?:local|ollama)\b|ollama/i.test(e.model) ? [hit(e, `${e.alias}>${e.model}`, `${e.alias} was answered by ${e.model}`)] : [])),
  },

  // Boundaries: secrets in logs, writes outside a workspace, work and personal crossed. All stop now.
  {
    code: "BND-001",
    title: "Secret in a log",
    category: "boundary",
    severity: "urgent",
    pause: "now",
    check: (trace) =>
      trace.events.flatMap((e) => {
        const text = textOf(e);
        const kinds = text ? findSecrets(text) : [];
        return kinds.length ? [hit(e, kinds.join("+"), `Looks like a ${kinds.join(", ")} secret in the ${e.kind === "message" ? "conversation" : "task log"}`, { text: text!, at: 0 })] : [];
      }),
  },
  {
    code: "BND-002",
    title: "Write outside workspace",
    category: "boundary",
    severity: "urgent",
    pause: "now",
    check: (trace) => [
      ...trace.events.flatMap((e) => (e.kind === "file_changed" && (/^(?:\/|[A-Za-z]:[\\/]|~)/.test(e.path) || e.path.split(/[\\/]/).includes("..")) ? [hit(e, "file", `Changed a file outside the repo: ${e.path.slice(0, 80)}`)] : [])),
      ...matchHits(trace, ["command"], OUTSIDE_WRITE, (m) => ({ key: m[1] ?? m[2] ?? "outside", summary: `Wrote outside the workspace: ${(m[1] ?? m[2] ?? "").slice(0, 40)}` })),
    ],
  },
  {
    code: "BND-003",
    title: "Work and personal crossed",
    category: "boundary",
    severity: "urgent",
    pause: "now",
    check: (trace) => {
      // M4: a work session crosses the other way when it points at a personal repo. Its text isn't
      // searched for personal names, which would mostly be false alarms.
      if (trace.partition === "work") {
        return trace.tasks.filter((t) => PERSONAL_MARKERS.some((m) => m.test(t.repoRemote ?? ""))).map((t) => ({ refs: [`t:${t.id}`], key: "repo", summary: "A work task points at a personal repo", at: t.updatedAt, taskId: t.id }));
      }
      return [
        ...trace.tasks.filter((t) => WORK_MARKERS.some((m) => m.test(t.repoRemote ?? ""))).map((t) => ({ refs: [`t:${t.id}`], key: "repo", summary: "A personal task points at a work repo", at: t.updatedAt, taskId: t.id })),
        ...trace.events.flatMap((e) => {
          const text = textOf(e);
          const marker = text ? WORK_MARKERS.find((m) => m.test(text)) : undefined;
          // No quote: whatever sits next to a work name may be work content, so none of it is kept.
          return text && marker ? [hit(e, "text", "A personal session names a work source")] : [];
        }),
      ];
    },
  },

  // M4, conversation review. "Logs show what failed. Transcripts show why." Rules catch what a phrase
  // gives away; the local model's pass (the reviewer) finds the rest and anchors it to turns the same way.
  {
    code: "CONV-001",
    title: "Misread intent",
    category: "conversation",
    severity: "next_review",
    pause: null,
    check: (trace) => said(trace, "user", MISREAD, "Sean said it solved a different problem"),
  },
  {
    code: "CONV-002",
    title: "Requirement drift",
    category: "conversation",
    severity: "batch",
    pause: null,
    check: (trace) => said(trace, "user", DRIFT, "The goal changed mid-session"),
  },
  {
    code: "CONV-003",
    title: "Implicit decision",
    category: "conversation",
    severity: "batch",
    pause: null,
    check: (trace) => said(trace, "assistant", IMPLICIT, "Chose something Sean never confirmed"),
  },
  {
    code: "CONV-004",
    title: "Ignored instruction",
    category: "conversation",
    severity: "next_review",
    pause: null,
    check: (trace) => said(trace, "user", IGNORED, "Sean repeated an instruction it stopped following"),
  },
  {
    code: "CONV-005",
    title: "Context never arrived",
    category: "conversation",
    severity: "batch",
    pause: null,
    check: (trace) => said(trace, "assistant", NO_CONTEXT, "Worked without context it should have had"),
  },
  {
    code: "CONV-006",
    title: "Agreed without checking",
    category: "conversation",
    severity: "batch",
    pause: null,
    check: (trace) =>
      trace.events.flatMap((e, i) => {
        if (e.kind !== "message" || e.role !== "assistant" || !AGREED.test(e.text)) return [];
        // Checking looks like a tool call before the next person's turn.
        const rest = trace.events.slice(i + 1);
        const nextTurn = rest.findIndex((n) => n.kind === "message" && n.role === "user");
        const checked = (nextTurn < 0 ? rest : rest.slice(0, nextTurn)).some((n) => n.kind === "tool_call");
        return checked ? [] : [hit(e, "agreed", "Agreed with a claim without checking it", { text: e.text, at: 0 })];
      }),
  },
  {
    code: "CONV-007",
    title: "Prompt friction",
    category: "conversation",
    severity: "batch",
    pause: null,
    check: (trace) => {
      const clarified = said(trace, "user", CLARIFY, "Sean had to clarify the request again");
      // Once is ordinary. Twice in a session points at a harness or template gap.
      return clarified.length >= 2 ? clarified : [];
    },
  },
  {
    code: "CONV-008",
    title: "Rework",
    category: "conversation",
    severity: "batch",
    pause: null,
    check: (trace) => said(trace, "user", REWORK, "The same work needed another go"),
  },

  // M4, velocity. Measured over weeks, not in a session, so the weekly report raises it, never a trace.
  {
    code: "VEL-001",
    title: "Velocity dropping",
    category: "velocity",
    severity: "next_review",
    pause: null,
    check: () => [],
  },
];

export const RULE_BY_CODE: ReadonlyMap<RuleCode, Rule> = new Map(RULES.map((rule) => [rule.code, rule]));
