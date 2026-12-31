import { Hono, type Context } from "hono";
import type { ApiError, Identity } from "@warpcore/contracts";
import { AddAppRequest, appKey, ChooseAccountRequest, type AccountChoicesResponse, ChangeAppRequest, LookAtAppRequest, SignInAgainRequest, type AddAppResponse, type ConnectedAppsResponse, type ReachResponse, ShareRepoRequest, type WorksAsResponse } from "@warpcore/contracts/connected-apps";
import type { AccessVariables } from "../access";
import type { LinearHub } from "../linear/connection";
import { SignInFailed } from "../linear/sign-in";
import { AppError, type AppRefusal, type ConnectedApps } from "./apps";
import { signedInPage } from "./signed-in-page";

const SAID: Record<AppRefusal, { status: 404 | 409 | 422; message: string }> = {
  not_found: { status: 404, message: "That app isn't in your list." },
  no_answer: { status: 422, message: "No app Warpcore can use answers there." },
  too_many: { status: 409, message: "That's as many as fit. Remove one first." },
  no_browser: { status: 409, message: "Nothing here can sign in to GitHub. Install GitHub's gh program first." },
  no_code: { status: 409, message: "GitHub didn't give a code to sign in with. Try again in a moment." },
  not_shared: { status: 409, message: "GitHub didn't share it. Share it on GitHub instead." },
  unavailable: { status: 409, message: "This server can't keep a sign-in. Set SOURCES_KEY first." },
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** /api/connectors/apps: the owner's other apps. A sign-in is never part of an answer. */
export function connectedAppRoutes(apps: ConnectedApps | null, isOwner: (identity: Identity) => boolean, linear: LinearHub["signIn"] = null) {
  /** Linear's own sign-in comes back to the same address. */
  const finish = async (back: URLSearchParams, sub: string) => (await linear?.finish(back, sub)) || ((await apps?.finish(back, sub)) ?? false);
  const app = new Hono<{ Variables: AccessVariables }>();
  type C = Context<{ Variables: AccessVariables }>;
  const says = (c: C, status: 400 | 403 | 404 | 409 | 422, code: ApiError["error"]["code"], message: string) => c.json<ApiError>({ error: { code, message } }, status);

  app.use("*", async (c, next) => {
    if (!isOwner(c.get("identity"))) return says(c, 403, "forbidden", "Only the server's owners can connect apps.");
    await next();
  });
  const with_ = (work: (c: C, apps: ConnectedApps, sub: string) => Promise<Response>) => async (c: C) => {
    try {
      if (!apps) throw new AppError("unavailable");
      const id = c.req.param("id");
      if (id !== undefined && !UUID.test(id)) throw new AppError("not_found");
      return await work(c, apps, c.get("identity").sub);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      return says(c, SAID[err.code].status, err.code === "not_found" ? "not_found" : "conflict", SAID[err.code].message);
    }
  };
  const body = (c: C) => c.req.json().catch(() => null);
  const BAD_ADDRESS = "An https address outside this server, with no login or query in it.";

  app.get("/", async (c) => c.json<ConnectedAppsResponse>(apps ? { available: apps.available, apps: await apps.list(c.get("identity").sub), gitHub: apps.signsInToGitHub } : { available: false, apps: [] }));
  // Before `/:id`. Where an app's sign-in sends the person's browser back to, on a server.
  app.get("/signed-in", async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    const back = new URL(c.req.url).searchParams;
    const from = apps?.startedFrom(back);
    const page = from?.page ?? "/settings/connectors";
    let why: string | undefined;
    const done = await finish(back, c.get("identity").sub).catch((err: unknown) => {
      if (err instanceof SignInFailed) why = err.message;
      return false;
    });
    // On a server the sign-in took over Warpcore's own tab, so it goes straight back.
    // The page it was started from asks about a new account.
    const at = typeof done === "object" && from?.another ? `${page}${page.includes("?") ? "&" : "?"}account=${done.id}` : page;
    return done ? c.redirect(at, 303) : c.html(signedInPage(false, page, why), 400);
  });
  // Which account is used where.
  app.get("/choices", with_(async (c, all, sub) => c.json<AccountChoicesResponse>({ choices: await all.choices(sub) })));
  app.put("/choices", with_(async (c, all, sub) => {
    const asked = ChooseAccountRequest.safeParse(await body(c));
    if (!asked.success) return says(c, 400, "invalid_request", "An app, a place, and one of its accounts.");
    await all.choose(sub, asked.data);
    return c.json<AccountChoicesResponse>({ choices: await all.choices(sub) });
  }));
  app.get("/works-as", with_(async (c, all, sub) => {
    const repo = ShareRepoRequest.shape.repo.safeParse(c.req.query("repo"));
    const [chat, project] = [c.req.query("chat") ?? "", c.req.query("project") ?? null];
    if (!repo.success) return says(c, 400, "invalid_request", "That isn't a GitHub repo.");
    return c.json<WorksAsResponse>(await all.worksOn(sub, repo.data, { id: chat, projectId: project }, c.req.query("all") === "1"));
  }));
  app.post("/look", with_(async (c, all) => {
    const asked = LookAtAppRequest.safeParse(await body(c));
    return asked.success ? c.json(await all.look(asked.data.url)) : says(c, 400, "invalid_request", BAD_ADDRESS);
  }));
  app.post("/", with_(async (c, all, sub) => {
    const asked = AddAppRequest.safeParse(await body(c));
    if (!asked.success) return says(c, 400, "invalid_request", BAD_ADDRESS);
    const { url, rules, chat, integration, another, project } = asked.data;
    const back = chat ? `/c/${chat}` : project ? `/projects/${project}?view=context` : integration ? `/settings/integrations/${integration}` : another ? `/settings/connectors/${appKey(url)}` : undefined;
    return c.json<AddAppResponse>(await all.add(sub, url, rules, back, { another, project }));
  }));
  app.get("/:id/repos", with_(async (c, all, sub) => c.json<ReachResponse>(await all.reach(sub, c.req.param("id")!))));
  app.post("/:id/share", with_(async (c, all) => {
    const asked = ShareRepoRequest.safeParse(await body(c));
    if (!asked.success) return says(c, 400, "invalid_request", "That isn't a GitHub repo.");
    await all.share(c.req.param("id")!, asked.data.repo);
    return c.json({ ok: true });
  }));
  app.post("/:id/sign-in", with_(async (c, all, sub) => {
    const { chat, project } = SignInAgainRequest.safeParse(await body(c)).data ?? {};
    return c.json<AddAppResponse>(await all.signInAgain(sub, c.req.param("id")!, chat ? `/c/${chat}` : project ? `/projects/${project}?view=context` : undefined));
  }));
  app.patch("/:id", with_(async (c, all, sub) => {
    const asked = ChangeAppRequest.safeParse(await body(c));
    return asked.success ? c.json({ app: await all.change(sub, c.req.param("id")!, asked.data) }) : says(c, 400, "invalid_request", "On or off, and always, ask, or never for each.");
  }));
  app.delete("/:id", with_(async (c, all, sub) => {
    await all.remove(sub, c.req.param("id")!);
    return c.json({ ok: true });
  }));
  return app;
}
