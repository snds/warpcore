import { describe, expect, it } from "vitest";
import type { Message } from "@warpcore/contracts";
import { supersededPartials, waitWords } from "./conversation";

const m = (id: string, role: Message["role"], content: string, status: Message["status"] = "complete") => ({ id, role, content, status }) as Message;

describe("Continue", () => {
  it("hides a cut-off reply only when the next reply carried on from it", () => {
    expect([...supersededPartials([m("1", "user", "hi"), m("2", "assistant", "half", "interrupted"), m("3", "assistant", "half done")])]).toEqual(["2"]);
    expect(supersededPartials([m("1", "user", "hi"), m("2", "assistant", "half", "interrupted"), m("3", "assistant", "other")]).size).toBe(0);
    expect(supersededPartials([m("2", "assistant", "half", "cancelled"), m("3", "user", "half more")]).size).toBe(0);
  });

  it("names each wait in plain words", () => {
    expect(waitWords("model", null)).toBe("Waiting for the model");
    expect(waitWords("retrying", 3)).toBe("Retrying (attempt 3)");
    expect(waitWords("next_step", null)).toBe("Preparing next step");
  });
});
