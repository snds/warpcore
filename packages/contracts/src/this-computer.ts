import { z } from "zod";
import { WorkspaceFolder } from "./projects";

/** What only the desktop app uses, on its own computer. Kept apart so the web app never downloads it. */

/** GET and PUT /api/this-computer/open-at-login: whether the system opens Warpcore when the person logs in. */
export const OpenAtLogin = z.object({ on: z.boolean() }).strict();
export type OpenAtLogin = z.infer<typeof OpenAtLogin>;

/** GET and PUT /api/this-computer/upkeep: what the workspace's nightly upkeep may reach from this computer. */
export const UpkeepNetwork = z.object({ github: z.boolean(), trackers: z.boolean() }).strict();
export type UpkeepNetwork = z.infer<typeof UpkeepNetwork>;
export const ChangeUpkeepNetwork = UpkeepNetwork.partial().strict();
export type ChangeUpkeepNetwork = z.infer<typeof ChangeUpkeepNetwork>;

/**
 * GET /api/this-computer/editor, and POST /get under it: VS Code for code mode. `absent`: not downloaded yet. `paused`:
 * the download stopped, and asking again goes on with it. `missing`: there's none for this kind of computer.
 */
export type CodeEditor = {
  state: "missing" | "absent" | "getting" | "no-space" | "paused" | "ready";
  /** Bytes so far, of how many. */
  got: number;
  size: number;
  /** Bytes to free up first. */
  short: number;
};
/** POST /api/this-computer/editor/open: a window on the person's own folder for a repo, or on the copy a task works in, as light or dark as the app is. */
export const OpenEditorRequest = z
  .object({ repo: z.string().max(200).regex(/^[\w.-]+\/[\w.-]+$/).optional(), task: z.string().uuid().optional(), dark: z.boolean().default(false) })
  .strict()
  .refine((it) => (it.repo === undefined) !== (it.task === undefined));
export type OpenEditorResponse = { url: string };
/** How work in the person's own folder is finished. Each one does what's before it too: a pull request is committed and pushed first. */
export type FinishHow = "pull_request" | "commit" | "commit_push";
/** GET /api/this-computer/editor/work: what's in the person's own folder for a repo. */
export type FolderWork = {
  /** Null: it's on a commit, not a branch. */
  branch: string | null;
  base: string;
  /** Files not committed. */
  changed: number;
  /** Commits the base branch doesn't have, and ones GitHub doesn't. */
  ahead: number;
  unsent: number;
  /** The branch's open pull request. */
  pull: string | null;
};
/** Editors whose setup code mode can take over. Grok Build was Cursor. */
export type SetupApp = "vscode" | "grok";
export type SetupPart = "settings" | "shortcuts" | "snippets" | "extensions";
/** GET /api/this-computer/editor/setups */
export type EditorSetups = {
  /** The last used first. `has`: how many of each it would bring. */
  setups: { app: SetupApp; usedAt: string | null; has: Record<SetupPart, number> }[];
  /** Extensions on their way, one by one. Null: none are. */
  adding: { done: number; of: number } | null;
  /** The ones that didn't come, last time. */
  missing: string[];
};
/** POST /api/this-computer/editor/finish */
export type FinishResponse = { url: string | null; work: FolderWork | null };

/** What Warpcore knows of the Claude Code on this computer. It never sees the sign-in itself, only whether there is one. */
export const ClaudeCodeState = z.enum(["ready", "off", "signed-out", "expired", "signing-in", "missing", "installing"]);
export type ClaudeCodeState = z.infer<typeof ClaudeCodeState>;

/** The person's ChatGPT plan, through OpenAI's own Codex program. `installing`: getting that program first. */
export const ChatGptState = z.enum(["ready", "off", "signed-out", "signing-in", "installing"]);
export type ChatGptState = z.infer<typeof ChatGptState>;

/** The person's GitHub Copilot plan, through GitHub's own Copilot program. */
export const CopilotState = ChatGptState;
export type CopilotState = z.infer<typeof CopilotState>;

/** The person's Grok Build plan (Cursor, until November 2026), through its maker's own program. */
export const GrokState = ChatGptState;
export type GrokState = z.infer<typeof GrokState>;

/** GET /api/this-computer, and what each POST under it returns: what can answer chats from this computer. Desktop app only. */
export const ThisComputer = z.object({
  claudeCode: z.object({
    state: ClaudeCodeState,
    /** Claude Code's own sign-in page, while it waits, for when the browser didn't open. */
    signInUrl: z.string().url().nullable(),
    /** What went wrong last: its sign-in ended without one, or it couldn't be installed. */
    failed: z.enum(["sign-in", "install"]).nullable(),
  }),
  chatGpt: z.object({
    state: ChatGptState,
    /** OpenAI's sign-in page, while it waits. Codex doesn't open it: whoever asked does. */
    signInUrl: z.string().url().nullable(),
    failed: z.enum(["sign-in", "install"]).nullable(),
    /** How far the download is, 0 to 1, while installing. */
    progress: z.number().nullable(),
  }),
  copilot: z.object({
    state: CopilotState,
    /** GitHub's sign-in page, while it waits, for when the browser didn't open by itself. */
    signInUrl: z.string().url().nullable(),
    failed: z.enum(["sign-in", "install"]).nullable(),
    /** How far the download is, 0 to 1, while installing. */
    progress: z.number().nullable(),
  }),
  grok: z.object({
    state: GrokState,
    /** Its maker's sign-in page, while it waits, for when the browser didn't open by itself. */
    signInUrl: z.string().url().nullable(),
    failed: z.enum(["sign-in", "install"]).nullable(),
    /** How far the download is, 0 to 1, while installing. */
    progress: z.number().nullable(),
  }),
  /** Ollama and LM Studio. `off`: installed, not running. */
  apps: z.array(z.object({ id: z.enum(["ollama", "lmstudio"]), state: z.enum(["ready", "off", "missing"]), models: z.number().int() })),
  /** The small model Warpcore keeps here for its own background jobs. It comes by itself and never answers a chat. */
  helper: z.object({
    /** `missing`: none is made for this kind of computer. `paused`: no internet, and it goes on by itself. `off`: the person turned it off. */
    state: z.enum(["waiting", "getting", "paused", "no-space", "ready", "missing", "off"]),
    /** Bytes downloaded, of `size`. */
    got: z.number(),
    size: z.number(),
    /** Bytes to free up first, with `no-space`. */
    short: z.number(),
    /** Bytes of memory it takes while it works, and what this computer has. */
    memory: z.object({ takes: z.number(), of: z.number() }).optional(),
  }),
  /** Something can answer a chat now. */
  answers: z.boolean(),
  /** False without this computer's key store: a pasted key has nowhere safe to go. */
  canKeepKeys: z.boolean(),
});
export type ThisComputer = z.infer<typeof ThisComputer>;

/** The helper: turns it on or off. Without `on`, tries its download again now. */
export const HelperRequest = z.object({ on: z.boolean().optional() });

export const AccountKind = z.enum(["personal", "work"]);
export type AccountKind = z.infer<typeof AccountKind>;
export const GitHubName = z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
export const GitHubRepoName = z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/);

/** GET /api/this-computer/tools: the GitHub accounts git and gh already use here, and Synapse. Desktop app only. */
export const ToolsHere = z.object({
  github: z.object({
    /** `no-git`: git isn't on this computer. `waiting`: a sign-in is open in the browser. */
    state: z.enum(["ready", "signed-out", "waiting", "no-git"]),
    accounts: z.array(
      z.object({
        login: GitHubName,
        /** Set only when there is more than one account to tell apart. */
        kind: AccountKind.nullable(),
        repos: z.number().int(),
        /** The folder most of its repos are in, for the person to recognize. */
        folder: z.string().nullable(),
      }),
    ),
    /** Repos that match no account, or more than one. Only these ask. */
    unmatched: z.array(z.object({ repo: GitHubRepoName, folder: z.string() })),
    /** What to type on GitHub's page, while waiting. */
    code: z.string().nullable(),
    /** Something here can sign in to GitHub: gh, or Git Credential Manager. */
    canSignIn: z.boolean(),
    failed: z.boolean(),
  }),
  synapse: z.enum(["on", "off", "missing"]),
});
export type ToolsHere = z.infer<typeof ToolsHere>;
/** PUT /api/this-computer/tools/github: whose a repo is, or which account is for work. */
export const LinkGitHubRequest = z.union([z.object({ repo: GitHubRepoName, login: GitHubName }).strict(), z.object({ kinds: z.record(GitHubName, AccountKind) }).strict()]);
export type LinkGitHubRequest = z.infer<typeof LinkGitHubRequest>;

/** GET /api/this-computer/tools/repos: the GitHub repos on this computer, to pick one from, and the accounts a new one can go in. */
export const ReposHere = z.object({
  repos: z.array(z.object({ repo: GitHubRepoName, /** The branch a copy starts from. */ branch: z.string(), folder: z.string(), kind: AccountKind.nullable() })),
  accounts: z.array(z.object({ login: GitHubName, kind: AccountKind.nullable() })),
});
export type ReposHere = z.infer<typeof ReposHere>;
/** Where a branch, or its pull request, stands: Unicron's branch marks. A pull request says more than its branch does, so it wins. */
export const BranchStanding = z.enum(["main", "branch", "changed", "unpushed", "behind", "conflict", "failed", "ready", "checks", "open", "draft", "merged", "closed"]);
export type BranchStanding = z.infer<typeof BranchStanding>;
export const RepoBranch = z.object({
  name: z.string(),
  state: BranchStanding,
  /** Commits on this computer that GitHub doesn't have, and the other way around. */
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
  pull: z.object({ number: z.number().int(), title: z.string(), url: z.string().url(), /** When it merged or closed. */ endedAt: z.string().nullable() }).nullable(),
});
export type RepoBranch = z.infer<typeof RepoBranch>;
/** GET /api/this-computer/tools/branches?repo=ana/site: main first, then the ones changed last. `asked` is false when GitHub didn't answer. */
export const RepoBranches = z.object({ repo: GitHubRepoName, main: z.string(), asked: z.boolean(), branches: z.array(RepoBranch) });
export type RepoBranches = z.infer<typeof RepoBranches>;
/** POST /api/this-computer/tools/repos: makes a repo on GitHub, with a README so there's a branch to start from. */
export const NewRepoRequest = z.object({ login: GitHubName, name: z.string().regex(/^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/), private: z.boolean() }).strict();
export type NewRepoRequest = z.infer<typeof NewRepoRequest>;
export const NewRepoResponse = z.object({ repo: GitHubRepoName, branch: z.string() });
export type NewRepoResponse = z.infer<typeof NewRepoResponse>;

/** GET /api/this-computer/projects: the workspace's projects that aren't in Warpcore yet. */
export const WorkspaceProject = z.object({
  folder: WorkspaceFolder,
  name: z.string(),
  /** Its repo on this computer, and the folder that's in. */
  repo: z.object({ name: GitHubRepoName, folder: z.string() }).nullable(),
  notes: z.boolean(),
  /** Its repo belongs to the work account, so the project keeps to the work side. */
  work: z.boolean(),
});
export type WorkspaceProject = z.infer<typeof WorkspaceProject>;
export const WorkspaceProjectsResponse = z.object({ projects: z.array(WorkspaceProject) });
export type WorkspaceProjectsResponse = z.infer<typeof WorkspaceProjectsResponse>;
/** POST /api/this-computer/projects: adds them, and answers with what's still left. */
export const AddWorkspaceProjectsRequest = z.object({ folders: z.array(WorkspaceFolder).min(1).max(200) }).strict();
export type AddWorkspaceProjectsRequest = z.infer<typeof AddWorkspaceProjectsRequest>;

/** `not-warpcore`: something else answers there. `sign-in`: the browser came back without one, or never did. */
export const ServerTrouble = z.enum(["address", "unreachable", "not-warpcore", "sign-in"]);
export type ServerTrouble = z.infer<typeof ServerTrouble>;
/** GET /api/this-computer/server: the person's own Warpcore server, which the desktop app keeps in step with. */
export const YourServer = z.object({
  state: z.enum(["off", "waiting", "on", "expired"]),
  url: z.string().url().nullable(),
  email: z.string().nullable(),
  /** While waiting: what the page in the browser should show too. */
  code: z.string().nullable(),
  signInUrl: z.string().url().nullable(),
  /** False when it didn't answer last time. This computer catches up later. */
  reached: z.boolean(),
  /** False when it answered, but projects and chats didn't get across. */
  synced: z.boolean().optional(),
  failed: ServerTrouble.nullable(),
});
export type YourServer = z.infer<typeof YourServer>;
/** POST /api/this-computer/server/sign-in */
/** POST /api/this-computer/browser: a sign-in page, opened in the person's own browser. */
export const OpenInBrowserRequest = z.object({ url: z.url({ protocol: /^https$/ }).max(4096) }).strict();

export const ServerSignInRequest = z.object({ address: z.string().max(300) }).strict();
export type ServerSignInRequest = z.infer<typeof ServerSignInRequest>;

/**
 * What Warpcore keeps from the person's corrections (Safer sources, "A helper that learns", approved 2026-12-28). Each is
 * a small fact, so the screen can say it in words and the person can take it back.
 */
export const Lesson = z.discriminatedUnion("about", [
  /** Chat names: the project's name is left out, or one word stands for another. */
  z.object({ about: z.literal("names"), id: z.string(), /** Null: the project's name is left out. */ swap: z.object({ from: z.string(), to: z.string() }).nullable(), chats: z.number().int(), helped: z.number().int(), at: z.string() }),
  /** Sources: something the helper pointed out that the person said is fine. */
  z.object({ about: z.literal("sources"), id: z.string(), /** What it reaches for, one of the kinds an issue has. */ what: z.string(), from: z.string(), helped: z.number().int(), at: z.string() }),
]);
export type Lesson = z.infer<typeof Lesson>;
export const LessonsResponse = z.object({ lessons: z.array(Lesson) });
export type LessonsResponse = z.infer<typeof LessonsResponse>;

/** GET and PUT /api/this-computer/editor/follows: whether code mode's setup here is kept the same as on the person's other computers. */
export const EditorFollows = z.object({ on: z.boolean() });
export type EditorFollows = z.infer<typeof EditorFollows>;
