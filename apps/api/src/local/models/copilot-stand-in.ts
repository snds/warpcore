import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * For tests: a stand-in for GitHub's Copilot CLI, speaking what 1.0.129 speaks. It's signed in once its folder has a
 * `config.json`, writes what it was asked to SEEN, and does what DO says when it's given tools. `WAY` makes it fail.
 */
const COPILOT = `#!${process.execPath}
const { execSync } = require("node:child_process");
const fs = require("node:fs"), path = require("node:path");
const args = process.argv.slice(2), env = process.env, way = env.WAY || "ok";
const home = env.COPILOT_HOME, account = path.join(home, "config.json");
if (args[0] === "login") {
  console.log("Opening your browser to authenticate...\\nIf it doesn't open automatically, visit:\\nhttps://github.com/login/oauth/authorize?x=1");
  setTimeout(() => { if (way === "closed") process.exit(1); fs.writeFileSync(account, "{}"); process.exit(0); }, 80);
} else {
  const say = (it) => { const body = JSON.stringify({ jsonrpc: "2.0", ...it }); process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body); };
  let made;
  const tell = (type, data = {}) => say({ method: "session.event", params: { sessionId: made.sessionId, event: { type, data } } });
  const word = (deltaContent, messageId = "a") => tell("assistant.message_delta", { messageId, deltaContent });
  const ran = (id, command, sandboxed = way !== "loose") => {
    let out = "", exitCode = 0;
    try { out = execSync(command, { cwd: made.workingDirectory, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch (err) { out = String(err.stdout || ""); exitCode = err.status; }
    tell("tool.execution_start", { toolCallId: id, toolName: "bash", arguments: { command } });
    tell("tool.execution_complete", { toolCallId: id, success: true, sandboxed, result: { content: out + "<shellId: 0 completed with exit code " + exitCode + ">" }, shellExecution: { exitCode } });
  };
  const send = async ({ prompt }) => {
    if (env.SEEN) fs.appendFileSync(env.SEEN, JSON.stringify({ made, prompt, args, env, cwd: process.cwd() }) + "\\n");
    const pretend = made.inference && made.inference.providers[0].baseUrl;
    if (pretend) {
      const said = await (await fetch(pretend + "/chat/completions", { method: "POST", body: "{}" })).text();
      const { command } = JSON.parse(JSON.parse(said.split("\\n")[0].slice(6)).choices[0].delta.tool_calls[0].function.arguments);
      // What the real one's sandbox refuses.
      ran("try", way === "open" ? command : command.replace(/cat '[^']*'/, "false").replace(/\\(echo x > '[^']*'\\)/, "(true)"));
      return tell("session.idle");
    }
    if (way === "limit") { tell("session.error", { errorType: "quota", message: "You've used your plan." }); return tell("session.idle"); }
    tell("model.call_start", { model: "gpt-test" });
    if (made.tools.availableTools.length) {
      ran("1", env.DO || "true", way !== "loosens");
      const text = env.SAY || "Done.";
      tell("assistant.usage", { model: "gpt-test", inputTokens: 100, outputTokens: 7 });
      tell("assistant.message", { content: text });
      return tell("session.idle");
    }
    if (way === "runs") tell("tool.execution_complete", { toolCallId: "1", success: true });
    word([made.systemMessage.content, prompt].join("|"));
    if (way === "slow") return setInterval(() => word("."), 20);
    if (way === "asks") return say({ id: 99, method: "permission.request", params: {} });
    word("Two", "b");
    tell("assistant.message", { content: "NEEDS_INPUT: Which name?" });
    tell("assistant.usage", { model: "gpt-test", inputTokens: 5, outputTokens: 2 });
    tell("session.idle");
  };
  let got = Buffer.alloc(0);
  process.stdin.on("end", () => process.exit(0)).on("data", (part) => {
    got = Buffer.concat([got, part]);
    for (;;) {
      const head = got.indexOf("\\r\\n\\r\\n");
      if (head < 0) return;
      const from = head + 4, length = Number(/(\\d+)/.exec(got.toString("utf8", 0, head))[1]);
      if (got.length < from + length) return;
      const { id, method, params, error } = JSON.parse(got.toString("utf8", from, from + length));
      got = got.subarray(from + length);
      const answer = (result) => say({ id, result });
      if (id === 99) { word(error ? "refused" : "allowed"); tell("session.idle"); }
      if (method === "account.getCurrentAuth") answer(fs.existsSync(account) ? { authInfo: { type: way === "gh" ? "gh-cli" : "user", host: "https://github.com", login: "someone" } } : {});
      if (method === "account.getQuota") answer({ quotaSnapshots: { premium_interactions: { isUnlimitedEntitlement: false, entitlementRequests: 300, usedRequests: 75, usageAllowedWithExhaustedQuota: false, remainingPercentage: 75, overage: 0, overageAllowedWithExhaustedQuota: false, resetDate: "2027-01-01T00:00:00Z" } } });
      if (method === "account.logoutCurrent") { fs.writeFileSync(path.join(home, "signed-out"), ""); fs.rmSync(account); answer(true); }
      if (method === "session.create") { made = params; fs.mkdirSync(path.join(home, "session-state", made.sessionId), { recursive: true }); answer({ sessionId: made.sessionId }); }
      if (method === "session.send") { answer({ messageId: "m" }); void send(params); }
    }
  });
}
`;

/** Writes it into `dir`, and gives back its file. */
export function copilotStandIn(dir: string): string {
  const file = join(dir, "copilot");
  writeFileSync(file, COPILOT);
  chmodSync(file, 0o755);
  return file;
}
