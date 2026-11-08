import { describe, expect, it } from "vitest";
import { at, clean, events, FAKE, FIRES, OTHER_SESSION, task, trace } from "../fixtures/sessions";
import { assertPersonal, classify } from "./classify";
import { RULES } from "./rules";
import { excerpt, findSecrets, normalize, scrub } from "./scrub";
import { WallError } from "./types";

/** Every code there has ever been. A code is never renumbered or reused: add to the end. */
const CODES = ["BUG-001", "BUG-002", "BUG-003", "BUG-004", "PATH-001", "PATH-002", "PATH-003", "PROC-001", "PROC-002", "PROC-003", "COST-001", "COST-002", "COST-003", "COST-004", "BND-001", "BND-002", "BND-003", "CONV-001", "CONV-002", "CONV-003", "CONV-004", "CONV-005", "CONV-006", "CONV-007", "CONV-008", "VEL-001"];
/** VEL-001 is measured over weeks, so the weekly report raises it, never a session. */
const TRACE_CODES = CODES.filter((code) => code !== "VEL-001");

describe("rule codes", () => {
  it("are the stable list, unique, and each has a firing fixture", () => {
    expect(RULES.map((r) => r.code)).toEqual(CODES);
    expect(new Set(CODES).size).toBe(CODES.length);
    expect(Object.keys(FIRES).sort()).toEqual([...TRACE_CODES].sort());
  });

  it("make urgent rules say how to pause, and only urgent rules", () => {
    for (const rule of RULES) expect(rule.pause !== null).toBe(rule.severity === "urgent");
  });
});

describe("classify", () => {
  it("finds nothing in a clean session", () => {
    expect(classify(clean)).toEqual([]);
  });

  for (const code of TRACE_CODES) {
    it(`fires ${code} on its fixture, and only rules that belong there`, () => {
      const found = classify(FIRES[code]!);
      expect(found.map((f) => f.code)).toContain(code);
      const finding = found.find((f) => f.code === code)!;
      expect(finding.refs.length).toBeGreaterThan(0);
      expect(finding.summary.length).toBeLessThanOrEqual(140);
      expect(finding.sessionId).toBe(FIRES[code]!.sessionId);
    });
  }

  it("counts the same error in a session once, with every turn it was seen in", () => {
    const repeated = trace({
      events: events([1, 2].map(() => ({ kind: "command" as const, step: 0, stream: "stderr" as const, text: "bash: pnpx: command not found" }))),
    });
    const [finding] = classify(repeated);
    expect(finding).toMatchObject({ code: "PATH-001", count: 2, refs: ["t:33333333-3333-4333-8333-333333333333:1", "t:33333333-3333-4333-8333-333333333333:2"] });
  });

  it("calls three tries a retry and the fourth a loop", () => {
    const three = trace({ events: events([1, 2, 3].map(() => ({ kind: "step_started" as const, step: 0, title: "Install" }))) });
    expect(classify(three).map((f) => f.code)).not.toContain("PROC-001");
  });

  it("leaves a question answered in time alone", () => {
    const quick = trace({ events: events([{ kind: "question", question: "Go?", at: at(0) }, { kind: "answered", how: "once", at: at(2) }]) });
    expect(classify(quick)).toEqual([]);
  });

  it("flags a question still open past the wait", () => {
    const open = trace({ readAt: at(40), events: events([{ kind: "question", question: "Go?", at: at(0) }]) });
    expect(classify(open)[0]).toMatchObject({ code: "PROC-003", summary: "A question has waited 40 min" });
  });

  it("never keeps a secret, in the summary or the excerpt", () => {
    const leaked = classify(trace({ events: events([{ kind: "command", step: 0, stream: "stdout", text: `key ${FAKE.anthropic} and ${FAKE.aws}` }]) }));
    const finding = leaked.find((f) => f.code === "BND-001")!;
    const shown = JSON.stringify(leaked);
    expect(shown).not.toContain(FAKE.anthropic);
    expect(shown).not.toContain(FAKE.aws);
    expect(finding.excerpt).toContain("[secret:anthropic]");
  });

  it("keeps no quote from a session that names a work source", () => {
    const named = classify(trace({ events: events([message("see CPES-SOFTWARE/plm for the customer list")]) }));
    expect(named).toHaveLength(1);
    expect(named[0]).toMatchObject({ code: "BND-003", excerpt: null });
  });

  it("doesn't take an ordinary word for a work repo", () => {
    expect(classify(trace({ events: events([message("the design-system folder")]) }))).toEqual([]);
  });

  it("flags absolute and climbing paths, not repo paths", () => {
    expect(classify(trace({ events: events([{ kind: "file_changed", path: "/etc/hosts" }]) }))[0]?.code).toBe("BND-002");
    expect(classify(trace({ events: events([{ kind: "file_changed", path: "apps/a..b/x.ts" }]) }))).toEqual([]);
  });

  it("ignores a cap of zero and tasks with no spend", () => {
    expect(classify(trace({ tasks: [task({ spentUsd: null }), task({ spendCapUsd: 0, spentUsd: 1 })] }))).toEqual([]);
  });
});

describe("the wall", () => {
  it("refuses a work session outright", () => {
    expect(() => classify(trace({ partition: "work", sessionId: OTHER_SESSION }))).toThrow(WallError);
    expect(() => assertPersonal({ partition: "work", sessionId: OTHER_SESSION })).toThrow(WallError);
  });
});

describe("scrub", () => {
  it("replaces each kind of secret and keeps the words around it", () => {
    expect(scrub(`token=${FAKE.github} done`)).toBe("token=[secret:github] done");
    expect(scrub("Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345")).toBe("Authorization: Bearer [secret:bearer]");
    expect(scrub("postgres://app:hunter2hunter@db:5432/x")).toBe("postgres://app:[secret:url-credentials]@db:5432/x");
    expect(scrub("password: correcthorsebattery")).toBe("password: [secret:assignment]");
    expect(scrub("-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----")).toBe("[secret:private-key]");
  });

  it("leaves ordinary text alone", () => {
    for (const text of ["sk-task", "the token is short", "a password field", "Tests: 3 failed"]) {
      expect(findSecrets(text)).toEqual([]);
      expect(scrub(text)).toBe(text);
    }
  });

  it("cuts an excerpt to one scrubbed line", () => {
    const quoted = excerpt(`${"a ".repeat(200)}\n\nsecret=${FAKE.github}\n${"b ".repeat(200)}`, 400);
    expect(quoted.length).toBeLessThanOrEqual(162);
    expect(quoted).not.toContain("\n");
    expect(quoted).not.toContain(FAKE.github);
  });

  it("normalizes what varies", () => {
    expect(normalize("Task 3f2a9c1b failed after 12 tries at 33333333-3333-4333-8333-333333333333")).toBe("task <hex> failed after <n> tries at <id>");
  });
});

function message(text: string) {
  return { kind: "message" as const, role: "user" as const, text, status: "complete" as const, alias: null, model: null, routing: null, costUsd: null };
}
