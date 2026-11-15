import { describe, expect, it } from "vitest";
import { UpdateInstall } from "./updates";

describe("UpdateInstall", () => {
  it("reads a command with its reason, and one from a server that sends none", () => {
    expect(UpdateInstall.parse({ kind: "command", command: "git pull", reason: "by-hand" })).toEqual({ kind: "command", command: "git pull", reason: "by-hand" });
    // An older server (before the 2026-11 redesign) sent no reason: a newer web app still reads its updates.
    expect(UpdateInstall.safeParse({ kind: "command", command: "git pull" }).success).toBe(true);
    expect(UpdateInstall.safeParse({ kind: "command", command: "git pull", reason: "other" }).success).toBe(false);
  });
});
