import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { AccessVariables } from "../access";
import { LOCAL_IDENTITY } from "./door";
import { thisComputerRoutes, type ThisComputerParts } from "./routes";

it("opens an https page in the person's browser, and nothing else", async () => {
  const browser = vi.fn(async (_: string) => {});
  const app = new Hono<{ Variables: AccessVariables }>().use("*", async (c, next) => (c.set("identity", LOCAL_IDENTITY), next())).route("/", thisComputerRoutes({ browser } as unknown as ThisComputerParts, () => true));
  const open = async (url: unknown) => (await app.request("/browser", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) })).status;
  expect(await open("https://linear.app/oauth/authorize?state=a")).toBe(204);
  for (const url of ["http://linear.app", "file:///etc/passwd", "claude://x", "--help", undefined]) expect(await open(url)).toBe(400);
  expect(browser.mock.calls).toEqual([["https://linear.app/oauth/authorize?state=a"]]);
  browser.mockRejectedValue(new Error("no browser"));
  expect(await open("https://linear.app/")).toBe(500);
});
