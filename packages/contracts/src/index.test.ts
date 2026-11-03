import { describe, expect, it } from "vitest";
import { ApiError, HealthResponse, MeResponse } from "./index";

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
});
