import type { ApiError, Identity } from "@warpcore/contracts";
import { AddWorkspaceProjectsRequest, ChangeUpkeepNetwork, type CodeEditor, EditorFollows, type EditorSetups, type FinishResponse, type FolderWork, HelperRequest, LinkGitHubRequest, NewRepoRequest, type NewRepoResponse, OpenAtLogin, OpenEditorRequest, type OpenEditorResponse, GitHubRepoName, OpenInBrowserRequest, type RepoBranches, type ReposHere, ServerSignInRequest, type ThisComputer, type ToolsHere, type UpkeepNetwork, type WorkspaceProjectsResponse, type YourServer } from "@warpcore/contracts/this-computer";
import { type ImportPreview, type ImportResponse, type PastWork, PastWorkRetry, PastWorkSettings, PastWorkSource } from "@warpcore/contracts";
import { Hono } from "hono";
import type { AccessVariables } from "../access";
import type { Copies } from "./editor/copies";
import type { Editor } from "./editor/editor";
import { type Finish, FinishError, FinishRequest } from "./editor/finish";
import type { Carry } from "./editor/carry";
import { BringRequest, type Setups } from "./editor/setups";
import type { NewRepoTrouble, Tools } from "./tools/tools";
import type { PastWorkHere } from "./past-work/past-work";
import type { Shell } from "./shell";
import type { Upkeep } from "./upkeep";
import type { LocalModels } from "./models/models";
import type { WorkspaceProjects } from "./workspace-projects";
import { openBrowser, type YourServerLink } from "./your-server";
import type { WorkspaceForServer } from "../workspace-repo/from-computer";
import { workspaceRepoRoutes } from "../workspace-repo/routes";

const NO_NEW_REPO: Record<NewRepoTrouble, [409 | 403 | 503, ApiError["error"]]> = {
  "signed-out": [403, { code: "forbidden", message: "Sign in to that GitHub account again, in Settings, Connectors." }],
  taken: [409, { code: "conflict", message: "GitHub didn't take that name. You may already have a repo with it." }],
  refused: [403, { code: "forbidden", message: "This computer's GitHub sign-in can't create repos. Sign in again in Settings, Connectors." }],
  unknown: [503, { code: "provider_unreachable", message: "GitHub didn't answer, so check there before trying again." }],
};

export type ThisComputerParts = { models: LocalModels["thisComputer"]; tools: Tools; projects: WorkspaceProjects; server: YourServerLink; pastWork: PastWorkHere | null; shell: Shell; upkeep: Upkeep; editor?: Editor | null; copies?: Copies | null; finish?: Finish; setups?: Setups | null; carry?: Carry | null; workspaceRepo?: WorkspaceForServer; browser?: (url: string) => Promise<void> };

/**
 * What can answer chats from this computer, and the tools on it, for setup and Settings. Only the desktop app's own server has these, behind
 * its door, so whoever asks is the person at this computer.
 */
export function thisComputerRoutes({ models, tools, projects, server, pastWork, shell, upkeep, editor, copies, finish, setups, carry, workspaceRepo, browser = openBrowser }: ThisComputerParts, isOwner: (identity: Identity) => boolean) {
  const invalid = (message: string) => ({ error: { code: "invalid_request", message } }) satisfies ApiError;
  const gone = (message: string) => ({ error: { code: "not_found", message } }) satisfies ApiError;
  const past = new Hono<{ Variables: AccessVariables }>()
    .get("/", async (c) => (pastWork ? c.json<PastWork>(await pastWork.status(c.get("identity").sub)) : c.json(gone("There's nowhere to keep past work here."), 404)))
    .put("/", async (c) => {
      const body = PastWorkSettings.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Say on or off."), 400);
      await pastWork?.set(body.data.auto);
      return c.body(null, 204);
    })
    .post("/preview", async (c) => {
      const body = PastWorkSource.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Say which app to read."), 400);
      const preview = await pastWork?.preview(c.get("identity").sub, body.data.source);
      return preview ? c.json<ImportPreview>(preview, 201) : c.json(gone("That file isn't there anymore."), 404);
    })
    .post("/retry", async (c) => {
      const body = PastWorkRetry.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Say which app to read."), 400);
      const started = await pastWork?.retry(c.get("identity").sub, body.data.app);
      return started ? c.json<ImportResponse>({ import: started }, 202) : c.body(null, 204);
    });
  const code = new Hono<{ Variables: AccessVariables }>()
    .get("/", async (c) => (editor ? c.json<CodeEditor>(await editor.status()) : c.json(gone("There's nowhere to keep it here."), 404)))
    .post("/get", async (c) => (editor ? c.json<CodeEditor>(await editor.get()) : c.json(gone("There's nowhere to keep it here."), 404)))
    .get("/setups", async (c) => c.json<EditorSetups>((await setups?.find()) ?? { setups: [], adding: null, missing: [] }))
    .post("/setups", async (c) => {
      const body = BringRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Say which editor, and what to bring."), 400);
      const brought = await setups?.bring(body.data.app, body.data.parts);
      return brought ? c.json<EditorSetups>(await setups!.find()) : c.json(gone("That editor's setup isn't here."), 404);
    })
    .get("/follows", async (c) => (carry ? c.json<EditorFollows>({ on: await carry.follows() }) : c.json(gone("There's nowhere to keep it here."), 404)))
    .put("/follows", async (c) => {
      const body = EditorFollows.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Say on or off."), 400);
      await carry?.set(body.data.on);
      return c.json<EditorFollows>(body.data);
    })
    .get("/work", async (c) => {
      const repo = GitHubRepoName.safeParse(c.req.query("repo"));
      if (!repo.success) return c.json(invalid("Say which repo."), 400);
      const work = (await finish?.look(repo.data)) ?? null;
      return work ? c.json<FolderWork>(work) : c.json(gone("That repo isn't on this computer."), 404);
    })
    .post("/finish", async (c) => {
      const body = FinishRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success || !finish) return c.json(invalid("Say which repo, and how to finish."), 400);
      try {
        return c.json<FinishResponse>(await finish.finish(body.data.repo, body.data.how));
      } catch (error) {
        if (error instanceof FinishError) return c.json<ApiError>({ error: { code: "conflict", message: error.message } }, 409);
        throw error;
      }
    })
    .post("/open", async (c) => {
      const body = OpenEditorRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Say which repo or work to open."), 400);
      if (!editor) return c.json(gone("That repo isn't on this computer."), 404);
      const { repo, task, dark } = body.data;
      try {
        // A folder is never taken from the page: only the ones this computer has a repo in, and the copies its own agents made.
        const dir = task ? ((await copies?.open(c.get("identity").sub, task)) ?? null) : await tools.folderOf(repo!);
        if (!dir) return c.json(gone(task ? "Those changes aren't here to open." : "That repo isn't on this computer."), 404);
        const url = await editor.open(dir, dark);
        if (task && url) copies?.watch();
        return url ? c.json<OpenEditorResponse>({ url }) : c.json<ApiError>({ error: { code: "conflict", message: "VS Code isn't downloaded yet." } }, 409);
      } catch {
        return c.json<ApiError>({ error: { code: "internal", message: "VS Code didn't open. Try again." } }, 500);
      }
    });
  return new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => (isOwner(c.get("identity")) ? next() : c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can see this." } }, 403)))
    .get("/", async (c) => c.json<ThisComputer>(await models.status()))
    .post("/look", async (c) => c.json<ThisComputer>(await models.look()))
    .post("/claude-code/sign-in", async (c) => c.json<ThisComputer>(await models.signIn()))
    .post("/claude-code/install", async (c) => c.json<ThisComputer>(await models.install()))
    .post("/chatgpt/sign-in", async (c) => c.json<ThisComputer>(await models.chatGpt()))
    .post("/copilot/sign-in", async (c) => c.json<ThisComputer>(await models.copilot()))
    .post("/grok/sign-in", async (c) => c.json<ThisComputer>(await models.grok()))
    .post("/helper", async (c) => c.json<ThisComputer>(await models.helper(HelperRequest.safeParse(await c.req.json().catch(() => null)).data?.on)))
    .get("/tools", async (c) => c.json<ToolsHere>(await tools.status()))
    .post("/tools/look", async (c) => c.json<ToolsHere>(await tools.look()))
    .post("/tools/github/sign-in", async (c) => c.json<ToolsHere>(await tools.signIn()))
    .put("/tools/github", async (c) => {
      const change = LinkGitHubRequest.safeParse(await c.req.json().catch(() => null));
      if (!change.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Say which repo or account." } }, 400);
      return c.json<ToolsHere>(await tools.link(change.data));
    })
    .get("/tools/repos", async (c) => c.json<ReposHere>(await tools.reposHere()))
    .get("/tools/branches", async (c) => {
      const repo = GitHubRepoName.safeParse(c.req.query("repo"));
      return repo.success ? c.json<RepoBranches>(await tools.branches(repo.data)) : c.json(invalid("That isn't a GitHub repo."), 400);
    })
    .post("/tools/repos", async (c) => {
      const body = NewRepoRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("A name can use letters, numbers, dots, dashes, and underscores."), 400);
      const made = await tools.createRepo(body.data);
      if (!("trouble" in made)) return c.json<NewRepoResponse>(made, 201);
      const [status, error] = NO_NEW_REPO[made.trouble];
      return c.json<ApiError>({ error }, status);
    })
    .get("/projects", async (c) => c.json<WorkspaceProjectsResponse>({ projects: await projects.list(c.get("identity").sub) }))
    .post("/projects", async (c) => {
      const body = AddWorkspaceProjectsRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Say which projects to add." } }, 400);
      return c.json<WorkspaceProjectsResponse>({ projects: await projects.add(c.get("identity").sub, body.data.folders) });
    })
    .route("/past-work", past)
    .route("/editor", code)
    .route("/workspace-repo", workspaceRepoRoutes(workspaceRepo ?? null, isOwner))
    .get("/open-at-login", async (c) => {
      const on = await shell.openAtLogin();
      return on === null ? c.json(gone("This app can't say."), 404) : c.json<OpenAtLogin>({ on });
    })
    .put("/open-at-login", async (c) => {
      const body = OpenAtLogin.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Say on or off."), 400);
      const on = await shell.openAtLogin(body.data.on);
      // Said as the system has it, which may not be what was asked.
      return on === null ? c.json(gone("This app can't change that."), 404) : c.json<OpenAtLogin>({ on });
    })
    .get("/upkeep", async (c) => {
      const network = await upkeep.network();
      return network ? c.json<UpkeepNetwork>(network) : c.json(gone("No upkeep is set up on this computer."), 404);
    })
    .put("/upkeep", async (c) => {
      const body = ChangeUpkeepNetwork.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Say what upkeep may use."), 400);
      const network = await upkeep.change(body.data);
      return network ? c.json<UpkeepNetwork>(network) : c.json(gone("No upkeep is set up on this computer."), 404);
    })
    // Sign-ins happen where the person's passwords and other sign-ins are, and the app's window stays where it was.
    .post("/browser", async (c) => {
      const body = OpenInBrowserRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(invalid("Only an https page."), 400);
      return browser(body.data.url).then(
        () => c.body(null, 204),
        () => c.json<ApiError>({ error: { code: "internal", message: "Your browser didn't open." } }, 500),
      );
    })
    .get("/server", (c) => c.json<YourServer>(server.status()))
    .post("/server/sign-in", async (c) => {
      const body = ServerSignInRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Say where your server is." } }, 400);
      return c.json<YourServer>(await server.signIn(body.data.address));
    })
    .post("/server/cancel", (c) => c.json<YourServer>(server.cancel()))
    .delete("/server", async (c) => c.json<YourServer>(await server.signOut()))
    .post("/openrouter/sign-in", async (c) => {
      try {
        return c.json({ url: await models.openRouter() });
      } catch {
        return c.json<ApiError>({ error: { code: "gateway_unavailable", message: "This computer has no key store, so Warpcore can't keep a sign-in." } }, 503);
      }
    });
}
