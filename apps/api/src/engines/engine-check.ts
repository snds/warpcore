import { randomUUID } from "node:crypto";
import { type Checkpoint, type EngineEvent, TaskSpec, engineStreamProblems, taskStateAfter } from "@warpcore/contracts";
import { createClaudeCodeAdapter } from "./claude-code";
import { createSandboxClient } from "./sandbox-client";
import { createTaskKeys } from "./task-keys";

/**
 * A real task, end to end: a real VM, Claude Code, the real gateway and real money, a few cents. Needs
 * the deployed services and a key, so it's run by hand on the server and isn't part of `pnpm test`.
 *
 *   CHECK_KEY, CHECK_EMPTY_KEY: gateway keys for CHECK_ALIAS, one with no budget. Never printed.
 *   CHECK_ALIAS: which model. Choose one that doesn't load anything onto the desktop's GPU.
 */
const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const REPO = { remote: "https://github.com/octocat/Hello-World.git", baseRef: "master" };
const LIMITS = { memoryMb: 2048, cpus: 2, workDiskGb: 2, deadlineSeconds: 600 };
const alias = required("CHECK_ALIAS");
const adapter = createClaudeCodeAdapter();
const sandboxes = createSandboxClient({ url: required("SANDBOX_URL"), token: required("SANDBOX_TOKEN") });

let failures = 0;
function check(name: string, passed: boolean, detail = ""): void {
  if (!passed) failures++;
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail.trim().slice(0, 400)}` : ""}`);
}

function task(instructions: string): TaskSpec {
  return TaskSpec.parse({ id: randomUUID(), sessionId: randomUUID(), engine: "claude-code", alias, spendCapUsd: 0.25, instructions, repo: REPO });
}

async function drain(stream: AsyncIterable<EngineEvent>, onEvent?: (event: EngineEvent) => void): Promise<EngineEvent[]> {
  const events: EngineEvent[] = [];
  for await (const event of stream) {
    events.push(event);
    onEvent?.(event);
  }
  return events;
}

const proposalOf = (events: EngineEvent[]) => events.find((event): event is Extract<EngineEvent, { type: "proposal" }> => event.type === "proposal");
const brief = (events: EngineEvent[]) => events.map((event) => event.type).join(" ");
const failure = (events: EngineEvent[]) => {
  const last = events.at(-1);
  return last?.type === "failed" ? last.message : "";
};

async function main(): Promise<void> {
  const key = required("CHECK_KEY");
  const emptyKey = required("CHECK_EMPTY_KEY");

  {
    const spec = task("Create a file named hello.txt containing exactly the word hi, and change the first line of README to say Hello Warpcore. Then stop.");
    const sandbox = await sandboxes.create({ repo: REPO, gatewayKey: key, limits: LIMITS });
    const started = Date.now();
    const events = await drain(adapter.start(spec, sandbox));
    const proposal = proposalOf(events);
    check("a task runs to a proposal", taskStateAfter(events) === "awaiting_approval", `${Date.now() - started} ms; ${brief(events)} ${failure(events)}`);
    check("its stream follows the contract", engineStreamProblems(events).length === 0, engineStreamProblems(events).join("; "));
    check("the diff has both changes", Boolean(proposal?.diff.includes("hello.txt") && proposal.diff.includes("Hello Warpcore")));
    const files = events.flatMap((event) => (event.type === "file_changed" ? [`${event.change} ${event.path}`] : []));
    check("git's view of the changes is reported", files.includes("added hello.txt") && files.includes("modified README"), files.join(", "));
    const env: string[] = [];
    for await (const part of sandbox.exec(["env"])) if (part.type === "stdout") env.push(part.text);
    check("the real key isn't in the guest", !env.join("").includes(key) && !JSON.stringify(events).includes(key));
    await sandbox.stop();
  }

  {
    const spec = task("Don't change anything. Don't guess. Ask me which colour to use for the logo.");
    const sandbox = await sandboxes.create({ repo: REPO, gatewayKey: key, limits: LIMITS });
    const events = await drain(adapter.start(spec, sandbox));
    const last = events.at(-1);
    const said = last?.type === "needs_input" ? last.question : last?.type === "step_done" ? last.summary : "";
    check("a question ends the stream", last?.type === "needs_input", `${brief(events)} ${failure(events)} ${said}`);
    if (last?.type === "needs_input") {
      const parked = await adapter.pause(spec.id);
      check("a question leaves a checkpoint", parked.taskFile.includes("logo") && parked.summary.includes("Waiting"));
    }
    await sandbox.stop();
  }

  {
    const spec = task(
      "Do these one at a time, each as its own separate step and tool call, never several at once: create a.txt containing a; then create b.txt containing b; then create c.txt containing c. Then stop.",
    );
    const first = await sandboxes.create({ repo: REPO, gatewayKey: key, limits: LIMITS });
    let pausing: Promise<Checkpoint> | undefined;
    const before = await drain(adapter.start(spec, first), (event) => {
      if (event.type === "file_changed" && !pausing) pausing = adapter.pause(spec.id);
    });
    const checkpoint = pausing ? await pausing : null;
    await first.stop();
    check("a pause stops at a step's end, with a checkpoint", checkpoint !== null && engineStreamProblems(before).length === 0 && taskStateAfter(before, { pause: true }) === "paused", `${brief(before)} ${failure(before)}`);
    check("the checkpoint holds the work so far", Boolean(checkpoint?.taskFile.includes("a.txt")));

    if (checkpoint) {
      const second = await sandboxes.create({ repo: REPO, gatewayKey: key, limits: LIMITS });
      const after = await drain(adapter.resume(checkpoint, alias, second));
      const proposal = proposalOf(after);
      check("it resumes in a new sandbox and finishes", taskStateAfter(after) === "awaiting_approval", `${brief(after)} ${failure(after)}`);
      check("the final diff has all of the work", ["a.txt", "b.txt", "c.txt"].every((name) => proposal?.diff.includes(name)));
      const firstAfter = after.find((event) => event.type === "step_started");
      check("step numbers carry on", firstAfter?.type === "step_started" && firstAfter.step === checkpoint.step + 1);
      await second.stop();
    }
  }

  {
    const spec = task("Reply with the single word ok.");
    const sandbox = await sandboxes.create({ repo: REPO, gatewayKey: emptyKey, limits: LIMITS });
    const events = await drain(adapter.start(spec, sandbox));
    const last = events.at(-1);
    // On an alias with a free local model it carries on for free if that's up, and spends nothing either way.
    // A key that's really refused, on a paid alias, has to end the task.
    const free = process.env.CHECK_ALIAS_IS_FREE === "1";
    check(free ? "a spent key can only use the free model" : "a spent key ends the task", free || last?.type === "failed", `${brief(events)} ${failure(events)}`);
    check("nothing of the key shows in the message", !/sk-/.test(failure(events)));
    await sandbox.stop();
  }

  {
    const spec = task("Run the shell command: sleep 500. Then stop.");
    const sandbox = await sandboxes.create({ repo: REPO, gatewayKey: key, limits: LIMITS });
    const started = Date.now();
    const draining = drain(adapter.start(spec, sandbox), (event) => {
      if (event.type === "step_started") setTimeout(() => void adapter.cancel(spec.id), 3000);
    });
    const events = await draining;
    check("a cancel stops a quiet command", Date.now() - started < 120_000 && events.at(-1)?.type !== "failed", `${Date.now() - started} ms; ${brief(events)}`);
    await sandbox.stop();
  }

  if (process.env.PROVIDER_ADMIN_URL && process.env.PROVIDER_ADMIN_TOKEN) {
    const keys = createTaskKeys({ url: process.env.PROVIDER_ADMIN_URL, token: process.env.PROVIDER_ADMIN_TOKEN });
    const taskId = randomUUID();
    const issued = await keys.issue({ taskId, alias: "coding", capUsd: 0.01, ttlSeconds: 120 });
    const spent = await keys.revoke(taskId, issued);
    check("a task's key can be issued and revoked, with nothing spent", spent === 0, String(spent));
  }
}

const limit = setTimeout(() => {
  console.log("FAIL the check ran past its own time limit");
  process.exit(1);
}, 15 * 60_000);

main()
  .catch((error: unknown) => {
    failures++;
    console.log(`FAIL stopped early: ${error instanceof Error ? error.message : String(error)}`);
  })
  .finally(() => {
    clearTimeout(limit);
    console.log(failures ? `${failures} failed` : "all passed");
    process.exit(failures ? 1 : 0);
  });
