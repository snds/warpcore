import type { Readable, Writable } from "node:stream";

/**
 * What the desktop app does for its own server. The app started this server and holds both ends of its pipes, so no
 * page gets a native command: the server writes one line to its output, and the app answers with one on its input
 * (apps/desktop/src-tauri/src/local.rs has the app's side).
 *
 *   warpcore-app open-at-login        is it on?
 *   warpcore-app open-at-login on     turn it on, or `off`
 *   open-at-login on                  the app's answer to each: how the system has it now
 */
export type Shell = { openAtLogin: (change?: boolean) => Promise<boolean | null> };

/** Null when no answer comes: an app from before this, or a server started by hand. */
export function createShell({ input, output, patienceMs = 3_000 }: { input: Readable; output: Writable; patienceMs?: number }): Shell {
  const waiting: ((on: boolean) => void)[] = [];
  let rest = "";
  input.setEncoding("utf8");
  input.on("data", (text: string) => {
    const lines = (rest + text).split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const answer = /^open-at-login (on|off)$/.exec(line.trim());
      if (answer) waiting.shift()?.(answer[1] === "on");
    }
  });
  // One at a time, so each answer is for the question before it.
  let last: Promise<unknown> = Promise.resolve();
  const ask = (line: string) =>
    new Promise<boolean | null>((done) => {
      const timer = setTimeout(() => {
        waiting.length = 0;
        done(null);
      }, patienceMs);
      waiting.push((on) => {
        clearTimeout(timer);
        done(on);
      });
      output.write(`${line}\n`);
    });
  return {
    openAtLogin: (change) => {
      const next = last.then(() => ask(`warpcore-app open-at-login${change === undefined ? "" : change ? " on" : " off"}`));
      last = next;
      return next;
    },
  };
}
