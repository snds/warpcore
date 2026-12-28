import { z } from "zod";

/**
 * Settings › Connectors › Workspace: the GitHub repo the person keeps their workspace in, and the server's own copy of
 * it, which only reads. The server's page and the desktop app's answer the same shape: the desktop app asks the server it's signed in to.
 */
export const WorkspaceRepoName = z.string().regex(/^[A-Za-z0-9-]{1,39}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/);

export const WorkspaceRepoTrouble = z.enum([
  /** On this computer: GitHub won't let its sign-in add a key to that repo. */
  "cant-add-key",
  /** On this computer: its list of integrations was never saved to GitHub, so the server's would replace it. */
  "not-saved",
  /** GitHub doesn't take the server's key for this repo: not added yet, or taken away. */
  "no-access",
  /** GitHub didn't answer. The next try is on its own. */
  "unreachable",
  /** Something else went wrong. The server's log says what. */
  "failed",
]);
export type WorkspaceRepoTrouble = z.infer<typeof WorkspaceRepoTrouble>;

/** Changes made on the server, on their way to GitHub. */
export const WorkspaceSaves = z.object({
  /** A change is being saved, or is about to be. */
  busy: z.boolean(),
  /** Each change that waits for the person's OK on GitHub, oldest first. */
  waiting: z.array(z.object({ link: z.string().startsWith("https://github.com/") })),
  /** `token`: GitHub no longer takes it. `refused`: the change can't be saved, for the reasons in `why`. `failed`: it wasn't saved. */
  trouble: z.enum(["token", "refused", "failed"]).nullable(),
  why: z.array(z.string()),
});
export type WorkspaceSaves = z.infer<typeof WorkspaceSaves>;

export const WorkspaceRepo = z.object({
  /** `waiting`: there's a key, and GitHub hasn't taken it yet. `off`: none connected. */
  state: z.enum(["off", "waiting", "on"]),
  /** A sync is going. The first one can take minutes. */
  busy: z.boolean(),
  repo: WorkspaceRepoName.nullable(),
  /** The workspace repo found on this computer, to connect in one press. Desktop app only. */
  offer: WorkspaceRepoName.nullable(),
  /** The public half of the server's key. */
  publicKey: z.string().nullable(),
  /** The same, while GitHub doesn't have it: not added yet, or taken away. */
  key: z.string().nullable(),
  syncedAt: z.string().datetime().nullable(),
  trouble: WorkspaceRepoTrouble.nullable(),
  /** Null while what's changed on the server stays there. */
  saves: WorkspaceSaves.nullable().default(null),
});
export type WorkspaceRepo = z.infer<typeof WorkspaceRepo>;

export const ConnectWorkspaceRepoRequest = z.object({ repo: WorkspaceRepoName }).strict();
export type ConnectWorkspaceRepoRequest = z.infer<typeof ConnectWorkspaceRepoRequest>;

/** GitHub's fine-grained token for starting the save job. It goes in, and never comes back out. */
export const SaveChangesRequest = z.object({ token: z.string().trim().regex(/^[A-Za-z0-9_]{20,300}$/) }).strict();
export type SaveChangesRequest = z.infer<typeof SaveChangesRequest>;
