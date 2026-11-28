import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { memoryProfiles } from "./profiles";
import type { SessionStore } from "./sessions/store";

const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

function appWith(profiles = memoryProfiles()) {
  // Every other part left out: only the profile routes are under test.
  const rest = Array(19).fill(undefined) as unknown as Parameters<typeof createApp> extends [unknown, unknown, ...infer R] ? R : never;
  rest[19] = profiles;
  const app = createApp({ devNoAuth: true }, {} as SessionStore, ...rest);
  const put = (body: unknown) => app.request("/api/me/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { app, put };
}

describe("Profile", () => {
  it("keeps a person's name and photo, and /me says them", async () => {
    const { app, put } = appWith();
    expect((await (await app.request("/api/me")).json()).profile).toEqual({});
    const saved = await put({ name: "  Sean ", image: PHOTO });
    expect(saved.status).toBe(200);
    expect((await saved.json()).profile).toEqual({ name: "Sean", image: PHOTO });
    expect((await (await app.request("/api/me")).json()).profile).toEqual({ name: "Sean", image: PHOTO });
  });

  it("drops an empty name, so the address stands in again", async () => {
    const { put } = appWith();
    expect((await (await put({ name: "" })).json()).profile).toEqual({});
  });

  it("refuses anything but a small image as the photo", async () => {
    const { put } = appWith();
    expect((await put({ image: "https://example.com/me.png" })).status).toBe(400);
    expect((await put({ image: "data:image/svg+xml;base64,PHN2Zz4=" })).status).toBe(400);
    expect((await put({ name: "x".repeat(81) })).status).toBe(400);
  });
});
