import { describe, expect, it } from "vitest";
import { ApiError, CreateSessionRequest, HealthResponse, lineDiff, MeResponse, MessagesQuery, SendMessageRequest } from "./index";

describe("contracts", () => {
  it("accepts a health response", () => {
    expect(HealthResponse.parse({ status: "ok", service: "warpcore-api", version: "0.0.0" })).toBeTruthy();
  });

  it("rejects an identity without a real email", () => {
    expect(MeResponse.safeParse({ identity: { email: "nope", sub: "x" } }).success).toBe(false);
  });

  it("limits error codes to the known set", () => {
    expect(ApiError.safeParse({ error: { code: "teapot", message: "" } }).success).toBe(false);
  });

  it("defaults a new session to the personal partition", () => {
    expect(CreateSessionRequest.parse({}).partition).toBe("personal");
  });

  it("drops anything but text and alias from a person's message", () => {
    expect(SendMessageRequest.parse({ content: "hi", role: "assistant", costUsd: "0" })).toEqual({ content: "hi" });
  });

  it("reads a message page's numbers from a query string", () => {
    expect(MessagesQuery.parse({ after: "2", limit: "10" })).toEqual({ after: 2, limit: 10 });
  });
});

describe("download source addresses", () => {
  it("end every path in a slash, so a prefix can't match a longer name", async () => {
    const { parseSourceUrl } = await import("./sources");
    expect(parseSourceUrl("https://codeload.github.com/snds")).toEqual({ scheme: "https", host: "codeload.github.com", port: null, pathPrefix: "/snds/" });
    expect(parseSourceUrl("http://git.home.example:3000")).toEqual({ scheme: "http", host: "git.home.example", port: 3000, pathPrefix: "/" });
    expect(parseSourceUrl("https://x.example.com/%2e%2e/a")).toBeNull();
    expect(parseSourceUrl("https://x.example.com/a%2fb")).toBeNull();
  });

  it("score risk by key and reach", async () => {
    const { sourceRisk } = await import("./sources");
    expect(sourceRisk({ url: "https://codeload.github.com/snds/", keyHeader: null })).toBe(1);
    expect(sourceRisk({ url: "https://npm.example.com/scope/", keyHeader: "Authorization" })).toBe(2);
    expect(sourceRisk({ url: "https://git.example.com/", keyHeader: "Authorization" })).toBe(3);
  });
});

describe("lineDiff (T2.7)", () => {
  it("keeps the common lines and marks what changed, removals first", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc\nd")).toBe(" a\n-b\n+B\n c\n+d");
  });
  it("shows a new note as all added", () => {
    expect(lineDiff(null, "one\ntwo")).toBe("+one\n+two");
  });
});
