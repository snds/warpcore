import { describe, expect, it } from "vitest";
import { findSynapse, synapseEndpoint } from "./find-synapse";

describe("G4: Warpcore finds Synapse on the same computer", () => {
  it("looks where Synapse's service listens on each system", () => {
    expect(synapseEndpoint("darwin", {}, "/Users/sean")).toBe("/Users/sean/Library/Application Support/design.snds.sy/run/service.sock");
    expect(synapseEndpoint("linux", {}, "/home/sean")).toBe("/home/sean/.local/share/sy/run/service.sock");
    expect(synapseEndpoint("linux", { XDG_DATA_HOME: "/data" }, "/home/sean")).toBe("/data/sy/run/service.sock");
    expect(synapseEndpoint("win32", { LOCALAPPDATA: "C:\\Users\\Sean\\AppData\\Local" })).toMatch(/^\\\\\.\\pipe\\design\.snds\.sy-[0-9a-f]{16}$/);
    expect(synapseEndpoint("win32", {})).toBeNull();
  });

  it("uses it only when it's there, and the setting always wins", () => {
    expect(findSynapse(undefined, () => true, "/s.sock")).toBe("/s.sock");
    expect(findSynapse(undefined, () => false, "/s.sock")).toBeNull();
    expect(findSynapse("/custom.sock", () => false, "/s.sock")).toBe("/custom.sock");
    expect(findSynapse("off", () => true, "/s.sock")).toBeNull();
  });
});
