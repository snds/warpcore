import type { SandboxHandle } from "@warpcore/contracts";
import { NANOCODER_VERSION } from "./nanocoder";

/** Which engine the checks run: CHECK_ENGINE, claude-code if not given. */
export const checkEngine = process.env.CHECK_ENGINE === "nanocoder" ? "nanocoder" : "claude-code";

/**
 * Until a guest image with Nanocoder is deployed, CHECK_INSTALL_TRIAL=1 installs the pinned version into each VM,
 * outside the repo, through the npm mirror, with its scripts off. The time it takes isn't counted.
 */
const installs = checkEngine === "nanocoder" && process.env.CHECK_INSTALL_TRIAL === "1";
const PREFIX = "/home/task/.trial";
export const trialBin = installs ? `${PREFIX}/bin/nanocoder` : "nanocoder";

export async function installTrialEngine(sandbox: SandboxHandle): Promise<void> {
  if (!installs) return;
  let code = -1;
  let err = "";
  for await (const part of sandbox.exec(["npm", "install", "-g", "--silent", "--ignore-scripts", "--no-audit", "--no-fund", "--prefix", PREFIX, `@nanocollective/nanocoder@${NANOCODER_VERSION}`], { cwd: "/home/task" })) {
    if (part.type === "exit") code = part.code;
    else if (part.type === "stderr") err = (err + part.text).slice(-600);
  }
  if (code !== 0) throw new Error(`couldn't install nanocoder: ${err.trim()}`);
}
