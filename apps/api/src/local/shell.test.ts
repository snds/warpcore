import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createShell } from "./shell";

/** The app's side, as local.rs has it: answers each line with how the system has it. */
function pipes({ answers = true } = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  const asked: string[] = [];
  let on = false;
  output.on("data", (line: Buffer) => {
    asked.push(line.toString().trim());
    const change = /open-at-login (on|off)$/.exec(line.toString().trim());
    if (change) on = change[1] === "on";
    if (answers) input.write(`open-at-login ${on ? "on" : "off"}\n`);
  });
  return { input, output, asked };
}

describe("asking the desktop app", () => {
  it("reads and changes opening at login, each answered in turn", async () => {
    const { input, output, asked } = pipes();
    const shell = createShell({ input, output });
    expect(await Promise.all([shell.openAtLogin(), shell.openAtLogin(true), shell.openAtLogin(), shell.openAtLogin(false)])).toEqual([false, true, true, false]);
    expect(asked).toEqual(["warpcore-app open-at-login", "warpcore-app open-at-login on", "warpcore-app open-at-login", "warpcore-app open-at-login off"]);
  });

  it("is null when nothing answers, and takes an answer that comes in pieces", async () => {
    const quiet = pipes({ answers: false });
    const shell = createShell({ ...quiet, patienceMs: 200 });
    expect(await shell.openAtLogin()).toBeNull();
    const next = shell.openAtLogin();
    await new Promise((done) => setTimeout(done, 10));
    quiet.input.write("open-at-");
    quiet.input.write("login on\n");
    expect(await next).toBe(true);
  });
});
