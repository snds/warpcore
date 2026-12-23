import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { glanceRemote, glanceRoutes, readGlance } from "./glance";

const SYNAPSE = {
  app: "Synapse",
  workspace: "brain",
  locked: false,
  state: { dot: "review", words: "For you" },
  for_you: [
    {
      tone: "review",
      kind: "proposals",
      count: 2,
      title: "2 fixes to review",
      detail: "Drafted by Synapse",
    },
  ],
  handled: 3,
  devices: [{ name: "Voyager-2", phone: false, this: true }],
};

const as = (routes: ReturnType<typeof glanceRoutes>) => {
  const app = new Hono<{
    Variables: { identity: { email: string; sub: string } };
  }>();
  app.use(
    "*",
    async (c, next) => (
      c.set("identity", { email: "sean@example.com", sub: "sean" }),
      next()
    ),
  );
  app.route("/", routes);
  return app;
};

describe("G13: Synapse's glance for the phone app's Workspace section", () => {
  it("reads Synapse's answer into the contract's shape, or nothing", () => {
    expect(readGlance(SYNAPSE)).toMatchObject({
      workspace: "brain",
      forYou: [{ kind: "proposals", count: 2 }],
      handled: 3,
    });
    expect(readGlance({ app: "Synapse" })).toBeNull();
    expect(readGlance(null)).toBeNull();
  });

  it("keeps a row's link only when it's Synapse's own", () => {
    const withLink = (link: unknown) => readGlance({ ...SYNAPSE, for_you: [{ ...SYNAPSE.for_you[0], link }] })?.forYou[0];
    expect(withLink("sy-app://health?check=links.resolve")).toMatchObject({ link: "sy-app://health?check=links.resolve" });
    expect(withLink("javascript:alert(1)")?.link).toBeUndefined();
    expect(withLink("https://example.com")?.link).toBeUndefined();
  });

  it("never shows a computer's id as its name", () => {
    const id = "d-fb698d61d79f68611bfaefbb5e13ae44";
    const devices = [
      { name: id, phone: false, this: true },
      { name: "Studio", phone: false, this: false },
    ];
    expect(readGlance({ ...SYNAPSE, devices })?.devices.map((d) => d.name)).toEqual(["Synapse's computer", "Studio"]);
  });

  it("shows it to owners, hides it from anyone else, and reads a failure as none", async () => {
    expect(
      await (
        await as(
          glanceRoutes(
            async () => SYNAPSE,
            () => true,
          ),
        ).request("/glance")
      ).json(),
    ).toMatchObject({ glance: { state: { words: "For you" } } });
    expect(
      (
        await as(
          glanceRoutes(
            async () => SYNAPSE,
            () => false,
          ),
        ).request("/glance")
      ).status,
    ).toBe(404);
    expect(
      await (
        await as(
          glanceRoutes(
            () => Promise.reject(new Error("down")),
            () => true,
          ),
        ).request("/glance")
      ).json(),
    ).toEqual({ glance: null });
    expect(
      await (
        await as(glanceRoutes(null, () => true)).request("/glance")
      ).json(),
    ).toEqual({ glance: null });
  });

  it("asks another computer's Synapse with the token, at its glance door only", async () => {
    let seen: { url: string; auth: string | null } | null = null;
    const fetchFn = (async (url: string, init: RequestInit) => {
      seen = { url, auth: new Headers(init.headers).get("authorization") };
      return new Response(JSON.stringify(SYNAPSE), { status: 200 });
    }) as unknown as typeof fetch;
    const answer = await glanceRemote({
      url: "http://100.64.0.2:7414/",
      token: "t".repeat(32),
      fetchFn,
    })();
    expect(readGlance(answer)?.workspace).toBe("brain");
    expect(seen).toEqual({
      url: "http://100.64.0.2:7414/v1/glance",
      auth: `Bearer ${"t".repeat(32)}`,
    });
  });
});
