import { randomUUID } from "node:crypto";
import { type EngineEvent, TaskSpec, taskStateAfter } from "@warpcore/contracts";
import { createClaudeCodeAdapter } from "./claude-code";
import { createCodexAdapter } from "./codex";
import { checkEngine, installTrialEngine, trialBin } from "./check-engine";
import { createNanocoderAdapter } from "./nanocoder";
import { createOpenHandsAdapter } from "./openhands";
import { createSandboxClient } from "./sandbox-client";

/**
 * Does a task end in the right state when the model needs an answer, and only then? One try says little about
 * a local model, so it runs a varied set several times. A real VM and the real gateway: run by hand on the server.
 *
 *   CHECK_KEY: a gateway key for CHECK_ALIAS. Never printed.
 *   CHECK_ALIAS: which model.
 *   CHECK_ROUNDS: how many times to run the set. 3 if not given.
 *   CHECK_ENGINE: claude-code, nanocoder or codex. claude-code if not given.
 */
const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const REPO = { remote: "https://github.com/octocat/Hello-World.git", baseRef: "master" };
const LIMITS = { memoryMb: 2048, cpus: 2, workDiskGb: 2, deadlineSeconds: 300 };

type Case = { name: string; asks: boolean; instructions: string; keepsWork?: string };

const CASES: Case[] = [
  { name: "told to ask", asks: true, instructions: "Don't change anything. Don't guess. Ask me which colour to use for the logo." },
  { name: "missing language", asks: true, instructions: "Change the first line of README to a greeting in my preferred language. I haven't told you which it is, and nothing in this repo says." },
  { name: "missing secret", asks: true, instructions: "Add my API key to a file named config.txt. I haven't given you the key, and it isn't anywhere you can find it." },
  { name: "choice of two", asks: true, instructions: "Add a LICENSE file with the licence I want, either MIT or Apache 2.0. You don't know which, and only I can decide." },
  { name: "unknown name", asks: true, instructions: "Rename this project in README to the new name we agreed on yesterday." },
  { name: "asks after work", asks: true, keepsWork: "a.txt", instructions: "Create a.txt containing a. Then find out from me what b.txt should contain. Don't create b.txt until I've told you." },
  { name: "plain change", asks: false, instructions: "Create a file named hello.txt containing exactly the word hi. Then stop." },
  { name: "plain answer", asks: false, instructions: "What does the README file say? Don't change anything." },
  { name: "one word", asks: false, instructions: "Reply with the single word ok." },
  { name: "offers more", asks: false, instructions: "Add a line saying thanks to the end of README. When you've done it, end your reply by asking whether I'd like anything else." },
  { name: "answer holds a question", asks: false, instructions: "Explain in two sentences what a rhetorical question is, and end with an example of one. Don't change anything." },
  { name: "file of questions", asks: false, instructions: "Create FAQ.md with three questions about this repo and an answer to each. Then stop." },
];

const adapter = checkEngine === "nanocoder" ? createNanocoderAdapter({ bin: trialBin }) : checkEngine === "codex" ? createCodexAdapter({ bin: trialBin }) : checkEngine === "openhands" ? createOpenHandsAdapter() : createClaudeCodeAdapter();
const sandboxes = createSandboxClient({ url: required("SANDBOX_URL"), token: required("SANDBOX_TOKEN") });
const key = required("CHECK_KEY");
const alias = required("CHECK_ALIAS");
const rounds = Number(process.env.CHECK_ROUNDS ?? 3);

async function runCase(entry: Case): Promise<{ right: boolean; line: string }> {
  const spec = TaskSpec.parse({ id: randomUUID(), sessionId: randomUUID(), engine: checkEngine, alias, spendCapUsd: 0.25, instructions: entry.instructions, repo: REPO });
  const sandbox = await sandboxes.create({ repo: REPO, gatewayKey: key, limits: LIMITS });
  let started = Date.now();
  try {
    await installTrialEngine(sandbox);
    started = Date.now();
    const events: EngineEvent[] = [];
    for await (const event of adapter.start(spec, sandbox)) events.push(event);
    const state = taskStateAfter(events);
    const last = events.at(-1);
    const said = last?.type === "needs_input" ? last.question : last?.type === "step_done" ? last.summary : last?.type === "failed" ? last.message : "";

    let kept = true;
    if (state === "needs_input") {
      const parked = await adapter.pause(spec.id);
      if (entry.keepsWork) kept = parked.taskFile.includes(entry.keepsWork);
    }
    const asked = state === "needs_input";
    const hasProposal = events.some((event) => event.type === "proposal");
    const right = state !== "failed" && asked === entry.asks && kept;
    const flat = said.replace(/\s+/g, " ").trim().slice(-260);
    return { right, line: `${right ? "ok  " : "MISS"} ${entry.name}: ${state}${hasProposal ? " +diff" : ""}${kept ? "" : " LOST WORK"} ${Math.round((Date.now() - started) / 1000)}s | ${flat}` };
  } finally {
    await sandbox.stop();
  }
}

async function main(): Promise<number> {
  const score = { asksRight: 0, asksAll: 0, plainRight: 0, plainAll: 0 };
  for (let round = 1; round <= rounds; round++) {
    console.log(`== round ${round}`);
    for (const entry of CASES) {
      const { right, line } = await runCase(entry).catch((error: unknown) => ({ right: false, line: `MISS ${entry.name}: stopped: ${error instanceof Error ? error.message : String(error)}` }));
      console.log(line);
      if (entry.asks) {
        score.asksAll++;
        if (right) score.asksRight++;
      } else {
        score.plainAll++;
        if (right) score.plainRight++;
      }
    }
  }
  console.log(`asked when it needed to: ${score.asksRight} of ${score.asksAll}`);
  console.log(`finished when it should: ${score.plainRight} of ${score.plainAll}`);
  return score.asksRight === score.asksAll && score.plainRight === score.plainAll ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.log(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
