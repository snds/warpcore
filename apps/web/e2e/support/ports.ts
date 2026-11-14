/**
 * Where the browser tests and the pictures serve the app: `vite preview` on WARPCORE_E2E_PORT (5191 when it's
 * unset), and the artifact host, the second origin artifacts run on, on the next port up. Two runs side by side
 * (parallel lanes) each set their own. A build made with it set points at that run's artifact host (vite.config.ts),
 * so build and test with the same value. `pnpm dev` is not affected: vite on 5190, its artifact host on 5192.
 */
function appPort(): number {
  const set = process.env.WARPCORE_E2E_PORT;
  if (set === undefined || set === "") return 5191;
  const port = Number(set);
  if (!Number.isInteger(port) || port < 1024 || port > 65534) throw new Error(`WARPCORE_E2E_PORT must be a whole number from 1024 to 65534, not "${set}".`);
  return port;
}

export const APP_PORT = appPort();
export const ARTIFACT_PORT = APP_PORT + 1;
export const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
export const ARTIFACT_ORIGIN = `http://127.0.0.1:${ARTIFACT_PORT}`;
