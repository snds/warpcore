import { describe, expect, it } from "vitest";
import { ApiError, CreateSessionRequest, HealthResponse, MeResponse, MessagesQuery, SendMessageRequest } from "./index";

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
