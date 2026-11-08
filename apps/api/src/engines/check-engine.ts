import type { SandboxHandle } from "@warpcore/contracts";
import { CODEX_VERSION } from "./codex";
import { NANOCODER_VERSION } from "./nanocoder";

/** Which engine the checks run: CHECK_ENGINE, claude-code if not given. */
const ENGINES = ["nanocoder", "codex", "openhands"] as const;
export const checkEngine: (typeof ENGINES)[number] | "claude-code" = ENGINES.find((engine) => engine === process.env.CHECK_ENGINE) ?? "claude-code";

/**
 * Until a guest image with the trial engine is deployed, CHECK_INSTALL_TRIAL=1 installs its pinned version into each
 * VM, outside the repo, through the npm mirror, with scripts off. The time it takes isn't counted. OpenHands is
 * Python, which the mirror doesn't serve, so it runs only from a guest image that has it.
 */
const PACKAGES: Record<string, { name: string; bin: string }> = {
  nanocoder: { name: `@nanocollective/nanocoder@${NANOCODER_VERSION}`, bin: "nanocoder" },
  codex: { name: `@openai/codex@${CODEX_VERSION}`, bin: "codex" },
};
const trial = PACKAGES[checkEngine];
const installs = trial !== undefined && process.env.CHECK_INSTALL_TRIAL === "1";
const PREFIX = "/home/task/.trial";
export const trialBin = trial ? (installs ? `${PREFIX}/bin/${trial.bin}` : trial.bin) : "claude";

export async function installTrialEngine(sandbox: SandboxHandle): Promise<void> {
  if (!installs || !trial) return;
  let code = -1;
  let err = "";
  for await (const part of sandbox.exec(["npm", "install", "-g", "--silent", "--ignore-scripts", "--no-audit", "--no-fund", "--prefix", PREFIX, trial.name], { cwd: "/home/task" })) {
    if (part.type === "exit") code = part.code;
    else if (part.type === "stderr") err = (err + part.text).slice(-600);
  }
  if (code !== 0) throw new Error(`couldn't install ${trial.name}: ${err.trim()}`);
}
