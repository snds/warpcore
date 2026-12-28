import { connect } from "node:net";

/** A slow link still answers within this. */
const PATIENCE_MS = 3_000;
/** Good news lasts longer than bad: a reply shouldn't pay for a look each time, and coming back should show soon. */
const UP_MS = 30_000;
const DOWN_MS = 3_000;

const answers = (host: string) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port: 443 });
    const done = (up: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(up);
    };
    const timer = setTimeout(() => done(false), PATIENCE_MS);
    socket.once("connect", () => done(true)).once("error", () => done(false));
  });

/**
 * Whether any of these can be reached from this computer. Asked before a program like Claude Code is: with no
 * connection it keeps trying for minutes, while a model on this computer could have answered. A connection is opened
 * and closed, and nothing is sent. The system's own word isn't enough: hotel Wi-Fi with no internet, or a VPN, reads as connected.
 */
export function createOnline({ reach = answers, env = process.env, now = Date.now }: { reach?: (host: string) => Promise<boolean>; env?: NodeJS.ProcessEnv; now?: () => number } = {}) {
  // Behind a proxy only the proxy is reachable, so a failure here would say nothing.
  const proxied = ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"].some((name) => env[name]);
  const seen = new Map<string, { up: boolean; until: number }>();
  return async (hosts: string[]): Promise<boolean> => {
    if (proxied || hosts.length === 0) return true;
    const look = async (host: string) => {
      const last = seen.get(host);
      if (last && now() < last.until) return last.up;
      const up = await reach(host);
      seen.set(host, { up, until: now() + (up ? UP_MS : DOWN_MS) });
      return up;
    };
    // The first yes will do. Only a no from every one takes the full wait.
    return Promise.any(hosts.map(async (host) => (await look(host)) || Promise.reject(new Error("down")))).catch(() => false);
  };
}
export type Online = ReturnType<typeof createOnline>;
