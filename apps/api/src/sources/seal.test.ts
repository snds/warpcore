import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSealer } from "./seal";

const sealer = createSealer(randomBytes(32).toString("base64"));

describe("sealed keys", () => {
  it("open with the binding they were sealed with", () => {
    expect(sealer.open(sealer.seal("a key", "alice\n1"), "alice\n1")).toBe("a key");
  });

  it("refuse a value whose tag was cut short", () => {
    // A GCM tag cut to its first 4 bytes still verifies unless the length is pinned, and 4 bytes
    // are cheap to guess. With an empty body, IV + 4 tag bytes is such a value.
    const sealed = Buffer.from(sealer.seal("", "alice\n1"));
    const short = sealed.subarray(0, 12 + 4);
    expect(() => sealer.open(new Uint8Array(short), "alice\n1")).toThrow();
  });

  it("refuse a value too short to hold a tag", () => {
    expect(() => sealer.open(new Uint8Array(20), "alice\n1")).toThrow();
  });
});
